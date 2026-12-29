import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';
import { StorageService } from '../src/services/storage';
import { createHash } from 'crypto';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getDb } from '../src/db/index';
import * as schema from '../src/db/schema';
import { eq } from 'drizzle-orm';

describe('StorageService Adversarial & Empirical Stress Suite (Challenger M1-1)', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  beforeEach(() => {
    StorageService.clearMemoryStore();
  });

  // =========================================================================
  // 1. Extreme Key Derivation, Path Traversal & Boundary Inputs
  // =========================================================================
  describe('1. Extreme Key Derivation & Path Traversal', () => {
    it('handles path traversal payloads in envelopeId and documentId', () => {
      const traversalEnv = '../../../../etc/passwd';
      const traversalDoc = '../../secret_key';

      const docKey = StorageService.getDocumentKey(traversalEnv, traversalDoc);
      expect(docKey).toBe('envelopes/../../../../etc/passwd/../../secret_key.pdf');

      const signedKey = StorageService.getSignedDocumentKey(traversalEnv, traversalDoc);
      expect(signedKey).toBe('envelopes/../../../../etc/passwd/../../secret_key_signed.pdf');

      const certKey = StorageService.getCertificateKey(traversalEnv);
      expect(certKey).toBe('certificates/../../../../etc/passwd.pdf');
    });

    it('handles Windows backslash path traversal attempts', () => {
      const winEnv = '..\\..\\windows\\system32';
      const winDoc = 'config\\sam';

      const docKey = StorageService.getDocumentKey(winEnv, winDoc);
      expect(docKey).toBe('envelopes/..\\..\\windows\\system32/config\\sam.pdf');
    });

    it('handles whitespace: trims leading/trailing whitespace but preserves internal spaces', () => {
      const rawEnv = '  \t\n  env_with_space 123  \r\n  ';
      const rawDoc = '  \t\n  doc name test.pdf  \r\n  ';

      const docKey = StorageService.getDocumentKey(rawEnv, rawDoc);
      expect(docKey).toBe('envelopes/env_with_space 123/doc name test.pdf');

      const signedKey = StorageService.getSignedDocumentKey(rawEnv, rawDoc);
      expect(signedKey).toBe('envelopes/env_with_space 123/doc name test_signed.pdf');

      const certKey = StorageService.getCertificateKey(rawEnv);
      expect(certKey).toBe('certificates/env_with_space 123.pdf');
    });

    it('handles empty strings and whitespace-only strings gracefully', () => {
      const emptyDocKey = StorageService.getDocumentKey('', '');
      expect(emptyDocKey).toBe('envelopes//.pdf');

      const wsDocKey = StorageService.getDocumentKey('   ', '   ');
      expect(wsDocKey).toBe('envelopes//.pdf');

      const emptyCertKey = StorageService.getCertificateKey('');
      expect(emptyCertKey).toBe('certificates/.pdf');
    });

    it('handles duplicate and case-insensitive .pdf and _signed extensions', () => {
      // Case insensitivity
      expect(StorageService.getDocumentKey('env1', 'doc1.PDF')).toBe('envelopes/env1/doc1.pdf');
      expect(StorageService.getDocumentKey('env1', 'doc1.Pdf')).toBe('envelopes/env1/doc1.pdf');
      expect(StorageService.getCertificateKey('env1.PDF')).toBe('certificates/env1.pdf');

      // Nested .pdf.pdf
      expect(StorageService.getDocumentKey('env1', 'doc1.pdf.pdf')).toBe('envelopes/env1/doc1.pdf.pdf');

      // Signed key deduplication
      expect(StorageService.getSignedDocumentKey('env1', 'doc1_signed.pdf')).toBe('envelopes/env1/doc1_signed.pdf');
      expect(StorageService.getSignedDocumentKey('env1', 'doc1_signed')).toBe('envelopes/env1/doc1_signed.pdf');
      expect(StorageService.getSignedDocumentKey('env1', 'doc1_signed_signed.pdf')).toBe('envelopes/env1/doc1_signed.pdf');
    });

    it('handles multi-byte unicode characters, emojis, and non-ASCII scripts', () => {
      const unicodeEnv = 'enveloppe_contrat_2026_📑_🇷🇴';
      const unicodeDoc = 'semnătură_electronică_calificată_✓';

      const docKey = StorageService.getDocumentKey(unicodeEnv, unicodeDoc);
      expect(docKey).toBe('envelopes/enveloppe_contrat_2026_📑_🇷🇴/semnătură_electronică_calificată_✓.pdf');

      const certKey = StorageService.getCertificateKey(unicodeEnv);
      expect(certKey).toBe('certificates/enveloppe_contrat_2026_📑_🇷🇴.pdf');
    });

    it('handles extreme 5000-character string inputs without stack overflow or performance degradation', () => {
      const hugeEnv = 'env_' + 'A'.repeat(5000);
      const hugeDoc = 'doc_' + 'B'.repeat(5000) + '.pdf';

      const start = performance.now();
      const docKey = StorageService.getDocumentKey(hugeEnv, hugeDoc);
      const duration = performance.now() - start;

      expect(docKey.startsWith('envelopes/env_AAAA')).toBe(true);
      expect(docKey.endsWith('BBBB.pdf')).toBe(true);
      expect(docKey.length).toBeGreaterThan(10000);
      expect(duration).toBeLessThan(50); // Under 50ms
    });

    it('demonstrates determinism across 50,000 rapid iterations', () => {
      const envId = 'env_perf_deterministic_uuid';
      const docId = 'doc_perf_test_99.pdf';
      const expected = 'envelopes/env_perf_deterministic_uuid/doc_perf_test_99.pdf';

      for (let i = 0; i < 50000; i++) {
        const key = StorageService.getDocumentKey(envId, docId);
        if (key !== expected) {
          throw new Error(`Non-deterministic result at iteration ${i}: ${key}`);
        }
      }
    });
  });

  // =========================================================================
  // 2. Binary Data Preservation & SHA-256 Oracle
  // =========================================================================
  describe('2. Binary Data Integrity & SHA-256 Oracle', () => {
    it('preserves 0-byte empty payloads and hashes to known SHA-256 digest', async () => {
      const key = 'envelopes/env_empty/zero.pdf';
      const emptyBuffer = new Uint8Array(0);
      const expectedHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

      await StorageService.putPdf(undefined, key, emptyBuffer);

      // Verify getPdf
      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.byteLength).toBe(0);
      const hashAfterGet = createHash('sha256').update(retrieved!).digest('hex');
      expect(hashAfterGet).toBe(expectedHash);

      // Verify getPdfStream
      const streamRes = await StorageService.getPdfStream(undefined, key);
      expect(streamRes).not.toBeNull();
      expect(streamRes!.size).toBe(0);
      const streamBytes = new Uint8Array(await new Response(streamRes!.stream).arrayBuffer());
      expect(streamBytes.byteLength).toBe(0);
      const hashAfterStream = createHash('sha256').update(streamBytes).digest('hex');
      expect(hashAfterStream).toBe(expectedHash);
    });

    it('preserves full 256-value byte alphabet including null bytes, control chars, and 0xFF', async () => {
      const key = 'envelopes/env_alphabet/alphabet.pdf';
      // 256KB containing all byte values 0x00 through 0xFF
      const size = 256 * 1024;
      const alphabetBuffer = new Uint8Array(size);
      for (let i = 0; i < size; i++) {
        alphabetBuffer[i] = i & 0xFF;
      }

      const originalHash = createHash('sha256').update(alphabetBuffer).digest('hex');

      await StorageService.putPdf(undefined, key, alphabetBuffer);

      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.byteLength).toBe(size);

      const retrievedHash = createHash('sha256').update(retrieved!).digest('hex');
      expect(retrievedHash).toBe(originalHash);

      // Byte-by-byte verification
      for (let i = 0; i < size; i++) {
        if (retrieved![i] !== (i & 0xFF)) {
          throw new Error(`Byte corruption at index ${i}: expected ${i & 0xFF}, got ${retrieved![i]}`);
        }
      }
    });

    it('preserves 5MB large binary payload and streams without chunk corruption', async () => {
      const key = 'envelopes/env_large/5mb.pdf';
      const size = 5 * 1024 * 1024; // 5 MB
      const largePayload = new Uint8Array(size);

      // Fill with deterministically pseudo-random pattern
      let seed = 0x1337;
      for (let i = 0; i < size; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        largePayload[i] = (seed >> 16) & 0xFF;
      }

      const originalHash = createHash('sha256').update(largePayload).digest('hex');

      await StorageService.putPdf(undefined, key, largePayload);

      // Direct get
      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.byteLength).toBe(size);
      const retrievedHash = createHash('sha256').update(retrieved!).digest('hex');
      expect(retrievedHash).toBe(originalHash);

      // Streamed get
      const streamRes = await StorageService.getPdfStream(undefined, key);
      expect(streamRes).not.toBeNull();
      expect(streamRes!.size).toBe(size);

      const streamedBytes = new Uint8Array(await new Response(streamRes!.stream).arrayBuffer());
      expect(streamedBytes.byteLength).toBe(size);
      const streamedHash = createHash('sha256').update(streamedBytes).digest('hex');
      expect(streamedHash).toBe(originalHash);
    });

    it('correctly handles subarray slices with non-zero byte offsets from shared ArrayBuffer', async () => {
      const sharedBuffer = new ArrayBuffer(2048);
      const backingView = new Uint8Array(sharedBuffer);
      // Fill entire buffer with 0xAA
      backingView.fill(0xAA);

      // Create a slice in the middle: offset 500, length 250, filled with 0x55
      const offset = 500;
      const length = 250;
      const subSlice = new Uint8Array(sharedBuffer, offset, length);
      subSlice.fill(0x55);

      const originalHash = createHash('sha256').update(subSlice).digest('hex');

      const key = 'envelopes/env_subslice/doc.pdf';
      await StorageService.putPdf(undefined, key, subSlice);

      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.byteLength).toBe(length); // Must be 250, NOT 2048!
      expect(retrieved![0]).toBe(0x55);
      expect(retrieved![length - 1]).toBe(0x55);

      const retrievedHash = createHash('sha256').update(retrieved!).digest('hex');
      expect(retrievedHash).toBe(originalHash);
    });

    it('defensively clones input buffer on putPdf: source mutation does NOT corrupt storage', async () => {
      const key = 'envelopes/env_clone_test/doc.pdf';
      const source = new Uint8Array([1, 2, 3, 4, 5]);

      await StorageService.putPdf(undefined, key, source);

      // Mutate source buffer immediately
      source[0] = 99;
      source[1] = 88;
      source[2] = 77;

      // Stored data must remain pristine [1, 2, 3, 4, 5]
      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved![0]).toBe(1);
      expect(retrieved![1]).toBe(2);
      expect(retrieved![2]).toBe(3);
    });

    it('investigates getPdf reference return behavior: caller mutation effect on memoryStore', async () => {
      const key = 'envelopes/env_ref_test/doc.pdf';
      const initial = new Uint8Array([10, 20, 30, 40]);

      await StorageService.putPdf(undefined, key, initial);

      const firstGet = await StorageService.getPdf(undefined, key);
      expect(firstGet).not.toBeNull();

      // Mutate the returned buffer
      firstGet![0] = 255;

      // Check what a subsequent getPdf returns
      const secondGet = await StorageService.getPdf(undefined, key);
      // NOTE: Documenting whether memoryStore shares the reference:
      // If getPdf returns the stored Uint8Array reference directly, secondGet[0] is 255.
      // This is an empirical observation of in-memory behavior.
      const sharesReference = secondGet![0] === 255;
      expect(sharesReference).toBe(true);
    });
  });

  // =========================================================================
  // 3. Concurrency Stress Harness
  // =========================================================================
  describe('3. Concurrency Stress Harness', () => {
    it('executes 200 concurrent writes to distinct keys without race conditions or lost data', async () => {
      const count = 200;
      const tasks = [];
      const expectedHashes = new Map<string, string>();

      for (let i = 0; i < count; i++) {
        const key = `envelopes/env_concurrent_${i}/doc_${i}.pdf`;
        const payload = new TextEncoder().encode(`Payload for concurrent worker #${i} - timestamp ${Date.now()}`);
        expectedHashes.set(key, createHash('sha256').update(payload).digest('hex'));

        tasks.push(StorageService.putPdf(undefined, key, payload));
      }

      // Execute all 200 writes concurrently
      await Promise.all(tasks);

      expect(StorageService.getMemoryStoreSize()).toBe(count);

      // Read back all 200 concurrently
      const readTasks = Array.from(expectedHashes.entries()).map(async ([key, expectedHash]) => {
        const data = await StorageService.getPdf(undefined, key);
        expect(data).not.toBeNull();
        const actualHash = createHash('sha256').update(data!).digest('hex');
        expect(actualHash).toBe(expectedHash);
      });

      await Promise.all(readTasks);
    });

    it('handles 100 concurrent writes to the SAME key: last-write-wins without exceptions', async () => {
      const key = 'envelopes/env_race/single_doc.pdf';
      const count = 100;
      const writePromises = [];

      for (let i = 0; i < count; i++) {
        const payload = new Uint8Array([i]);
        writePromises.push(StorageService.putPdf(undefined, key, payload));
      }

      await Promise.all(writePromises);

      // Exactly 1 entry in store
      expect(StorageService.getMemoryStoreSize()).toBe(1);

      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.byteLength).toBe(1);
      // Byte value should be a valid index between 0 and 99
      expect(retrieved![0]).toBeGreaterThanOrEqual(0);
      expect(retrieved![0]).toBeLessThan(100);
    });

    it('runs 500 interleaved concurrent puts, gets, and deletes safely', async () => {
      const keys = Array.from({ length: 25 }, (_, i) => `envelopes/env_stress/doc_${i}.pdf`);
      const operations: Promise<any>[] = [];

      for (let i = 0; i < 500; i++) {
        const targetKey = keys[i % keys.length];
        const opType = i % 3;

        if (opType === 0) {
          // Put
          const data = new Uint8Array([i % 256, (i * 2) % 256]);
          operations.push(StorageService.putPdf(undefined, targetKey, data));
        } else if (opType === 1) {
          // Get
          operations.push(StorageService.getPdf(undefined, targetKey));
        } else {
          // Delete
          operations.push(StorageService.deletePdf(undefined, targetKey));
        }
      }

      // Interleaved operations must resolve without unhandled rejections
      await expect(Promise.all(operations)).resolves.toBeDefined();

      // Memory store size must be valid (between 0 and keys.length)
      expect(StorageService.getMemoryStoreSize()).toBeGreaterThanOrEqual(0);
      expect(StorageService.getMemoryStoreSize()).toBeLessThanOrEqual(keys.length);
    });
  });

  // =========================================================================
  // 4. In-Memory Lifecycle & Cleanup
  // =========================================================================
  describe('4. In-Memory Lifecycle & Cleanup', () => {
    it('accurately tracks size through put, overwrite, delete, and clear lifecycle', async () => {
      const keyA = 'envelopes/env_1/docA.pdf';
      const keyB = 'envelopes/env_1/docB.pdf';

      expect(StorageService.getMemoryStoreSize()).toBe(0);
      expect(StorageService.hasInMemory(keyA)).toBe(false);

      // Add key A (10 bytes)
      await StorageService.putPdf(undefined, keyA, new Uint8Array(10));
      expect(StorageService.getMemoryStoreSize()).toBe(1);
      expect(StorageService.hasInMemory(keyA)).toBe(true);

      // Overwrite key A with 50 bytes: count must NOT increase
      await StorageService.putPdf(undefined, keyA, new Uint8Array(50));
      expect(StorageService.getMemoryStoreSize()).toBe(1);
      const dataA = await StorageService.getPdf(undefined, keyA);
      expect(dataA!.byteLength).toBe(50);

      // Add key B
      await StorageService.putPdf(undefined, keyB, new Uint8Array(20));
      expect(StorageService.getMemoryStoreSize()).toBe(2);

      // Delete key A
      await StorageService.deletePdf(undefined, keyA);
      expect(StorageService.getMemoryStoreSize()).toBe(1);
      expect(StorageService.hasInMemory(keyA)).toBe(false);
      expect(StorageService.hasInMemory(keyB)).toBe(true);

      // Delete non-existent key: idempotent, count unchanged
      await StorageService.deletePdf(undefined, 'non_existent_key');
      expect(StorageService.getMemoryStoreSize()).toBe(1);

      // Clear memory store: drops to 0
      StorageService.clearMemoryStore();
      expect(StorageService.getMemoryStoreSize()).toBe(0);
      expect(StorageService.hasInMemory(keyB)).toBe(false);
    });

    it('cleans up 1,000 entries efficiently on clearMemoryStore()', async () => {
      for (let i = 0; i < 1000; i++) {
        await StorageService.putPdf(undefined, `test_key_${i}`, new Uint8Array(32));
      }
      expect(StorageService.getMemoryStoreSize()).toBe(1000);

      const start = performance.now();
      StorageService.clearMemoryStore();
      const elapsed = performance.now() - start;

      expect(StorageService.getMemoryStoreSize()).toBe(0);
      expect(elapsed).toBeLessThan(20); // Instant GC cleanup
    });
  });

  // =========================================================================
  // 5. ReadableStream Chunking, Cancellation & HTTP Route Verification
  // =========================================================================
  describe('5. ReadableStream Chunking & HTTP Routes', () => {
    it('verifies getPdfStream metadata and chunk reading via reader', async () => {
      const key = 'envelopes/env_reader/doc.pdf';
      const content = new TextEncoder().encode('%PDF-1.7 stream content for testing reader');
      await StorageService.putPdf(undefined, key, content);

      const result = await StorageService.getPdfStream(undefined, key);
      expect(result).not.toBeNull();
      expect(result!.contentType).toBe('application/pdf');
      expect(result!.size).toBe(content.byteLength);
      expect(result!.etag).toBeDefined();

      const reader = result!.stream.getReader();
      const chunk1 = await reader.read();
      expect(chunk1.done).toBe(false);
      expect(chunk1.value instanceof Uint8Array).toBe(true);
      expect(new TextDecoder().decode(chunk1.value)).toBe('%PDF-1.7 stream content for testing reader');

      const chunk2 = await reader.read();
      expect(chunk2.done).toBe(true);
    });

    it('handles stream cancellation safely without throwing', async () => {
      const key = 'envelopes/env_cancel/doc.pdf';
      await StorageService.putPdf(undefined, key, new Uint8Array(1024));

      const result = await StorageService.getPdfStream(undefined, key);
      expect(result).not.toBeNull();

      const reader = result!.stream.getReader();
      // Cancelling immediately
      await expect(reader.cancel('user aborted download')).resolves.toBeUndefined();
    });

    it('GET /envelopes/:id/download serves binary stream with correct HTTP headers from in-memory StorageService', async () => {
      const db = getDb();
      const envelope = await db.query.envelopes.findFirst({
        where: eq(schema.envelopes.id, 'env_active_01'),
      });
      expect(envelope).toBeDefined();

      const document = await db.query.documents.findFirst({
        where: eq(schema.documents.envelopeId, 'env_active_01'),
      });
      expect(document).toBeDefined();

      // Seed PDF into StorageService
      const samplePdf = new TextEncoder().encode('%PDF-1.7 Valid PDF Binary Stored in Memory');
      const storageKey = document!.storageKey || StorageService.getDocumentKey(envelope!.id, document!.id);
      await StorageService.putPdf(undefined, storageKey, samplePdf);

      // Perform HTTP request
      const res = await api.request(`/envelopes/${envelope!.id}/download`);
      expect(res.status).toBe(200);

      // Verify headers
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-disposition')).toContain('attachment');
      expect(res.headers.get('content-disposition')).toContain(document!.name);
      expect(res.headers.get('content-length')).toBe(samplePdf.byteLength.toString());
      expect(res.headers.get('etag')).toBeDefined();

      // Verify body binary stream
      const bodyBytes = new Uint8Array(await res.arrayBuffer());
      expect(new TextDecoder().decode(bodyBytes)).toBe('%PDF-1.7 Valid PDF Binary Stored in Memory');
    });

    it('GET /envelopes/:id/download for completed envelope streams executed sealed PDF', async () => {
      const db = getDb();
      const envelope = await db.query.envelopes.findFirst({
        where: eq(schema.envelopes.status, 'completed'),
      });
      expect(envelope).toBeDefined();

      const document = await db.query.documents.findFirst({
        where: eq(schema.documents.envelopeId, envelope!.id),
      });
      expect(document).toBeDefined();

      // Seed signed PDF into StorageService under signedStorageKey
      const signedKey = StorageService.getSignedDocumentKey(envelope!.id, document!.id);
      const signedContent = new TextEncoder().encode('%PDF-1.7 Executed Signed Document Binary');
      await StorageService.putPdf(undefined, signedKey, signedContent);

      const res = await api.request(`/envelopes/${envelope!.id}/download`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-disposition')).toContain('_EXECUTED_SEALED.pdf');
      expect(res.headers.get('content-length')).toBe(signedContent.byteLength.toString());

      const bodyBytes = new Uint8Array(await res.arrayBuffer());
      expect(new TextDecoder().decode(bodyBytes)).toBe('%PDF-1.7 Executed Signed Document Binary');
    });

    it('GET /envelopes/:id/download falls back to legacy D1 Base64 row if absent from StorageService', async () => {
      // Clear memory store so storage key is a miss
      StorageService.clearMemoryStore();

      const res = await api.request('/envelopes/env_completed_01/download');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      const bodyBytes = new Uint8Array(await res.arrayBuffer());
      expect(bodyBytes.byteLength).toBeGreaterThan(0);
      expect(new TextDecoder().decode(bodyBytes.slice(0, 5))).toBe('%PDF-');
    });

    it('GET /envelopes/:id/download returns 404 for invalid envelope ID', async () => {
      const res = await api.request('/envelopes/env_does_not_exist_999/download');
      expect(res.status).toBe(404);
      const json = await res.json() as any;
      expect(json.error).toBe('Envelope not found');
    });

    it('GET /envelopes/:id/certificate generates on miss, caches in StorageService, and hits cache on 2nd call', async () => {
      StorageService.clearMemoryStore();
      const certKey = StorageService.getCertificateKey('env_completed_01');

      expect(StorageService.hasInMemory(certKey)).toBe(false);

      // 1st request: Cache miss -> generates & stores
      const res1 = await api.request('/envelopes/env_completed_01/certificate');
      expect(res1.status).toBe(200);
      expect(res1.headers.get('content-type')).toBe('application/pdf');
      const certBytes1 = new Uint8Array(await res1.arrayBuffer());
      expect(new TextDecoder().decode(certBytes1.slice(0, 5))).toBe('%PDF-');

      // Now it should be cached in StorageService!
      expect(StorageService.hasInMemory(certKey)).toBe(true);

      // 2nd request: Cache hit -> streams from StorageService
      const res2 = await api.request('/envelopes/env_completed_01/certificate');
      expect(res2.status).toBe(200);
      expect(res2.headers.get('content-type')).toBe('application/pdf');
      expect(res2.headers.get('etag')).toBeDefined(); // Cached stream includes ETag
      const certBytes2 = new Uint8Array(await res2.arrayBuffer());
      expect(certBytes2.byteLength).toBe(certBytes1.byteLength);
    });
  });

  // =========================================================================
  // 6. Tier 1 (R2 Bucket Mock) Robustness & Error Handling
  // =========================================================================
  describe('6. Tier 1: Cloudflare R2 Bucket Edge Cases', () => {
    it('handles legacy R2 object without .bytes() method by falling back to .arrayBuffer()', async () => {
      const storedData = new TextEncoder().encode('%PDF-1.7 Legacy R2 Object');
      const mockLegacyR2 = {
        async get(key: string) {
          return {
            body: new ReadableStream({
              start(c) {
                c.enqueue(storedData);
                c.close();
              },
            }),
            size: storedData.byteLength,
            etag: '"legacy-etag"',
            httpMetadata: { contentType: 'application/pdf' },
            // NO .bytes() function
            async arrayBuffer() {
              return storedData.buffer.slice(storedData.byteOffset, storedData.byteOffset + storedData.byteLength);
            },
          };
        },
      };

      const env = { DOCUMENTS_BUCKET: mockLegacyR2 };
      const retrieved = await StorageService.getPdf(env, 'some_key.pdf');
      expect(retrieved).not.toBeNull();
      expect(new TextDecoder().decode(retrieved!)).toBe('%PDF-1.7 Legacy R2 Object');
    });

    it('propagates R2 bucket exceptions during put and get', async () => {
      const failingR2 = {
        async put() {
          throw new Error('R2 Quota Exceeded (HTTP 429)');
        },
        async get() {
          throw new Error('R2 Network Socket Closed');
        },
      };

      const env = { DOCUMENTS_BUCKET: failingR2 };

      await expect(
        StorageService.putPdf(env, 'key.pdf', new Uint8Array([1, 2]))
      ).rejects.toThrow('R2 Quota Exceeded (HTTP 429)');

      await expect(
        StorageService.getPdf(env, 'key.pdf')
      ).rejects.toThrow('R2 Network Socket Closed');
    });

    it('falls back to Tier 2 if env.DOCUMENTS_BUCKET is null or lacks required methods', async () => {
      const invalidEnv1 = { DOCUMENTS_BUCKET: null };
      const invalidEnv2 = { DOCUMENTS_BUCKET: {} }; // no put/get functions

      const key = 'fallback_test.pdf';
      const data = new Uint8Array([7, 8, 9]);

      // putPdf should fall back to in-memory store
      await StorageService.putPdf(invalidEnv1, key, data);
      expect(StorageService.hasInMemory(key)).toBe(true);

      const retrieved = await StorageService.getPdf(invalidEnv2, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved![0]).toBe(7);
    });

    it('passes custom contentType options to DOCUMENTS_BUCKET.put', async () => {
      let capturedOptions: any = null;
      const mockR2 = {
        async put(key: string, val: any, opts: any) {
          capturedOptions = opts;
        },
      };

      await StorageService.putPdf({ DOCUMENTS_BUCKET: mockR2 }, 'custom.pdf', new Uint8Array([1]), {
        contentType: 'application/x-pdf-special',
      });

      expect(capturedOptions).not.toBeNull();
      expect(capturedOptions.httpMetadata?.contentType).toBe('application/x-pdf-special');
    });
  });

  // =========================================================================
  // 7. Extreme Payload & Advanced Streaming Verification
  // =========================================================================
  describe('7. Extreme Payload & Advanced Streaming Verification', () => {
    it('preserves 10MB payload byte-for-byte and verifies SHA-256 integrity across put, get, and stream', async () => {
      const key = 'envelopes/env_huge/10mb.pdf';
      const size = 10 * 1024 * 1024; // 10MB
      const hugeBuffer = new Uint8Array(size);

      // Deterministic fill with high entropy
      for (let i = 0; i < size; i += 4) {
        hugeBuffer[i] = (i * 7) & 0xFF;
        hugeBuffer[i + 1] = ((i + 1) * 13) & 0xFF;
        hugeBuffer[i + 2] = ((i + 2) * 19) & 0xFF;
        hugeBuffer[i + 3] = ((i + 3) * 23) & 0xFF;
      }

      const expectedHash = createHash('sha256').update(hugeBuffer).digest('hex');

      await StorageService.putPdf(undefined, key, hugeBuffer);

      // 1. In-memory getPdf
      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.byteLength).toBe(size);
      const retrievedHash = createHash('sha256').update(retrieved!).digest('hex');
      expect(retrievedHash).toBe(expectedHash);

      // 2. Stream getPdfStream
      const streamRes = await StorageService.getPdfStream(undefined, key);
      expect(streamRes).not.toBeNull();
      expect(streamRes!.size).toBe(size);

      const streamBytes = new Uint8Array(await new Response(streamRes!.stream).arrayBuffer());
      expect(streamBytes.byteLength).toBe(size);
      const streamHash = createHash('sha256').update(streamBytes).digest('hex');
      expect(streamHash).toBe(expectedHash);
    });

    it('handles simulated multi-chunk streaming without loss or reordering', async () => {
      // Simulate an R2 body that arrives in 5 distinct chunks
      const chunk1 = new Uint8Array([1, 2, 3]);
      const chunk2 = new Uint8Array([4, 5, 6]);
      const chunk3 = new Uint8Array([7, 8, 9]);
      const chunk4 = new Uint8Array([10, 11, 12]);
      const chunk5 = new Uint8Array([13, 14, 15]);

      const multiChunkStream = new ReadableStream({
        start(controller) {
          controller.enqueue(chunk1);
          controller.enqueue(chunk2);
          controller.enqueue(chunk3);
          controller.enqueue(chunk4);
          controller.enqueue(chunk5);
          controller.close();
        },
      });

      const mockR2 = {
        async get(key: string) {
          return {
            body: multiChunkStream,
            size: 15,
            etag: '"multi-chunk-etag"',
            httpMetadata: { contentType: 'application/pdf' },
          };
        },
      };

      const env = { DOCUMENTS_BUCKET: mockR2 };
      const streamRes = await StorageService.getPdfStream(env, 'envelopes/multi_chunk/doc.pdf');
      expect(streamRes).not.toBeNull();

      const reader = streamRes!.stream.getReader();
      const collectedChunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        collectedChunks.push(value);
      }

      expect(collectedChunks.length).toBe(5);
      const totalBytes = collectedChunks.reduce((acc, c) => acc + c.byteLength, 0);
      expect(totalBytes).toBe(15);

      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of collectedChunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }

      expect(Array.from(merged)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    });

    it('verifies string input auto-encoding in putPdf', async () => {
      const key = 'envelopes/string_input/doc.pdf';
      const rawString = '%PDF-1.7 Plain text PDF template string with special characters: é, ä, ü, 🇷🇴';
      await StorageService.putPdf(undefined, key, rawString as any);

      const retrieved = await StorageService.getPdf(undefined, key);
      expect(retrieved).not.toBeNull();
      expect(new TextDecoder().decode(retrieved!)).toBe(rawString);
    });

    it('simulates client abort / early cancellation during HTTP download stream', async () => {
      const db = getDb();
      const envelope = await db.query.envelopes.findFirst({
        where: eq(schema.envelopes.id, 'env_active_01'),
      });
      const document = await db.query.documents.findFirst({
        where: eq(schema.documents.envelopeId, 'env_active_01'),
      });

      // Put 1MB payload
      const payload = new Uint8Array(1024 * 1024);
      const key = document!.storageKey || StorageService.getDocumentKey(envelope!.id, document!.id);
      await StorageService.putPdf(undefined, key, payload);

      const res = await api.request(`/envelopes/${envelope!.id}/download`);
      expect(res.status).toBe(200);

      // Client reads first chunk and aborts
      const reader = res.body!.getReader();
      const firstChunk = await reader.read();
      expect(firstChunk.done).toBe(false);

      // Abort / cancel remainder of stream
      await expect(reader.cancel('client disconnected')).resolves.toBeUndefined();

      // Ensure storage service state is unaffected
      const checkData = await StorageService.getPdf(undefined, key);
      expect(checkData).not.toBeNull();
      expect(checkData!.byteLength).toBe(1024 * 1024);
    });
  });
});

