/**
 * StorageService - Object Storage Client with Cloudflare R2 and In-Memory Fallback
 * 
 * Provides unified binary storage for original PDFs, executed signed PDFs,
 * and Certificates of Completion.
 * 
 * Fallback Hierarchy:
 * 1. Cloudflare R2 Bucket (`env.DOCUMENTS_BUCKET`)
 * 2. In-Memory Map (`Map<string, Uint8Array>`) for dev and test environments
 * 3. Route-level D1 Base64 row fallback for legacy envelopes
 */

export interface StorageStreamResult {
  stream: ReadableStream;
  size?: number;
  etag?: string;
  contentType?: string;
}

export interface PutPdfOptions {
  contentType?: string;
}

export class StorageService {
  /**
   * Process-level in-memory storage fallback for dev / test environments
   */
  private static memoryStore = new Map<string, Uint8Array>();

  /**
   * Deterministic key generator for original document PDFs
   * Pattern: envelopes/{envelopeId}/{documentId}.pdf
   */
  static getDocumentKey(envelopeId: string, documentId: string): string {
    const cleanEnvId = envelopeId.trim();
    const cleanDocId = documentId.trim().replace(/\.pdf$/i, '');
    return `envelopes/${cleanEnvId}/${cleanDocId}.pdf`;
  }

  /**
   * Deterministic key generator for executed/signed document PDFs
   * Pattern: envelopes/{envelopeId}/{documentId}_signed.pdf
   */
  static getSignedDocumentKey(envelopeId: string, documentId: string): string {
    const cleanEnvId = envelopeId.trim();
    const cleanDocId = documentId.trim().replace(/(_signed)?\.pdf$/i, '').replace(/_signed$/, '');
    return `envelopes/${cleanEnvId}/${cleanDocId}_signed.pdf`;
  }

  /**
   * Deterministic key generator for Certificates of Completion
   * Pattern: certificates/{envelopeId}.pdf
   */
  static getCertificateKey(envelopeId: string): string {
    const cleanEnvId = envelopeId.trim().replace(/\.pdf$/i, '');
    return `certificates/${cleanEnvId}.pdf`;
  }

  /**
   * Stores PDF binary data into Cloudflare R2 or in-memory map.
   * Returns the storage key.
   */
  static async putPdf(
    env: any,
    key: string,
    data: Uint8Array | ArrayBuffer | Buffer,
    options?: PutPdfOptions
  ): Promise<string> {
    const contentType = options?.contentType || 'application/pdf';

    // Normalize input data to an independent Uint8Array slice
    let bytes: Uint8Array;
    if (data instanceof ArrayBuffer) {
      bytes = new Uint8Array(data.slice(0));
    } else if (data instanceof Uint8Array) {
      bytes = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    } else if (typeof data === 'string') {
      bytes = new TextEncoder().encode(data);
    } else {
      bytes = new Uint8Array(data as any);
    }

    // Tier 1: Cloudflare R2 Bucket
    if (env?.DOCUMENTS_BUCKET && typeof env.DOCUMENTS_BUCKET.put === 'function') {
      await env.DOCUMENTS_BUCKET.put(key, bytes, {
        httpMetadata: {
          contentType,
        },
      });
      return key;
    }

    // Tier 2: In-Memory Map Fallback
    StorageService.memoryStore.set(key, bytes);
    return key;
  }

  /**
   * Retrieves binary PDF data from Cloudflare R2 or in-memory map.
   * Returns Uint8Array if found, or null otherwise.
   */
  static async getPdf(env: any, key: string): Promise<Uint8Array | null> {
    // Tier 1: Cloudflare R2 Bucket
    if (env?.DOCUMENTS_BUCKET && typeof env.DOCUMENTS_BUCKET.get === 'function') {
      const obj = await env.DOCUMENTS_BUCKET.get(key);
      if (obj) {
        if (typeof obj.bytes === 'function') {
          return await obj.bytes();
        }
        const ab = await obj.arrayBuffer();
        return new Uint8Array(ab);
      }
    }

    // Tier 2: In-Memory Map Fallback
    const inMemory = StorageService.memoryStore.get(key);
    if (inMemory) {
      return inMemory;
    }

    return null;
  }

  /**
   * Retrieves a streaming response for the PDF object.
   * Returns ReadableStream along with size and etag if available, or null if not found.
   */
  static async getPdfStream(
    env: any,
    key: string
  ): Promise<StorageStreamResult | null> {
    // Tier 1: Cloudflare R2 Bucket
    if (env?.DOCUMENTS_BUCKET && typeof env.DOCUMENTS_BUCKET.get === 'function') {
      const obj = await env.DOCUMENTS_BUCKET.get(key);
      if (obj) {
        return {
          stream: obj.body,
          size: obj.size,
          etag: obj.etag || obj.httpEtag,
          contentType: obj.httpMetadata?.contentType || 'application/pdf',
        };
      }
    }

    // Tier 2: In-Memory Map Fallback
    const inMemory = StorageService.memoryStore.get(key);
    if (inMemory) {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(inMemory);
          controller.close();
        },
      });

      return {
        stream,
        size: inMemory.byteLength,
        etag: `"${inMemory.byteLength.toString(16)}-${key.replace(/[^a-zA-Z0-9]/g, '_')}"`,
        contentType: 'application/pdf',
      };
    }

    return null;
  }

  /**
   * Deletes a PDF object from Cloudflare R2 and in-memory map.
   */
  static async deletePdf(env: any, key: string): Promise<void> {
    if (env?.DOCUMENTS_BUCKET && typeof env.DOCUMENTS_BUCKET.delete === 'function') {
      await env.DOCUMENTS_BUCKET.delete(key);
    }
    StorageService.memoryStore.delete(key);
  }

  /**
   * Clears the in-memory fallback store.
   * Useful for test lifecycle isolation.
   */
  static clearMemoryStore(): void {
    StorageService.memoryStore.clear();
  }

  /**
   * Returns current count of items stored in in-memory fallback.
   */
  static getMemoryStoreSize(): number {
    return StorageService.memoryStore.size;
  }

  /**
   * Checks if key exists in in-memory store.
   */
  static hasInMemory(key: string): boolean {
    return StorageService.memoryStore.has(key);
  }
}
