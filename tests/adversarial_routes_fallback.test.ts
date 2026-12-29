import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getLocalSqliteDatabase, getDb, schema } from '../src/db/index';
import { StorageService } from '../src/services/storage';
import { PdfService } from '../src/services/pdf';
import { eq } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';

// Helper to convert Web ReadableStream to Node Buffer
async function streamToBuffer(stream: ReadableStream): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

// Mock Cloudflare R2 Bucket conforming to R2Bucket API
function createMockR2Bucket() {
  const store = new Map<string, { data: Uint8Array; contentType?: string; etag: string }>();
  let getCalls = 0;
  let putCalls = 0;
  let deleteCalls = 0;

  return {
    store,
    getCallStats: () => ({ getCalls, putCalls, deleteCalls }),
    resetStats: () => { getCalls = 0; putCalls = 0; deleteCalls = 0; },
    async put(key: string, value: any, options?: any) {
      putCalls++;
      let data: Uint8Array;
      if (value instanceof Uint8Array) {
        data = value;
      } else if (value instanceof ArrayBuffer) {
        data = new Uint8Array(value);
      } else if (Buffer.isBuffer(value)) {
        data = new Uint8Array(value);
      } else if (typeof value === 'string') {
        data = new TextEncoder().encode(value);
      } else {
        data = new Uint8Array(0);
      }
      const etag = `"mock-r2-etag-${key}-${data.length}"`;
      store.set(key, {
        data,
        contentType: options?.httpMetadata?.contentType || 'application/pdf',
        etag,
      });
      return {
        key,
        size: data.length,
        etag,
        httpEtag: etag,
      };
    },
    async get(key: string) {
      getCalls++;
      const item = store.get(key);
      if (!item) return null;
      return {
        key,
        size: item.data.length,
        etag: item.etag,
        httpEtag: item.etag,
        httpMetadata: {
          contentType: item.contentType || 'application/pdf',
        },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(item.data);
            controller.close();
          },
        }),
        async arrayBuffer() {
          return item.data.buffer.slice(item.data.byteOffset, item.data.byteOffset + item.data.byteLength);
        },
        async bytes() {
          return item.data;
        },
      };
    },
    async delete(key: string) {
      deleteCalls++;
      store.delete(key);
    },
  };
}

