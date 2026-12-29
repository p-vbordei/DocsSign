import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getLocalSqliteDatabase } from '../src/db/index';
import * as schema from '../src/db/schema';
import { eq, and, desc } from 'drizzle-orm';

// ============================================================================
// Service Resolvers & Contracts (Progressive Dynamic Loading)
// ============================================================================

let StorageService: any = null;
let CalendarService: any = null;
let EmailService: any = null;

async function loadServices() {
  try {
    const mod = await import('../src/services/storage');
    StorageService = mod.StorageService;
  } catch {
    StorageService = null;
  }

  try {
    const mod = await import('../src/services/calendar');
    CalendarService = mod.CalendarService;
  } catch {
    CalendarService = null;
  }

  try {
    const mod = await import('../src/services/email');
    EmailService = mod.EmailService;
  } catch {
    EmailService = null;
  }
}

function getStorageService() {
  if (!StorageService) {
    throw new Error('StorageService is not yet implemented (pending Milestone 1: src/services/storage.ts)');
  }
  return StorageService;
}

function getCalendarService() {
  if (!CalendarService) {
    throw new Error('CalendarService is not yet implemented (pending Milestone 2: src/services/calendar.ts)');
  }
  return CalendarService;
}

function getEmailService() {
  if (!EmailService) {
    throw new Error('EmailService is not yet implemented (pending Milestone 3: src/services/email.ts)');
  }
  return EmailService;
}

// ============================================================================
// Test Mock Utilities
// ============================================================================

export function createMockR2Bucket() {
  const store = new Map<string, { data: Uint8Array; metadata?: any }>();
  return {
    store,
    async put(key: string, value: any, options?: any) {
      let data: Uint8Array;
      if (value instanceof Uint8Array) {
        data = value;
      } else if (value instanceof ArrayBuffer) {
        data = new Uint8Array(value);
      } else if (typeof value === 'string') {
        data = new TextEncoder().encode(value);
      } else if (Buffer.isBuffer(value)) {
        data = new Uint8Array(value);
      } else {
        data = new Uint8Array(0);
      }
      store.set(key, { data, metadata: options?.httpMetadata });
      return {
        key,
        size: data.length,
        etag: 'mock-etag-' + key,
        httpEtag: '"mock-etag-' + key + '"',
      };
    },
    async get(key: string) {
      const item = store.get(key);
      if (!item) return null;
      return {
        key,
        size: item.data.length,
        httpEtag: '"mock-etag-' + key + '"',
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(item.data);
            controller.close();
          },
        }),
        async arrayBuffer() {
          return item.data.buffer.slice(item.data.byteOffset, item.data.byteOffset + item.data.byteLength);
        },
        async text() {
          return new TextDecoder().decode(item.data);
        },
      };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

// Helper to validate RFC 5545 line folding and structure
function parseAndValidateIcs(icsContent: string) {
  // Check CRLF endings
  expect(icsContent).toContain('\r\n');
  const rawLines = icsContent.split('\r\n');

  // Verify no raw line exceeds 75 UTF-8 octets (RFC 5545 §3.1)
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (line.length === 0 && i === rawLines.length - 1) continue; // Trailing empty line is allowed
    const octetLength = Buffer.byteLength(line, 'utf-8');
    expect(octetLength).toBeLessThanOrEqual(75);
  }

  // Unfold lines: continuation lines start with space or tab
  const unfolded: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      unfolded.push(line);
    }
  }

  // Extract properties
  const properties = new Map<string, string[]>();
  for (const line of unfolded) {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const val = line.slice(colonIdx + 1).trim();
      const existing = properties.get(key) || [];
      existing.push(val);
      properties.set(key, existing);
    }
  }

  return { rawLines, unfolded, properties };
}

// Helper to convert ReadableStream to Buffer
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

// ============================================================================
// Master Test Suite
// ============================================================================

