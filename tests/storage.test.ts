import { describe, it, expect, beforeEach } from 'bun:test';
import { StorageService } from '../src/services/storage';

describe('StorageService Subsystem', () => {
  beforeEach(() => {
    StorageService.clearMemoryStore();
  });

  describe('Deterministic Key Generation', () => {
    it('generates standard document key', () => {
      const key = StorageService.getDocumentKey('env_abc123', 'doc_xyz789');
      expect(key).toBe('envelopes/env_abc123/doc_xyz789.pdf');
    });

    it('strips redundant .pdf from documentId', () => {
      const key = StorageService.getDocumentKey('env_abc123', 'doc_xyz789.pdf');
      expect(key).toBe('envelopes/env_abc123/doc_xyz789.pdf');
    });

    it('generates signed document key', () => {
      const key = StorageService.getSignedDocumentKey('env_abc123', 'doc_xyz789');
      expect(key).toBe('envelopes/env_abc123/doc_xyz789_signed.pdf');
    });

    it('strips duplicate _signed.pdf from signed document key', () => {
      const key1 = StorageService.getSignedDocumentKey('env_abc123', 'doc_xyz789.pdf');
      const key2 = StorageService.getSignedDocumentKey('env_abc123', 'doc_xyz789_signed.pdf');
      expect(key1).toBe('envelopes/env_abc123/doc_xyz789_signed.pdf');
      expect(key2).toBe('envelopes/env_abc123/doc_xyz789_signed.pdf');
    });

    it('generates certificate key', () => {
      const key = StorageService.getCertificateKey('env_abc123');
      expect(key).toBe('certificates/env_abc123.pdf');
    });

    it('trims whitespace and strips .pdf suffixes on all key types', () => {
      expect(StorageService.getDocumentKey('  env_123  ', '  doc_456.pdf  ')).toBe('envelopes/env_123/doc_456.pdf');
      expect(StorageService.getSignedDocumentKey('  env_123  ', '  doc_456_signed.pdf  ')).toBe('envelopes/env_123/doc_456_signed.pdf');
      expect(StorageService.getCertificateKey('  env_123.pdf  ')).toBe('certificates/env_123.pdf');
    });
  });

  describe('Tier 2: In-Memory Fallback Operations', () => {
    it('puts and gets PDF bytes without env.DOCUMENTS_BUCKET', async () => {
      const dummyEnv = {};
      const key = 'envelopes/env_1/doc_1.pdf';
      const sampleBytes = new TextEncoder().encode('%PDF-1.7 Test PDF Content');

      const returnedKey = await StorageService.putPdf(dummyEnv, key, sampleBytes);
      expect(returnedKey).toBe(key);
      expect(StorageService.getMemoryStoreSize()).toBe(1);

      const retrieved = await StorageService.getPdf(dummyEnv, key);
      expect(retrieved).not.toBeNull();
      expect(new TextDecoder().decode(retrieved!)).toBe('%PDF-1.7 Test PDF Content');
    });

    it('streams PDF via getPdfStream and reads full bytes', async () => {
      const key = 'envelopes/env_stream/doc_1.pdf';
      const sampleBytes = new TextEncoder().encode('%PDF-1.7 Streaming Payload');

      await StorageService.putPdf(undefined, key, sampleBytes);

      const streamResult = await StorageService.getPdfStream(undefined, key);
      expect(streamResult).not.toBeNull();
      expect(streamResult!.size).toBe(sampleBytes.byteLength);
      expect(streamResult!.etag).toBeDefined();

      const response = new Response(streamResult!.stream);
      const buffer = await response.arrayBuffer();
      expect(new TextDecoder().decode(buffer)).toBe('%PDF-1.7 Streaming Payload');
    });

    it('returns null for missing keys', async () => {
      const retrieved = await StorageService.getPdf(undefined, 'non_existent.pdf');
      expect(retrieved).toBeNull();

      const streamResult = await StorageService.getPdfStream(undefined, 'non_existent.pdf');
      expect(streamResult).toBeNull();
    });

    it('deletes PDF and is idempotent', async () => {
      const key = 'envelopes/env_del/doc_1.pdf';
      await StorageService.putPdf(undefined, key, new Uint8Array([1, 2, 3]));
      expect(StorageService.hasInMemory(key)).toBe(true);

      await StorageService.deletePdf(undefined, key);
      expect(StorageService.hasInMemory(key)).toBe(false);

      // Deleting again does not throw
      await expect(StorageService.deletePdf(undefined, key)).resolves.toBeUndefined();
    });

    it('clears memory store completely', async () => {
      await StorageService.putPdf(undefined, 'key1', new Uint8Array([1]));
      await StorageService.putPdf(undefined, 'key2', new Uint8Array([2]));
      expect(StorageService.getMemoryStoreSize()).toBe(2);

      StorageService.clearMemoryStore();
      expect(StorageService.getMemoryStoreSize()).toBe(0);
    });

    it('accepts ArrayBuffer, Node Buffer, and Uint8Array uniformly', async () => {
      // 1. ArrayBuffer
      const ab = new ArrayBuffer(4);
      new Uint8Array(ab).set([10, 20, 30, 40]);
      await StorageService.putPdf(undefined, 'ab_key', ab);
      const resAb = await StorageService.getPdf(undefined, 'ab_key');
      expect(resAb).toEqual(new Uint8Array([10, 20, 30, 40]));

      // 2. Node Buffer
      const buf = Buffer.from([50, 60, 70, 80]);
      await StorageService.putPdf(undefined, 'buf_key', buf);
      const resBuf = await StorageService.getPdf(undefined, 'buf_key');
      expect(resBuf).toEqual(new Uint8Array([50, 60, 70, 80]));
    });
  });

  describe('Tier 1: Mock R2 Bucket Integration', () => {
    it('delegates put, get, and delete to DOCUMENTS_BUCKET binding', async () => {
      const bucketStorage = new Map<string, Uint8Array>();

      const mockBucket = {
        async put(key: string, value: any, options: any) {
          bucketStorage.set(key, value);
          return { key, size: value.byteLength };
        },
        async get(key: string) {
          const val = bucketStorage.get(key);
          if (!val) return null;
          return {
            body: new ReadableStream({
              start(c) {
                c.enqueue(val);
                c.close();
              },
            }),
            size: val.byteLength,
            etag: '"r2-mock-etag"',
            httpEtag: '"r2-mock-etag"',
            httpMetadata: { contentType: 'application/pdf' },
            async arrayBuffer() {
              return val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength);
            },
            async bytes() {
              return val;
            },
          };
        },
        async delete(key: string) {
          bucketStorage.delete(key);
        },
      };

      const env = { DOCUMENTS_BUCKET: mockBucket };
      const key = 'envelopes/env_r2/doc_r2.pdf';
      const pdfBytes = new TextEncoder().encode('%PDF-1.7 Cloudflare R2 Object');

      // 1. Put
      await StorageService.putPdf(env, key, pdfBytes);
      expect(bucketStorage.has(key)).toBe(true);
      // In-memory fallback map should not contain it when R2 is active
      expect(StorageService.hasInMemory(key)).toBe(false);

      // 2. Get bytes
      const retrieved = await StorageService.getPdf(env, key);
      expect(retrieved).not.toBeNull();
      expect(new TextDecoder().decode(retrieved!)).toBe('%PDF-1.7 Cloudflare R2 Object');

      // 3. Get stream
      const streamRes = await StorageService.getPdfStream(env, key);
      expect(streamRes).not.toBeNull();
      expect(streamRes!.etag).toBe('"r2-mock-etag"');
      const body = await new Response(streamRes!.stream).arrayBuffer();
      expect(new TextDecoder().decode(body)).toBe('%PDF-1.7 Cloudflare R2 Object');

      // 4. Delete
      await StorageService.deletePdf(env, key);
      expect(bucketStorage.has(key)).toBe(false);
    });
  });
});