describe('Adversarial Challenger M1-2: 3-Tier Fallback & Route Streaming', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  beforeEach(() => {
    StorageService.clearMemoryStore();
  });

  // ==========================================================================
  // 1. TIER 1 vs TIER 2 vs TIER 3 SEAMLESS FALLBACK
  // ==========================================================================
  describe('1. 3-Tier Storage Hierarchy & Fallback Seamlessness', () => {
    it('Tier 1: Streams directly from R2 bucket when DOCUMENTS_BUCKET is bound', async () => {
      const mockR2 = createMockR2Bucket();
      const env = { DOCUMENTS_BUCKET: mockR2 };

      const testEnvelopeId = `env_r2_${randomUUID()}`;
      const testDocId = `doc_r2_${randomUUID()}`;
      const storageKey = StorageService.getDocumentKey(testEnvelopeId, testDocId);
      const testPdfData = new TextEncoder().encode('%PDF-1.7 Native R2 Tier 1 verified binary payload');

      // Put into R2
      await mockR2.put(storageKey, testPdfData, { httpMetadata: { contentType: 'application/pdf' } });
      expect(mockR2.store.has(storageKey)).toBe(true);

      // Insert DB records
      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Tier 1 R2 Test Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'R2 Test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Enterprise_Agreement.pdf',
        fileSize: testPdfData.length,
        mimeType: 'application/pdf',
        storageKey,
        pdfBase64: '', // Empty in D1 to verify it comes strictly from R2!
      });

      mockR2.resetStats();
      const res = await api.request(`/envelopes/${testEnvelopeId}/download`, {}, env);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('etag')).toContain('mock-r2-etag');
      expect(res.headers.get('content-length')).toBe(testPdfData.length.toString());
      expect(mockR2.getCallStats().getCalls).toBeGreaterThan(0);

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(testPdfData));
    });

    it('Tier 2: Streams from In-Memory map when DOCUMENTS_BUCKET is omitted', async () => {
      const testEnvelopeId = `env_mem_${randomUUID()}`;
      const testDocId = `doc_mem_${randomUUID()}`;
      const storageKey = StorageService.getDocumentKey(testEnvelopeId, testDocId);
      const testPdfData = new TextEncoder().encode('%PDF-1.6 Tier 2 In-Memory Fallback Payload');

      // Put into StorageService in-memory store
      await StorageService.putPdf({}, storageKey, testPdfData);
      expect(StorageService.hasInMemory(storageKey)).toBe(true);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Tier 2 In-Memory Test Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'Memory Test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Memory_Contract.pdf',
        fileSize: testPdfData.length,
        mimeType: 'application/pdf',
        storageKey,
        pdfBase64: '', // Empty in D1
      });

      // Request without R2 binding in env
      const res = await api.request(`/envelopes/${testEnvelopeId}/download`, {}, {});

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-length')).toBe(testPdfData.length.toString());
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Memory_Contract.pdf"');

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(testPdfData));
    });

    it('Tier 3: Falls back seamlessly to D1 base64 row when storage key is absent or corrupted', async () => {
      const testEnvelopeId = `env_d1_${randomUUID()}`;
      const testDocId = `doc_d1_${randomUUID()}`;
      const rawPdf = '%PDF-1.4 Legacy D1 SQLite Base64 Payload';
      const base64Data = Buffer.from(rawPdf).toString('base64');

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Tier 3 Legacy D1 Test',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'D1 Test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Legacy_Document.pdf',
        fileSize: Buffer.from(rawPdf).length,
        mimeType: 'application/pdf',
        storageKey: 'corrupted/nonexistent/storage_key.pdf', // Intentionally invalid
        pdfBase64: base64Data,
      });

      // StorageService memory store has NO such key, and no R2
      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-length')).toBe(Buffer.from(rawPdf).length.toString());
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Legacy_Document.pdf"');

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(rawPdf);
    });

    it('Tier 1 miss cascades to Tier 2 and Tier 3 gracefully', async () => {
      const mockR2 = createMockR2Bucket(); // empty R2
      const env = { DOCUMENTS_BUCKET: mockR2 };

      const testEnvelopeId = `env_cascade_${randomUUID()}`;
      const testDocId = `doc_cascade_${randomUUID()}`;
      const rawPdf = '%PDF-1.4 Cascaded Legacy Fallback';
      const base64Data = Buffer.from(rawPdf).toString('base64');

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Cascade Test Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'Cascade',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Cascade_Document.pdf',
        fileSize: Buffer.from(rawPdf).length,
        mimeType: 'application/pdf',
        storageKey: `envelopes/${testEnvelopeId}/${testDocId}.pdf`, // Not in R2, not in memory
        pdfBase64: base64Data, // Present in D1!
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`, {}, env);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(rawPdf);
    });
  });

  // ==========================================================================
  // 2. EXECUTED CONTRACT vs DRAFT CONTRACT FILENAME & STREAMING
  // ==========================================================================
  describe('2. Executed vs Draft Download Route Behavior', () => {
    it('Draft contract download returns original document.name and unsealed PDF', async () => {
      const testEnvelopeId = `env_draft_${randomUUID()}`;
      const testDocId = `doc_draft_${randomUUID()}`;
      const origKey = StorageService.getDocumentKey(testEnvelopeId, testDocId);
      const draftPdf = new TextEncoder().encode('%PDF-1.5 Draft Unsealed Content');

      await StorageService.putPdf({}, origKey, draftPdf);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Draft Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'Draft',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Consulting_Agreement.pdf',
        fileSize: draftPdf.length,
        mimeType: 'application/pdf',
        storageKey: origKey,
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Consulting_Agreement.pdf"');
      expect(res.headers.get('content-disposition')).not.toContain('_EXECUTED_SEALED');

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes.slice(0, 5))).toBe('%PDF-');
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(draftPdf));
    });

    it('Completed contract download returns _EXECUTED_SEALED.pdf and sealed PDF', async () => {
      const testEnvelopeId = `env_comp_${randomUUID()}`;
      const testDocId = `doc_comp_${randomUUID()}`;
      const origKey = StorageService.getDocumentKey(testEnvelopeId, testDocId);
      const signedKey = StorageService.getSignedDocumentKey(testEnvelopeId, testDocId);

      const draftPdf = new TextEncoder().encode('%PDF-1.5 Draft Original');
      const sealedPdf = new TextEncoder().encode('%PDF-1.5 Executed Sealed Final PDF with Cryptographic Seal');

      await StorageService.putPdf({}, origKey, draftPdf);
      await StorageService.putPdf({}, signedKey, sealedPdf);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Completed Envelope',
        status: 'completed',
        senderId: 'usr_vlad',
        emailSubject: 'Completed',
        completedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Consulting_Agreement.pdf',
        fileSize: sealedPdf.length,
        mimeType: 'application/pdf',
        storageKey: origKey,
        signedStorageKey: signedKey,
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Consulting_Agreement_EXECUTED_SEALED.pdf"');

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes.slice(0, 5))).toBe('%PDF-');
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(sealedPdf));
    });

    it('Handles document names with multiple dots and complex extensions', async () => {
      const testEnvelopeId = `env_dots_${randomUUID()}`;
      const testDocId = `doc_dots_${randomUUID()}`;
      const signedKey = StorageService.getSignedDocumentKey(testEnvelopeId, testDocId);
      const sealedPdf = new TextEncoder().encode('%PDF-1.5 Sealed');

      await StorageService.putPdf({}, signedKey, sealedPdf);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Multi-dot Doc Envelope',
        status: 'completed',
        senderId: 'usr_vlad',
        emailSubject: 'Dots',
        completedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Service.Contract.v2.FINAL.pdf',
        fileSize: sealedPdf.length,
        mimeType: 'application/pdf',
        signedStorageKey: signedKey,
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Service.Contract.v2.FINAL_EXECUTED_SEALED.pdf"');
    });

    it('Falls back to original storageKey if completed envelope lacks signedStorageKey in storage', async () => {
      const testEnvelopeId = `env_fallback_signed_${randomUUID()}`;
      const testDocId = `doc_fallback_signed_${randomUUID()}`;
      const origKey = StorageService.getDocumentKey(testEnvelopeId, testDocId);
      const draftPdf = new TextEncoder().encode('%PDF-1.5 Draft Fallback Content');

      // Only store origKey, signedKey is missing!
      await StorageService.putPdf({}, origKey, draftPdf);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Missing Signed Key Envelope',
        status: 'completed',
        senderId: 'usr_vlad',
        emailSubject: 'Missing Signed',
        completedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Contract.pdf',
        fileSize: draftPdf.length,
        mimeType: 'application/pdf',
        storageKey: origKey,
        signedStorageKey: `envelopes/${testEnvelopeId}/non_existent_signed.pdf`,
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Contract_EXECUTED_SEALED.pdf"');
      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(draftPdf));
    });
  });

  // ==========================================================================
  // 3. CERTIFICATE GENERATION, CACHING & STREAMING
  // ==========================================================================
  describe('3. Certificate Generation, Storage Caching & Streaming Route', () => {
    it('Cache miss: generates certificate on the fly, caches in storage, and returns valid PDF', async () => {
      const certKey = StorageService.getCertificateKey('env_completed_01');
      expect(StorageService.hasInMemory(certKey)).toBe(false);

      const res = await api.request('/envelopes/env_completed_01/certificate');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-disposition')).toContain('Certificate_of_Completion_env_comp.pdf');

      const bodyBytes = await res.arrayBuffer();
      expect(bodyBytes.byteLength).toBeGreaterThan(0);
      expect(new TextDecoder().decode(bodyBytes.slice(0, 5))).toBe('%PDF-');

      // Verify certificate is now cached in StorageService!
      expect(StorageService.hasInMemory(certKey)).toBe(true);
      const cachedBytes = await StorageService.getPdf({}, certKey);
      expect(cachedBytes).not.toBeNull();
      expect(cachedBytes!.byteLength).toBe(bodyBytes.byteLength);
    });

    it('Cache hit: streams previously cached certificate directly via StorageService', async () => {
      const certKey = StorageService.getCertificateKey('env_completed_01');
      const customCert = new TextEncoder().encode('%PDF-1.5 Custom Pre-cached Audit Certificate Content');
      await StorageService.putPdf({}, certKey, customCert);

      const res = await api.request('/envelopes/env_completed_01/certificate');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('etag')).toBeDefined();
      expect(res.headers.get('content-length')).toBe(customCert.length.toString());

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(customCert));
    });

    it('Cache hit with native R2 bucket: streams directly from R2', async () => {
      const mockR2 = createMockR2Bucket();
      const env = { DOCUMENTS_BUCKET: mockR2 };

      const certKey = StorageService.getCertificateKey('env_completed_01');
      const r2Cert = new TextEncoder().encode('%PDF-1.5 R2 Stored Certificate of Completion');
      await mockR2.put(certKey, r2Cert, { httpMetadata: { contentType: 'application/pdf' } });

      mockR2.resetStats();
      const res = await api.request('/envelopes/env_completed_01/certificate', {}, env);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('etag')).toContain('mock-r2-etag');
      expect(mockR2.getCallStats().getCalls).toBeGreaterThan(0);

      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(r2Cert));
    });

    it('Cache miss with native R2 bucket: saves generated certificate to R2', async () => {
      const mockR2 = createMockR2Bucket();
      const env = { DOCUMENTS_BUCKET: mockR2 };

      const testEnvId = `env_cert_gen_${randomUUID()}`;
      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvId,
        title: 'Auto Cert Test Envelope',
        status: 'completed',
        senderId: 'usr_vlad',
        emailSubject: 'Auto Cert',
        completedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const certKey = StorageService.getCertificateKey(testEnvId);
      expect(mockR2.store.has(certKey)).toBe(false);

      const res = await api.request(`/envelopes/${testEnvId}/certificate`, {}, env);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');

      // Verify certificate was written to R2
      expect(mockR2.store.has(certKey)).toBe(true);
      const r2Item = mockR2.store.get(certKey);
      expect(r2Item?.data.byteLength).toBeGreaterThan(0);
      expect(new TextDecoder().decode(r2Item!.data.slice(0, 5))).toBe('%PDF-');
    });
  });

  // ==========================================================================
  // 4. EDGE CASES, ERROR BOUNDARIES & INPUT SANITIZATION
  // ==========================================================================
  describe('4. Adversarial Edge Cases & Error Boundaries', () => {
    it('GET /envelopes/:id/download returns 404 for non-existent envelope', async () => {
      const res = await api.request('/envelopes/env_non_existent_404040/download');
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error).toBe('Envelope not found');
    });

    it('GET /envelopes/:id/certificate returns 404 for non-existent envelope', async () => {
      const res = await api.request('/envelopes/env_non_existent_404040/certificate');
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error).toBe('Envelope not found');
    });

    it('GET /envelopes/:id/download returns 404 if envelope exists but has no documents', async () => {
      const testEnvId = `env_empty_doc_${randomUUID()}`;
      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvId,
        title: 'Empty Document Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'No doc',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const res = await api.request(`/envelopes/${testEnvId}/download`);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error).toBe('Document not found');
    });

    it('GET /envelopes/:id/download returns 404 if storage key is missing AND D1 row has empty base64', async () => {
      const testEnvId = `env_no_content_${randomUUID()}`;
      const testDocId = `doc_no_content_${randomUUID()}`;
      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvId,
        title: 'No Content Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'No content',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvId,
        name: 'EmptyContent.pdf',
        fileSize: 0,
        mimeType: 'application/pdf',
        storageKey: `envelopes/${testEnvId}/missing.pdf`,
        pdfBase64: '', // Empty base64!
        signedPdfBase64: null,
      });

      const res = await api.request(`/envelopes/${testEnvId}/download`);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error).toBe('PDF content not found');
    });

    it('Signing ceremonies reject invalid signing token with 404', async () => {
      const badTokens = ['invalid_tok_1', 'sign_non_existent_xyz', 'undefined', 'null', '%20', 'sign%2Fslash', 'sign%2E%2E'];
      for (const tok of badTokens) {
        const getRes = await api.request(`/sign/${tok}`);
        expect(getRes.status).toBe(404);
        const getJson = await getRes.json();
        expect(getJson.error).toBe('Invalid or expired signing link');

        const postRes = await api.request(`/sign/${tok}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fieldValues: {} }),
        });
        expect(postRes.status).toBe(404);
        const postJson = await postRes.json();
        expect(postJson.error).toBe('Invalid or expired signing link');
      }
    });

    it('Voided envelope returns 403 on GET /sign/:token', async () => {
      const testEnvId = `env_voided_${randomUUID()}`;
      const testRecId = `rec_voided_${randomUUID()}`;
      const token = `sign_void_${randomUUID().replace(/-/g, '')}`;

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvId,
        title: 'Voided Envelope',
        status: 'voided',
        voidReason: 'Terms revised by legal counsel',
        senderId: 'usr_vlad',
        emailSubject: 'Voided',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.recipients).values({
        id: testRecId,
        envelopeId: testEnvId,
        name: 'John Doe',
        email: 'john.doe@example.com',
        role: 'signer',
        status: 'waiting',
        signingToken: token,
        routingOrder: 1,
      });

      const res = await api.request(`/sign/${token}`);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.status).toBe('voided');
      expect(json.voidReason).toBe('Terms revised by legal counsel');
    });

    it('Declined envelope returns 403 on GET /sign/:token', async () => {
      const testEnvId = `env_declined_${randomUUID()}`;
      const testRecId = `rec_declined_${randomUUID()}`;
      const token = `sign_dec_${randomUUID().replace(/-/g, '')}`;

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvId,
        title: 'Declined Envelope',
        status: 'declined',
        declinedReason: 'Pricing terms unacceptable',
        senderId: 'usr_vlad',
        emailSubject: 'Declined',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.recipients).values({
        id: testRecId,
        envelopeId: testEnvId,
        name: 'Jane Smith',
        email: 'jane.smith@example.com',
        role: 'signer',
        status: 'waiting',
        signingToken: token,
        routingOrder: 1,
      });

      const res = await api.request(`/sign/${token}`);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.status).toBe('declined');
      expect(json.declinedReason).toBe('Pricing terms unacceptable');
    });
  });

  // ==========================================================================
  // 5. STRESS TESTING: LARGE PAYLOADS & CONCURRENT DOWNLOADS
  // ==========================================================================
  describe('5. High-Throughput & Binary Stress Testing', () => {
    it('Streams 250KB binary PDF payload without data corruption (SHA-256 verified)', async () => {
      const testEnvelopeId = `env_large_${randomUUID()}`;
      const testDocId = `doc_large_${randomUUID()}`;
      const origKey = StorageService.getDocumentKey(testEnvelopeId, testDocId);

      // Generate 250KB pseudo-random payload with %PDF- header
      const bufferSize = 250 * 1024;
      const largeBytes = new Uint8Array(bufferSize);
      const header = new TextEncoder().encode('%PDF-1.7 Large Binary Test Payload\n');
      largeBytes.set(header, 0);
      for (let i = header.length; i < bufferSize; i++) {
        largeBytes[i] = (i * 31 + 17) & 0xff;
      }

      const expectedSha256 = createHash('sha256').update(largeBytes).digest('hex');

      await StorageService.putPdf({}, origKey, largeBytes);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Large Binary Payload Test',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'Large',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Large_Architecture_Diagram.pdf',
        fileSize: largeBytes.length,
        mimeType: 'application/pdf',
        storageKey: origKey,
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-length')).toBe(bufferSize.toString());

      const bodyStream = res.body;
      expect(bodyStream).not.toBeNull();
      const streamedBuf = await streamToBuffer(bodyStream!);
      expect(streamedBuf.length).toBe(bufferSize);

      const actualSha256 = createHash('sha256').update(streamedBuf).digest('hex');
      expect(actualSha256).toBe(expectedSha256);
    });

    it('Handles 25 concurrent download and certificate requests under high concurrency', async () => {
      const promises: Promise<Response>[] = [];

      // Interleave download and certificate requests
      for (let i = 0; i < 25; i++) {
        if (i % 2 === 0) {
          promises.push(api.request('/envelopes/env_completed_01/download'));
        } else {
          promises.push(api.request('/envelopes/env_completed_01/certificate'));
        }
      }

      const responses = await Promise.all(promises);
      expect(responses.length).toBe(25);

      for (let i = 0; i < responses.length; i++) {
        const r = responses[i];
        expect(r.status).toBe(200);
        expect(r.headers.get('content-type')).toBe('application/pdf');
        const ab = await r.arrayBuffer();
        expect(ab.byteLength).toBeGreaterThan(0);
        const magic = new TextDecoder().decode(ab.slice(0, 5));
        expect(magic).toBe('%PDF-');
      }
    });

    it('Survives rapid sequential creation -> signing -> download lifecycle', async () => {
      // 1. Create envelope
      const samplePdf = await PdfService.createSampleDocument(
        'Lifecycle Stress Agreement',
        ['Section 1: Performance Benchmarks', 'Section 2: Edge Delivery Commitments'],
        [{ role: 'Signer', name: 'Rapid Tester' }]
      );

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Rapid Lifecycle Envelope',
          emailSubject: 'Please sign Rapid Test Agreement',
          documentName: 'Rapid_Test.pdf',
          pdfBase64: samplePdf,
          sendImmediately: true,
          recipients: [
            { name: 'Rapid Tester', email: 'rapid@example.com', role: 'signer' },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 20, y: 70, width: 120, height: 40, recipientIndex: 0 },
          ],
        }),
      });

      expect(createRes.status).toBe(200);
      const created = await createRes.json();
      expect(created.envelopeId).toBeDefined();

      // Download draft before signing
      const dlDraftRes = await api.request(`/envelopes/${created.envelopeId}/download`);
      expect(dlDraftRes.status).toBe(200);
      expect(dlDraftRes.headers.get('content-disposition')).toBe('attachment; filename="Rapid_Test.pdf"');

      // 2. Submit signature
      const signerToken = created.recipients[0].signingToken;
      const signRes = await api.request(`/sign/${signerToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fieldValues: {},
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        }),
      });
      expect(signRes.status).toBe(200);
      const signJson = await signRes.json();
      expect(signJson.envelopeCompleted).toBe(true);

      // 3. Download executed contract
      const dlExecRes = await api.request(`/envelopes/${created.envelopeId}/download`);
      expect(dlExecRes.status).toBe(200);
      expect(dlExecRes.headers.get('content-disposition')).toBe('attachment; filename="Rapid_Test_EXECUTED_SEALED.pdf"');
      const execBytes = await dlExecRes.arrayBuffer();
      expect(new TextDecoder().decode(execBytes.slice(0, 5))).toBe('%PDF-');

      // 4. Download Certificate
      const certRes = await api.request(`/envelopes/${created.envelopeId}/certificate`);
      expect(certRes.status).toBe(200);
      expect(certRes.headers.get('content-disposition')).toContain('Certificate_of_Completion');
      const certBytes = await certRes.arrayBuffer();
      expect(new TextDecoder().decode(certBytes.slice(0, 5))).toBe('%PDF-');
    });

    it('R2 bucket network/read error falls back or fails gracefully without server crash', async () => {
      const faultyR2 = {
        async put() {},
        async delete() {},
        async get(key: string) {
          throw new Error('R2 internal timeout / 503 Service Unavailable');
        },
      };

      const testEnvelopeId = `env_faulty_r2_${randomUUID()}`;
      const testDocId = `doc_faulty_r2_${randomUUID()}`;
      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Faulty R2 Test',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'Faulty R2',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: testDocId,
        envelopeId: testEnvelopeId,
        name: 'Faulty.pdf',
        fileSize: 100,
        mimeType: 'application/pdf',
        storageKey: `envelopes/${testEnvelopeId}/${testDocId}.pdf`,
        pdfBase64: Buffer.from('%PDF-1.4 D1 Backup').toString('base64'),
      });

      // When R2 throws, Hono catches the error and returns 500
      const res = await api.request(`/envelopes/${testEnvelopeId}/download`, {}, { DOCUMENTS_BUCKET: faultyR2 });
      expect(res.status).toBe(500);
    });

    it('Verifies single-document retrieval behavior when envelope contains multiple documents', async () => {
      const testEnvelopeId = `env_multi_docs_${randomUUID()}`;
      const doc1Id = `doc_multi_01_${randomUUID()}`;
      const doc2Id = `doc_multi_02_${randomUUID()}`;

      const doc1Pdf = new TextEncoder().encode('%PDF-1.5 Primary Document 1');
      const doc2Pdf = new TextEncoder().encode('%PDF-1.5 Secondary Document 2');

      const doc1Key = StorageService.getDocumentKey(testEnvelopeId, doc1Id);
      const doc2Key = StorageService.getDocumentKey(testEnvelopeId, doc2Id);

      await StorageService.putPdf({}, doc1Key, doc1Pdf);
      await StorageService.putPdf({}, doc2Key, doc2Pdf);

      const db = getDb();
      await db.insert(schema.envelopes).values({
        id: testEnvelopeId,
        title: 'Multi Doc Envelope',
        status: 'draft',
        senderId: 'usr_vlad',
        emailSubject: 'Multi',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.insert(schema.documents).values({
        id: doc1Id,
        envelopeId: testEnvelopeId,
        name: 'Primary_Agreement.pdf',
        fileSize: doc1Pdf.length,
        mimeType: 'application/pdf',
        storageKey: doc1Key,
        orderIndex: 0,
      });
      await db.insert(schema.documents).values({
        id: doc2Id,
        envelopeId: testEnvelopeId,
        name: 'Exhibit_A.pdf',
        fileSize: doc2Pdf.length,
        mimeType: 'application/pdf',
        storageKey: doc2Key,
        orderIndex: 1,
      });

      const res = await api.request(`/envelopes/${testEnvelopeId}/download`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="Primary_Agreement.pdf"');
      const bodyBytes = await res.arrayBuffer();
      expect(new TextDecoder().decode(bodyBytes)).toBe(new TextDecoder().decode(doc1Pdf));
    });

    it('StorageService memoryStore isolation: clearMemoryStore() clears all cached binaries', async () => {
      const key1 = 'envelopes/env_test/doc_1.pdf';
      const key2 = 'certificates/env_test.pdf';

      await StorageService.putPdf({}, key1, new Uint8Array([1, 2, 3]));
      await StorageService.putPdf({}, key2, new Uint8Array([4, 5, 6]));

      expect(StorageService.getMemoryStoreSize()).toBeGreaterThanOrEqual(2);
      expect(StorageService.hasInMemory(key1)).toBe(true);
      expect(StorageService.hasInMemory(key2)).toBe(true);

      StorageService.clearMemoryStore();

      expect(StorageService.getMemoryStoreSize()).toBe(0);
      expect(StorageService.hasInMemory(key1)).toBe(false);
      expect(StorageService.hasInMemory(key2)).toBe(false);
      expect(await StorageService.getPdf({}, key1)).toBeNull();
      expect(await StorageService.getPdfStream({}, key1)).toBeNull();
    });
  });
});