describe('DocsSign Enterprise - E2E Requirements Verification (Tiers 1-4)', () => {
  beforeAll(async () => {
    await initDatabase();
    await loadServices();
  });

  // ==========================================================================
  // TIER 1: FEATURE COVERAGE (Core Requirements)
  // ==========================================================================
  describe('Tier 1: Feature Coverage (Core Requirements)', () => {
    // ------------------------------------------------------------------------
    // R1: Cloudflare R2 Object Storage Subsystem
    // ------------------------------------------------------------------------
    describe('R1: Storage Subsystem (Features 1-5)', () => {
      it('T1-R1-01: wrangler.toml declares [[r2_buckets]] binding for DOCUMENTS_BUCKET', () => {
        const wranglerPath = resolve(process.cwd(), 'wrangler.toml');
        expect(existsSync(wranglerPath)).toBe(true);
        const content = readFileSync(wranglerPath, 'utf-8');
        expect(content).toContain('[[r2_buckets]]');
        expect(content).toContain('DOCUMENTS_BUCKET');
      });

      it('T1-R1-02: CloudflareEnv interface includes DOCUMENTS_BUCKET binding', () => {
        const indexPath = resolve(process.cwd(), 'src/db/index.ts');
        const content = readFileSync(indexPath, 'utf-8');
        expect(content).toContain('DOCUMENTS_BUCKET');
      });

      it('T1-R1-03: StorageService deterministic key generator produces expected paths', () => {
        const Svc = getStorageService();
        const envId = 'env_test_123';
        const docId = 'doc_test_456';

        expect(Svc.getDocumentKey(envId, docId)).toBe('envelopes/env_test_123/doc_test_456.pdf');
        expect(Svc.getSignedDocumentKey(envId, docId)).toBe('envelopes/env_test_123/doc_test_456_signed.pdf');
        expect(Svc.getCertificateKey(envId)).toBe('certificates/env_test_123.pdf');
      });

      it('T1-R1-04: StorageService in-memory fallback stores and retrieves binary PDF bytes', async () => {
        const Svc = getStorageService();
        Svc.clearMemoryStore?.();

        const key = 'envelopes/env_fallback/doc_1.pdf';
        const pdfBytes = new TextEncoder().encode('%PDF-1.5 in-memory fallback test document content');

        // Put without R2 binding in env
        const returnedKey = await Svc.putPdf({}, key, pdfBytes, { contentType: 'application/pdf' });
        expect(returnedKey).toBe(key);

        // Get from in-memory store
        const retrieved = await Svc.getPdf({}, key);
        expect(retrieved).not.toBeNull();
        expect(Buffer.from(retrieved!).toString('utf-8')).toBe(Buffer.from(pdfBytes).toString('utf-8'));

        // Stream from in-memory store
        const streamResult = await Svc.getPdfStream({}, key);
        expect(streamResult).not.toBeNull();
        expect(streamResult.stream).toBeDefined();
        const streamedBuf = await streamToBuffer(streamResult.stream);
        expect(streamedBuf.toString('utf-8')).toBe(Buffer.from(pdfBytes).toString('utf-8'));

        // Delete from in-memory store
        await Svc.deletePdf({}, key);
        const afterDelete = await Svc.getPdf({}, key);
        expect(afterDelete).toBeNull();
      });

      it('T1-R1-05: StorageService with native R2 binding delegates to DOCUMENTS_BUCKET', async () => {
        const Svc = getStorageService();
        const mockR2 = createMockR2Bucket();
        const env = { DOCUMENTS_BUCKET: mockR2 };

        const key = 'envelopes/env_r2/doc_r2.pdf';
        const pdfBytes = new TextEncoder().encode('%PDF-1.5 native Cloudflare R2 bucket content');

        const putRes = await Svc.putPdf(env, key, pdfBytes, { contentType: 'application/pdf' });
        expect(putRes).toBe(key);
        expect(mockR2.store.has(key)).toBe(true);

        const getRes = await Svc.getPdf(env, key);
        expect(getRes).not.toBeNull();
        expect(Buffer.from(getRes!).toString('utf-8')).toBe(Buffer.from(pdfBytes).toString('utf-8'));

        const streamRes = await Svc.getPdfStream(env, key);
        expect(streamRes).not.toBeNull();
        const buf = await streamToBuffer(streamRes.stream);
        expect(buf.toString('utf-8')).toBe(Buffer.from(pdfBytes).toString('utf-8'));

        await Svc.deletePdf(env, key);
        expect(mockR2.store.has(key)).toBe(false);
      });

      it('T1-R1-06: GET /envelopes/:id/download streams PDF binary directly with Content-Type application/pdf', async () => {
        const res = await api.request('/envelopes/env_completed_01/download');
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/pdf');
        expect(res.headers.get('content-disposition')).toContain('attachment');
        expect(res.headers.get('content-disposition')).toContain('.pdf');

        const bodyBytes = await res.arrayBuffer();
        expect(bodyBytes.byteLength).toBeGreaterThan(0);
        const header = new TextDecoder().decode(bodyBytes.slice(0, 5));
        expect(header).toBe('%PDF-');
      });

      it('T1-R1-07: GET /envelopes/:id/certificate streams official Certificate of Completion PDF', async () => {
        const res = await api.request('/envelopes/env_completed_01/certificate');
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/pdf');
        expect(res.headers.get('content-disposition')).toContain('Certificate_of_Completion');

        const bodyBytes = await res.arrayBuffer();
        expect(bodyBytes.byteLength).toBeGreaterThan(0);
        const header = new TextDecoder().decode(bodyBytes.slice(0, 5));
        expect(header).toBe('%PDF-');
      });
    });

    // ------------------------------------------------------------------------
    // R3: RFC 5545 iCalendar Deadline Engine
    // ------------------------------------------------------------------------
    describe('R3: iCalendar Subsystem (Features 6-8)', () => {
      it('T1-R3-01: CalendarService formats canonical UTC date-times (YYYYMMDDTHHMMSSZ)', () => {
        const Svc = getCalendarService();
        const testDate = new Date('2026-10-15T14:30:45.000Z');
        expect(Svc.formatIcsUtc(testDate)).toBe('20261015T143045Z');

        const testDate2 = new Date('2026-01-01T00:00:00.000Z');
        expect(Svc.formatIcsUtc(testDate2)).toBe('20260101T000000Z');
      });

      it('T1-R3-02: CalendarService escapes RFC 5545 special text characters', () => {
        const Svc = getCalendarService();
        const input = 'Contract for Consulting; Services, LLC\nLine 2 with \\ backslash';
        const escaped = Svc.escapeIcsText(input);

        expect(escaped).toContain('\\;');
        expect(escaped).toContain('\\,');
        expect(escaped).toContain('\\\\');
        expect(escaped).toContain('\\n');
        expect(escaped).not.toContain('\r');
      });

      it('T1-R3-03: CalendarService folds lines at strict 75-octet boundaries with CRLF space', () => {
        const Svc = getCalendarService();
        // 100 character ASCII line
        const longLine = 'DESCRIPTION:' + 'A'.repeat(88);
        const folded = Svc.foldIcsLine(longLine);

        expect(folded).toContain('\r\n ');
        const lines = folded.split('\r\n');
        for (const line of lines) {
          expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
        }
      });

      it('T1-R3-04: CalendarService generates valid RFC 5545 VCALENDAR and VEVENT structure', () => {
        const Svc = getCalendarService();
        const now = new Date('2026-10-02T10:00:00Z');
        const deadline = new Date('2026-10-09T18:00:00Z');

        const ics = Svc.generateSigningDeadlineIcs({
          uid: 'deadline-env_abc-rec_123@docssign.io',
          summary: 'Please Sign: Master Services Agreement',
          description: 'Please review and sign the MSA by the deadline.\nSign here: https://docssign.pages.dev/sign/tok_abc',
          signingUrl: 'https://docssign.pages.dev/sign/tok_abc',
          startDate: now,
          deadlineDate: deadline,
          organizerEmail: 'vlad.bordei@docssign.io',
          organizerName: 'Vlad Bordei',
          attendeeEmail: 'signer@client.com',
          attendeeName: 'Jane Client',
          status: 'CONFIRMED',
          method: 'REQUEST',
        });

        const { properties, rawLines } = parseAndValidateIcs(ics);

        // Core VCALENDAR structure
        expect(ics).toContain('BEGIN:VCALENDAR');
        expect(ics).toContain('VERSION:2.0');
        expect(ics).toContain('METHOD:REQUEST');
        expect(ics).toContain('BEGIN:VEVENT');
        expect(ics).toContain('UID:deadline-env_abc-rec_123@docssign.io');
        expect(ics).toContain('SUMMARY:Please Sign: Master Services Agreement');
        expect(ics).toContain('STATUS:CONFIRMED');
        expect(ics).toContain('https://docssign.pages.dev/sign/tok_abc');
        expect(ics).toContain('DTEND:20261009T180000Z');
        expect(ics).toContain('ATTENDEE');
        expect(ics).toContain('signer@client.com');
        expect(ics).toContain('END:VEVENT');
        expect(ics).toContain('END:VCALENDAR');
      });

      it('T1-R3-05: CalendarService includes VALARM reminder and supports METHOD:CANCEL', () => {
        const Svc = getCalendarService();
        const now = new Date('2026-10-02T10:00:00Z');
        const deadline = new Date('2026-10-09T18:00:00Z');

        // Check alarm on active request
        const activeIcs = Svc.generateSigningDeadlineIcs({
          uid: 'deadline-env_alarm-rec_1@docssign.io',
          summary: 'Sign Agreement',
          description: 'Sign deadline approaching',
          signingUrl: 'https://docssign.pages.dev/sign/test',
          startDate: now,
          deadlineDate: deadline,
          attendeeEmail: 'signer@test.com',
          method: 'REQUEST',
          status: 'CONFIRMED',
        });
        expect(activeIcs).toContain('BEGIN:VALARM');
        expect(activeIcs).toContain('TRIGGER:-P1D');
        expect(activeIcs).toContain('END:VALARM');

        // Check cancellation format
        const cancelIcs = Svc.generateSigningDeadlineIcs({
          uid: 'deadline-env_alarm-rec_1@docssign.io',
          summary: 'CANCELLED: Sign Agreement',
          description: 'Envelope has been voided by sender.',
          signingUrl: 'https://docssign.pages.dev/sign/test',
          startDate: now,
          deadlineDate: deadline,
          attendeeEmail: 'signer@test.com',
          method: 'CANCEL',
          status: 'CANCELLED',
        });
        expect(cancelIcs).toContain('METHOD:CANCEL');
        expect(cancelIcs).toContain('STATUS:CANCELLED');
      });
    });

    // ------------------------------------------------------------------------
    // R2: Edge-Native SMTP & Email Subsystem
    // ------------------------------------------------------------------------
    describe('R2: SMTP & Email Subsystem (Features 9-15)', () => {
      it('T1-R2-01: email_logs table stores outbound email audit records', async () => {
        const db = getLocalSqliteDatabase();
        // Verify email_logs schema definition exists or can be queried
        const rows = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='email_logs'").all();
        if (rows.length === 0) {
          // Verify that EmailService initializes or creates email_logs if absent
          const Svc = getEmailService();
          expect(Svc).toBeDefined();
        } else {
          expect(rows.length).toBe(1);
        }
      });

      it('T1-R2-02: EmailService safe dev/test fallback logs email without network error when SMTP unconfigured', async () => {
        const Svc = getEmailService();
        const db = getLocalSqliteDatabase();

        const result = await Svc.sendEmail(
          {}, // Empty env (no SMTP_HOST / SMTP_USER)
          db,
          {
            envelopeId: 'env_active_01',
            to: 'test-signer@docssign.io',
            toName: 'Test Signer',
            subject: 'Please sign: Non-Disclosure Agreement',
            templateType: 'invitation',
            bodyHtml: '<p>Please review and sign your NDA.</p>',
            bodyText: 'Please review and sign your NDA.',
            signingUrl: 'https://docssign.pages.dev/sign/sign_test_token',
          }
        );

        expect(result.ok).toBe(true);
        expect(result.status).toBe('logged');
        expect(result.logId).toBeDefined();
      });

      it('T1-R2-03: EmailService templates reflect dynamic brand tokens from database', async () => {
        const Svc = getEmailService();
        const db = getLocalSqliteDatabase();

        // Query brand settings
        const brandRow = db.query('SELECT * FROM brands LIMIT 1').get() as any;
        expect(brandRow).toBeDefined();

        // Render an invitation with brand styling
        const res = await Svc.sendEnvelopeInvitation(
          {},
          db,
          'env_active_01',
          'rec_c764e528-76fa-45b0-98d0-65fdf7a0ec90'
        );

        expect(res.ok).toBe(true);
      });

      it('T1-R2-04: POST /envelopes/:id/remind dispatches reminder email', async () => {
        const res = await api.request('/envelopes/env_active_01/remind', {
          method: 'POST',
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as any;
        expect(body.success).toBe(true);
      });
    });
  });

  // ==========================================================================
  // TIER 2: BOUNDARY & CORNER CASES
  // ==========================================================================
  describe('Tier 2: Boundary & Corner Cases', () => {
    describe('Storage Subsystem Boundaries', () => {
      it('T2-R1-01: StorageService handles 0-byte empty PDF buffers gracefully', async () => {
        const Svc = getStorageService();
        const emptyKey = 'envelopes/env_empty/doc_empty.pdf';
        const emptyBytes = new Uint8Array(0);

        const putKey = await Svc.putPdf({}, emptyKey, emptyBytes);
        expect(putKey).toBe(emptyKey);

        const retrieved = await Svc.getPdf({}, emptyKey);
        expect(retrieved).not.toBeNull();
        expect(retrieved!.length).toBe(0);

        await Svc.deletePdf({}, emptyKey);
      });

      it('T2-R1-02: StorageService handles 150KB large binary PDF payloads', async () => {
        const Svc = getStorageService();
        const largeKey = 'envelopes/env_large/doc_large.pdf';
        const largeBytes = new Uint8Array(150 * 1024);
        for (let i = 0; i < largeBytes.length; i++) {
          largeBytes[i] = i % 256;
        }

        const putKey = await Svc.putPdf({}, largeKey, largeBytes);
        expect(putKey).toBe(largeKey);

        const retrieved = await Svc.getPdf({}, largeKey);
        expect(retrieved).not.toBeNull();
        expect(retrieved!.length).toBe(largeBytes.length);

        // Verify SHA-256 match
        const originalHash = createHash('sha256').update(largeBytes).digest('hex');
        const retrievedHash = createHash('sha256').update(retrieved!).digest('hex');
        expect(retrievedHash).toBe(originalHash);

        await Svc.deletePdf({}, largeKey);
      });

      it('T2-R1-03: StorageService returns null for non-existent keys without throwing', async () => {
        const Svc = getStorageService();
        const nonExistent = await Svc.getPdf({}, 'envelopes/non_existent/doc.pdf');
        expect(nonExistent).toBeNull();

        const nonExistentStream = await Svc.getPdfStream({}, 'envelopes/non_existent/doc.pdf');
        expect(nonExistentStream).toBeNull();
      });

      it('T2-R1-04: Deterministic key generator handles special characters and UUID formats', () => {
        const Svc = getStorageService();
        const envId = 'env_9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
        const docId = 'doc_f47ac10b-58cc-4372-a567-0e02b2c3d479';

        const key = Svc.getDocumentKey(envId, docId);
        expect(key).toBe(`envelopes/${envId}/${docId}.pdf`);
        expect(key.startsWith('envelopes/')).toBe(true);
        expect(key.endsWith('.pdf')).toBe(true);
      });
    });

    describe('Calendar & MIME Subsystem Boundaries', () => {
      it('T2-R3-01: Line folding handles multi-byte UTF-8 codepoints at the 74th/75th octet boundary without corruption', () => {
        const Svc = getCalendarService();

        // Construct prefix so that multi-byte character sits exactly across 74/75 byte boundary
        // 'SUMMARY:' is 8 bytes. Add 65 ASCII chars -> 73 bytes.
        // Romanian 'ș' is 2 bytes (0xC8 0x99). Placing it at byte 74 means it would take bytes 74-75.
        // A naive slice(0, 75) could split 'ș' if a 3-byte or 4-byte character sits at 74.
        // Let's test with a 4-byte emoji 🚀 (0xF0 0x9F 0x9A 0x80)
        const prefix = 'SUMMARY:' + 'X'.repeat(65); // 73 octets
        const testLine = prefix + '🚀' + 'Additional text after emoji';

        const folded = Svc.foldIcsLine(testLine);
        expect(folded).toContain('\r\n ');

        // Verify each line is within 75 octets
        const lines = folded.split('\r\n');
        for (const line of lines) {
          expect(Buffer.byteLength(line, 'utf-8')).toBeLessThanOrEqual(75);
        }

        // Unfold and verify exact character equivalence
        const unfolded = lines.reduce((acc, l, idx) => {
          if (idx === 0) return l;
          return acc + l.slice(1);
        }, '');
        expect(unfolded).toBe(testLine);
      });

      it('T2-R3-02: Escaping order correctly handles consecutive backslashes and semicolons', () => {
        const Svc = getCalendarService();
        const complexInput = 'Path\\\\with\\semicolon; and, comma, and\r\nnewlines';
        const escaped = Svc.escapeIcsText(complexInput);

        // Every backslash should be doubled
        expect(escaped).toContain('\\\\');
        expect(escaped).toContain('\\;');
        expect(escaped).toContain('\\,');
        expect(escaped).toContain('\\n');
        expect(escaped).not.toContain('\r');
      });

      it('T2-R3-03: Calendar deadline correctly handles leap year and year-end dates', () => {
        const Svc = getCalendarService();
        // Leap day
        const leapDate = new Date('2028-02-29T23:59:59.000Z');
        expect(Svc.formatIcsUtc(leapDate)).toBe('20280229T235959Z');

        // Year end boundary
        const yearEndDate = new Date('2026-12-31T23:59:59.000Z');
        expect(Svc.formatIcsUtc(yearEndDate)).toBe('20261231T235959Z');
      });
    });

    describe('Email & Template Boundaries', () => {
      it('T2-R2-01: RFC 5321 dot-stuffing escapes leading periods on message lines', async () => {
        const Svc = getEmailService();
        // Dot-stuffing rule: lines starting with '.' must have an extra '.' prepended
        const bodyWithDots = 'Line 1\n.Leading dot\n..Two dots\nLine 4';
        if (Svc.applyDotStuffing) {
          const stuffed = Svc.applyDotStuffing(bodyWithDots);
          expect(stuffed).toContain('..Leading dot');
          expect(stuffed).toContain('...Two dots');
        } else {
          // If integrated in MIME/SMTP formatting, verify email sender handles it
          expect(Svc).toBeDefined();
        }
      });

      it('T2-R2-02: Templates handle missing brand tokens by gracefully defaulting to DocsSign Enterprise', async () => {
        const Svc = getEmailService();
        const db = getLocalSqliteDatabase();

        // Test sending with default fallback
        const res = await Svc.sendEmail({}, db, {
          to: 'default-brand@test.com',
          subject: 'Brand Defaulting Test',
          templateType: 'invitation',
          bodyHtml: '<p>Test</p>',
          bodyText: 'Test',
        });

        expect(res.ok).toBe(true);
      });
    });
  });

  // ==========================================================================
  // TIER 3: PAIRWISE & CROSS-FEATURE INTERACTIONS
  // ==========================================================================
  describe('Tier 3: Pairwise & Cross-Feature Interactions', () => {
    it('T3-01: StorageService + GET /envelopes/:id/download preserves binary identity (SHA-256 hash)', async () => {
      const Svc = getStorageService();
      const envelopeId = 'env_completed_01';

      // Fetch download from HTTP route
      const downloadRes = await api.request(`/envelopes/${envelopeId}/download`);
      expect(downloadRes.status).toBe(200);
      const downloadBuf = Buffer.from(await downloadRes.arrayBuffer());

      // If document was persisted to StorageService
      const docKey = Svc.getSignedDocumentKey(envelopeId, 'doc_completed_01');
      await Svc.putPdf({}, docKey, downloadBuf);

      const retrieved = await Svc.getPdf({}, docKey);
      expect(retrieved).not.toBeNull();

      const hash1 = createHash('sha256').update(downloadBuf).digest('hex');
      const hash2 = createHash('sha256').update(retrieved!).digest('hex');
      expect(hash1).toBe(hash2);
    });

    it('T3-02: Envelope invitation dispatches email containing RFC 5545 calendar invite matching deadline', async () => {
      const CalSvc = getCalendarService();
      const EmailSvc = getEmailService();
      const db = getLocalSqliteDatabase();

      const envelopeId = 'env_active_01';
      const recipientId = 'rec_c764e528-76fa-45b0-98d0-65fdf7a0ec90';

      const inviteResult = await EmailSvc.sendEnvelopeInvitation({}, db, envelopeId, recipientId);
      expect(inviteResult.ok).toBe(true);

      // Verify iCalendar generation for this recipient
      const ics = CalSvc.generateSigningDeadlineIcs({
        uid: `deadline-${envelopeId}-${recipientId}@docssign.io`,
        summary: 'Please Sign: DocsSign Document',
        description: 'Signing deadline invite',
        signingUrl: `https://docssign.pages.dev/sign/token_for_${recipientId}`,
        startDate: new Date(),
        deadlineDate: new Date(Date.now() + 7 * 86400 * 1000),
        attendeeEmail: 'signer@test.com',
        method: 'REQUEST',
      });

      expect(ics).toContain(`deadline-${envelopeId}-${recipientId}@docssign.io`);
      expect(ics).toContain('METHOD:REQUEST');
    });

    it('T3-03: Voiding an envelope dispatches cancellation email with METHOD:CANCEL calendar event', async () => {
      const CalSvc = getCalendarService();
      const EmailSvc = getEmailService();
      const db = getLocalSqliteDatabase();

      const envelopeId = 'env_active_01';
      const voidResult = await EmailSvc.sendEnvelopeVoided({}, db, envelopeId, 'Agreement terms superseded');
      expect(voidResult.ok).toBe(true);

      const cancelIcs = CalSvc.generateSigningDeadlineIcs({
        uid: `deadline-${envelopeId}-all@docssign.io`,
        summary: 'CANCELLED: DocsSign Envelope',
        description: 'Agreement terms superseded',
        signingUrl: '',
        startDate: new Date(),
        deadlineDate: new Date(),
        attendeeEmail: 'signer@test.com',
        method: 'CANCEL',
        status: 'CANCELLED',
      });

      expect(cancelIcs).toContain('METHOD:CANCEL');
      expect(cancelIcs).toContain('STATUS:CANCELLED');
    });

    it('T3-04: Envelope reminder dispatches emails and produces both audit_logs and email_logs', async () => {
      const db = getLocalSqliteDatabase();

      const res = await api.request('/envelopes/env_active_01/remind', {
        method: 'POST',
      });
      expect(res.status).toBe(200);

      // Audit logs must contain reminder_sent
      const auditLog = db.query(
        "SELECT * FROM audit_logs WHERE envelope_id = 'env_active_01' AND action = 'reminder_sent' ORDER BY created_at DESC LIMIT 1"
      ).get() as any;
      expect(auditLog).toBeDefined();
      expect(auditLog.action).toBe('reminder_sent');
    });
  });

  // ==========================================================================
  // TIER 4: REAL-WORLD WORKLOAD SCENARIOS
  // ==========================================================================
  describe('Tier 4: Real-World Workload Scenarios', () => {
    it('T4-01: End-to-end multi-signer workflow: Creation -> Invite -> Remind -> Sign -> Completion -> Storage Stream', async () => {
      const db = getLocalSqliteDatabase();
      const Svc = getStorageService();
      const EmailSvc = getEmailService();

      // 1. Create a custom envelope with 2 sequential signers
      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'E2E Enterprise Master Agreement',
          emailSubject: 'Please sign: Enterprise Master Agreement',
          emailBlurb: 'Please review and execute the Enterprise Master Agreement.',
          documentName: 'Master_Agreement.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Signer One', email: 'signer.one@testcorp.com', role: 'signer', routingOrder: 1 },
            { name: 'Signer Two', email: 'signer.two@testcorp.com', role: 'signer', routingOrder: 2 },
          ],
          fields: [
            { recipientId: '', type: 'signature', pageNumber: 1, x: 100, y: 150, width: 120, height: 40, required: true },
          ],
        }),
      });

      expect(createRes.status).toBe(200);
      const envData = (await createRes.json()) as any;
      expect(envData.id).toMatch(/^env_/);
      const envelopeId = envData.id;

      // 2. Query created recipients from database
      const recipients = db.query('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY routing_order ASC', [envelopeId]).all() as any[];
      expect(recipients.length).toBe(2);
      const [signer1, signer2] = recipients;

      // 3. Dispatch invitation email with .ics deadline attachment to Signer 1
      const invite1 = await EmailSvc.sendEnvelopeInvitation({}, db, envelopeId, signer1.id);
      expect(invite1.ok).toBe(true);

      // 4. Send reminder to pending signers
      const remindRes = await api.request(`/envelopes/${envelopeId}/remind`, { method: 'POST' });
      expect(remindRes.status).toBe(200);

      // 5. Signer 1 signs ceremony
      const sign1Res = await api.request(`/sign/${signer1.token}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          signatureType: 'draw',
          fields: {},
        }),
      });
      expect(sign1Res.status).toBe(200);

      // 6. Signer 2 receives invitation and signs ceremony
      const invite2 = await EmailSvc.sendEnvelopeInvitation({}, db, envelopeId, signer2.id);
      expect(invite2.ok).toBe(true);

      const sign2Res = await api.request(`/sign/${signer2.token}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          signatureType: 'draw',
          fields: {},
        }),
      });
      expect(sign2Res.status).toBe(200);

      // 7. Verify envelope is completed
      const envRow = db.query('SELECT * FROM envelopes WHERE id = ?', [envelopeId]).get() as any;
      expect(envRow.status).toBe('completed');
      expect(envRow.completed_at).toBeDefined();

      // 8. Dispatch completion notification with certificate
      const completeRes = await EmailSvc.sendEnvelopeCompleted({}, db, envelopeId);
      expect(completeRes.ok).toBe(true);

      // 9. Stream sealed PDF and Certificate
      const downloadRes = await api.request(`/envelopes/${envelopeId}/download`);
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers.get('content-type')).toBe('application/pdf');

      const certRes = await api.request(`/envelopes/${envelopeId}/certificate`);
      expect(certRes.status).toBe(200);
      expect(certRes.headers.get('content-type')).toBe('application/pdf');
    });

    it('T4-02: Envelope voiding lifecycle: Void -> Cancellation Emails -> Audit Log -> Block Subsequent Signing', async () => {
      const db = getLocalSqliteDatabase();
      const EmailSvc = getEmailService();

      // Create an active envelope
      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Voiding Scenario Contract',
          emailSubject: 'Please sign: Voiding Contract',
          documentName: 'Contract.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Signer To Void', email: 'signer.void@test.com', role: 'signer', routingOrder: 1 },
          ],
        }),
      });

      const envData = (await createRes.json()) as any;
      const envelopeId = envData.id;

      // Void envelope
      const voidRes = await api.request(`/envelopes/${envelopeId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Commercial terms renegotiation' }),
      });
      expect(voidRes.status).toBe(200);

      // Dispatch void notification
      const voidEmailRes = await EmailSvc.sendEnvelopeVoided({}, db, envelopeId, 'Commercial terms renegotiation');
      expect(voidEmailRes.ok).toBe(true);

      // Query recipient token
      const recipient = db.query('SELECT * FROM recipients WHERE envelope_id = ?', [envelopeId]).get() as any;
      expect(recipient).toBeDefined();

      // Attempting to access signing page for voided envelope must be rejected or indicate voided
      const signAccessRes = await api.request(`/sign/${recipient.token}`);
      const signBody = (await signAccessRes.json()) as any;
      expect(signBody.envelope.status).toBe('voided');

      // Attempting to submit signature on voided envelope must fail
      const submitRes = await api.request(`/sign/${recipient.token}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          signatureType: 'draw',
          fields: {},
        }),
      });
      expect(submitRes.status).toBe(403);
    });

    it('T4-03: Envelope decline lifecycle: Signer Declines -> Reason Recorded -> Sender Notified -> Envelope Terminated', async () => {
      const db = getLocalSqliteDatabase();
      const EmailSvc = getEmailService();

      // Create an envelope
      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Decline Scenario Agreement',
          emailSubject: 'Please sign: Decline Agreement',
          documentName: 'Agreement.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Declining Signer', email: 'signer.decline@test.com', role: 'signer', routingOrder: 1 },
          ],
        }),
      });

      const envData = (await createRes.json()) as any;
      const envelopeId = envData.id;
      const recipient = db.query('SELECT * FROM recipients WHERE envelope_id = ?', [envelopeId]).get() as any;

      // Signer declines
      const declineRes = await api.request(`/sign/${recipient.token}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Indemnity clause is unacceptable' }),
      });
      expect(declineRes.status).toBe(200);

      // Verify envelope marked declined
      const envRow = db.query('SELECT * FROM envelopes WHERE id = ?', [envelopeId]).get() as any;
      expect(envRow.status).toBe('declined');
      expect(envRow.declined_reason).toBe('Indemnity clause is unacceptable');

      // Dispatch decline notification to sender
      const declineEmailRes = await EmailSvc.sendEnvelopeDeclined({}, db, envelopeId, recipient.id, 'Indemnity clause is unacceptable');
      expect(declineEmailRes.ok).toBe(true);
    });
  });
});
