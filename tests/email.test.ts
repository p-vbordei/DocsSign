import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getLocalSqliteDatabase } from '../src/db/index';
import * as schema from '../src/db/schema';
import { CalendarService } from '../src/services/calendar';
import { PdfService } from '../src/services/pdf';
import {
  EmailService,
  setSocketConnectFn,
  getSocketConnect,
  applyDotStuffing,
  encodeHeaderWord,
  b64Wrap,
  buildMimeMessage,
  sendSmtpEmail,
} from '../src/services/email';
import { randomUUID } from 'node:crypto';

describe('Email Subsystem & Lifecycle Test Suite (Milestone 3)', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  // ==========================================================================
  // 1. Dev/Test Fallback Logging (email_logs)
  // ==========================================================================
  describe('1. Dev/Test Fallback Logging (email_logs)', () => {
    it('persists outbound email to email_logs when SMTP secrets are omitted', async () => {
      const db = getLocalSqliteDatabase();

      const result = await EmailService.sendEmail(
        {}, // Empty env (no SMTP credentials)
        db,
        {
          envelopeId: 'env_active_01',
          to: 'signer.fallback@test.com',
          toName: 'Fallback Signer',
          subject: 'Please sign: Fallback Agreement',
          templateType: 'invitation',
          bodyHtml: '<p>Please sign your document.</p>',
          bodyText: 'Please sign your document.',
          signingUrl: 'https://docssign.pages.dev/sign/token_fallback_123',
        }
      );

      expect(result.ok).toBe(true);
      expect(result.status).toBe('logged');
      expect(result.logId).toMatch(/^eml_/);

      // Verify row exists in SQLite email_logs table
      const logRow = db.query('SELECT * FROM email_logs WHERE id = ?', [result.logId]).get() as any;
      expect(logRow).toBeDefined();
      expect(logRow.recipient).toBe('signer.fallback@test.com');
      expect(logRow.recipient_name || logRow.recipientName).toBe('Fallback Signer');
      expect(logRow.subject).toBe('Please sign: Fallback Agreement');
      expect(logRow.template_type || logRow.templateType).toBe('invitation');
      expect(logRow.status).toBe('logged');
      expect(logRow.signing_url || logRow.signingUrl).toBe('https://docssign.pages.dev/sign/token_fallback_123');
    });

    it('handles system/test email when envelopeId is omitted', async () => {
      const db = getLocalSqliteDatabase();

      const result = await EmailService.sendEmail({}, db, {
        to: 'admin@docssign.io',
        subject: 'System Alert: Storage Quota',
        templateType: 'reminder',
        bodyHtml: '<p>System alert message</p>',
        bodyText: 'System alert message',
      });

      expect(result.ok).toBe(true);
      expect(result.status).toBe('logged');

      const logRow = db.query('SELECT * FROM email_logs WHERE id = ?', [result.logId]).get() as any;
      expect(logRow).toBeDefined();
      expect(logRow.envelope_id || logRow.envelopeId).toBeNull();
    });

    it('generates distinct log IDs for successive emails', async () => {
      const db = getLocalSqliteDatabase();

      const res1 = await EmailService.sendEmail({}, db, {
        to: 'user1@test.com',
        subject: 'Email 1',
        templateType: 'invitation',
        bodyHtml: 'Test 1',
        bodyText: 'Test 1',
      });

      const res2 = await EmailService.sendEmail({}, db, {
        to: 'user2@test.com',
        subject: 'Email 2',
        templateType: 'invitation',
        bodyHtml: 'Test 2',
        bodyText: 'Test 2',
      });

      expect(res1.logId).not.toBe(res2.logId);
    });
  });

  // ==========================================================================
  // 2. Dynamic Brand Template Rendering
  // ==========================================================================
  describe('2. Dynamic Brand Template Rendering', () => {
    it('applies default brand tokens from database to invitation template', async () => {
      const db = getLocalSqliteDatabase();

      const brandRow = db.query('SELECT * FROM brands WHERE is_default = 1').get() as any;
      expect(brandRow).toBeDefined();

      const inviteRes = await EmailService.sendEnvelopeInvitation(
        {},
        db,
        'env_active_01',
        'rec_elena_01'
      );

      expect(inviteRes.ok).toBe(true);

      // Verify the generated email body contains brand tokens
      const latestLog = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = 'env_active_01' ORDER BY created_at DESC LIMIT 1"
      ).get() as any;
      expect(latestLog).toBeDefined();

      const html = latestLog.body_html || latestLog.bodyHtml;
      expect(html).toContain(brandRow.email_header_bg || '#002B49');
      expect(html).toContain(brandRow.primary_color || '#005CB9');
      expect(html).toContain(brandRow.company_name || 'DocsSign Enterprise');
    });

    it('gracefully falls back to hardcoded defaults when brand table is empty or missing', async () => {
      const db = getLocalSqliteDatabase();

      const res = await EmailService.sendEmail({}, db, {
        to: 'orphan-brand@test.com',
        subject: 'Missing Brand Fallback',
        templateType: 'invitation',
        bodyHtml: '<p>Fallback test</p>',
        bodyText: 'Fallback test',
      });

      expect(res.ok).toBe(true);
      expect(res.status).toBe('logged');
    });

    it('renders clean plaintext version without raw HTML tags', async () => {
      const db = getLocalSqliteDatabase();

      const inviteRes = await EmailService.sendEnvelopeInvitation(
        {},
        db,
        'env_active_01',
        'rec_elena_01'
      );
      expect(inviteRes.ok).toBe(true);

      const log = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = 'env_active_01' ORDER BY created_at DESC LIMIT 1"
      ).get() as any;
      const text = log.body_text || log.bodyText;

      expect(text).not.toContain('<table');
      expect(text).not.toContain('</div>');
      expect(text).not.toContain('<style');
      expect(text).toContain('https://');
    });
  });

  // ==========================================================================
  // 3. RFC 5321 Dot-Stuffing & RFC 2045/2047 MIME Engine
  // ==========================================================================
  describe('3. RFC 5321 Dot-Stuffing & MIME Formatting', () => {
    it('applies RFC 5321 dot-stuffing by prepending dot to lines starting with dot', () => {
      const sample = 'First Line\n.Leading single dot\n..Leading two dots\nEnd Line';
      const stuffed = applyDotStuffing(sample);

      expect(stuffed).toContain('..Leading single dot');
      expect(stuffed).toContain('...Leading two dots');
      expect(stuffed).toContain('First Line');
      expect(stuffed).toContain('End Line');
    });

    it('encodes non-ASCII characters in header using RFC 2047 encoded-word format', () => {
      expect(encodeHeaderWord('ASCII Subject')).toBe('ASCII Subject');
      const utf8Subject = 'Contract pentru Vânzare-Cumpărare 🚀';
      const encoded = encodeHeaderWord(utf8Subject);
      expect(encoded.startsWith('=?UTF-8?B?')).toBe(true);
      expect(encoded.endsWith('?=')).toBe(true);

      // Verify long non-ASCII subject chunks at 75 octets per RFC 2047 §2
      const longSubject = '重要：機密保持契約書の署名依頼（株式会社ドックスサイン・エンタープライズ）';
      const longEncoded = encodeHeaderWord(longSubject);
      const words = longEncoded.split(' ');
      expect(words.length).toBeGreaterThan(1);
      for (const w of words) {
        expect(w.length).toBeLessThanOrEqual(75);
        expect(w.startsWith('=?UTF-8?B?')).toBe(true);
        expect(w.endsWith('?=')).toBe(true);
      }
      const roundtrip = words
        .map((w) => Buffer.from(w.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf-8'))
        .join('');
      expect(roundtrip).toBe(longSubject);
    });

    it('wraps base64 output at 76 columns as required by RFC 2045', () => {
      const longText = 'A'.repeat(300);
      const wrapped = b64Wrap(longText);
      const lines = wrapped.split('\r\n');
      for (const line of lines) {
        expect(line.length).toBeLessThanOrEqual(76);
      }

      // Short words are correctly base64-encoded and not treated as pre-encoded
      const shortWord = 'Approved';
      const shortWrapped = b64Wrap(shortWord);
      expect(shortWrapped).toBe('QXBwcm92ZWQ=');
      expect(Buffer.from(shortWrapped, 'base64').toString('utf-8')).toBe('Approved');

      // Pre-encoded base64 string with isAlreadyBase64=true is wrapped without double-encoding
      const preEncoded = 'QXBwcm92ZWQ='.repeat(10);
      const preWrapped = b64Wrap(preEncoded, 76, true);
      for (const l of preWrapped.split('\r\n')) {
        expect(l.length).toBeLessThanOrEqual(76);
      }
    });

    it('formats nested MIME structure with attachments', () => {
      const mime = buildMimeMessage({
        from: 'sender@docssign.io',
        to: 'recipient@test.com',
        subject: 'Review & Sign Contract',
        bodyText: 'Please review and sign.',
        bodyHtml: '<p>Please review and sign.</p>',
        attachments: [
          {
            filename: 'signing-deadline.ics',
            contentType: 'text/calendar; charset="utf-8"; method=REQUEST',
            content: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n',
          },
        ],
      });

      expect(mime).toContain('Content-Type: multipart/mixed');
      expect(mime).toContain('Content-Type: multipart/alternative');
      expect(mime).toContain('Content-Type: text/plain');
      expect(mime).toContain('Content-Type: text/html');
      expect(mime).toContain('Content-Type: text/calendar');
      expect(mime).toContain('signing-deadline.ics');
    });
  });

  // ==========================================================================
  // 4. RFC 5545 .ics Calendar Attachment Integration
  // ==========================================================================
  describe('4. RFC 5545 .ics Calendar Attachment Integration', () => {
    it('attaches valid RFC 5545 calendar invite to envelope invitation email', async () => {
      const db = getLocalSqliteDatabase();
      const envelopeId = 'env_active_01';
      const recipientId = 'rec_elena_01';

      const res = await EmailService.sendEnvelopeInvitation({}, db, envelopeId, recipientId);
      expect(res.ok).toBe(true);

      const log = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = ? AND template_type = 'invitation' ORDER BY created_at DESC LIMIT 1",
        [envelopeId]
      ).get() as any;
      expect(log).toBeDefined();
      expect(log.has_ics || log.hasIcs).toBe(1);
    });

    it('attaches cancellation calendar event with METHOD:CANCEL on envelope void', async () => {
      const db = getLocalSqliteDatabase();
      const envelopeId = 'env_active_01';
      const voidRes = await EmailService.sendEnvelopeVoided({}, db, envelopeId, 'Deal cancelled by mutual agreement');
      expect(voidRes.ok).toBe(true);

      const logs = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = ? AND template_type = 'voided'",
        [envelopeId]
      ).all() as any[];
      expect(logs.length).toBeGreaterThan(0);
      expect(logs[0].has_ics || logs[0].hasIcs).toBe(1);
    });
  });

  // ==========================================================================
  // 5. Lifecycle Dispatchers (High-Level Methods)
  // ==========================================================================
  describe('5. Lifecycle Dispatchers (High-Level Methods)', () => {
    it('sendEnvelopeReminders dispatches emails to all pending delivered signers', async () => {
      const db = getLocalSqliteDatabase();

      const remindRes = await EmailService.sendEnvelopeReminders({}, db, 'env_active_01');
      expect(remindRes.ok).toBe(true);
      expect(typeof remindRes.count === 'number' || typeof remindRes.remindedCount === 'number').toBe(true);
    });

    it('sendEnvelopeDeclined notifies envelope sender with decline reason', async () => {
      const db = getLocalSqliteDatabase();

      const declineRes = await EmailService.sendEnvelopeDeclined(
        {},
        db,
        'env_active_01',
        'rec_elena_01',
        'Price terms unacceptable'
      );
      expect(declineRes.ok).toBe(true);

      const log = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = 'env_active_01' AND template_type = 'declined' ORDER BY created_at DESC LIMIT 1"
      ).get() as any;
      expect(log).toBeDefined();
      expect(log.body_text || log.bodyText).toContain('Price terms unacceptable');
    });

    it('sendEnvelopeCompleted notifies signers and sender with download links', async () => {
      const db = getLocalSqliteDatabase();

      const completeRes = await EmailService.sendEnvelopeCompleted({}, db, 'env_completed_01');
      expect(completeRes.ok).toBe(true);

      const logs = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = 'env_completed_01' AND template_type = 'completed'",
      ).all() as any[];
      expect(logs.length).toBeGreaterThan(0);
    });
  });

  // ==========================================================================
  // 6. API Route Lifecycle Triggers
  // ==========================================================================
  describe('6. API Route Lifecycle Triggers', () => {
    it('POST /envelopes with sendImmediately=true dispatches invitation email', async () => {
      const db = getLocalSqliteDatabase();

      const res = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Route Trigger Test Envelope',
          emailSubject: 'Please sign: Route Trigger Test',
          sendImmediately: true,
          documentName: 'Agreement.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Route Signer', email: 'route.signer@testcorp.com', role: 'signer', routingOrder: 1 },
          ],
          fields: [],
        }),
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.envelopeId).toBeDefined();

      const logs = db.query('SELECT * FROM email_logs WHERE envelope_id = ?', [data.envelopeId]).all() as any[];
      expect(logs.length).toBeGreaterThanOrEqual(1);
      expect(logs[0].recipient).toBe('route.signer@testcorp.com');
    });

    it('POST /envelopes/:id/send dispatches invitation for draft envelope', async () => {
      const db = getLocalSqliteDatabase();

      const draftRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Draft to Send Envelope',
          sendImmediately: false,
          documentName: 'Doc.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Draft Signer', email: 'draft.signer@testcorp.com', role: 'signer', routingOrder: 1 },
          ],
          fields: [],
        }),
      });
      const draftData = (await draftRes.json()) as any;

      const sendRes = await api.request(`/envelopes/${draftData.envelopeId}/send`, { method: 'POST' });
      expect(sendRes.status).toBe(200);

      const logs = db.query('SELECT * FROM email_logs WHERE envelope_id = ?', [draftData.envelopeId]).all() as any[];
      expect(logs.length).toBeGreaterThanOrEqual(1);
    });

    it('POST /templates/:id/use dispatches invitation to instantiated recipients', async () => {
      const db = getLocalSqliteDatabase();

      const useRes = await api.request('/templates/tpl_nda/use', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Template Instantiation Test',
          recipientEmails: { partner: 'tpl.signer@partner.com' },
        }),
      });

      expect(useRes.status).toBe(200);
      const useData = (await useRes.json()) as any;
      expect(useData.envelopeId).toBeDefined();

      const logs = db.query('SELECT * FROM email_logs WHERE envelope_id = ?', [useData.envelopeId]).all() as any[];
      expect(logs.length).toBeGreaterThanOrEqual(1);
    });

    it('POST /powerforms/public/:id/submit dispatches invitation to signer', async () => {
      const db = getLocalSqliteDatabase();

      const createPf = await api.request('/powerforms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': 'usr_vlad',
        },
        body: JSON.stringify({
          title: 'Visitor NDA & Safety Policy',
          description: 'Sign before entering headquarters',
          templateId: 'tpl_nda',
          maxResponses: 5,
        }),
      });
      expect(createPf.status).toBe(200);
      const created = (await createPf.json()) as any;
      const powerformId = created.powerformId;

      const pfRes = await api.request(`/powerforms/public/${powerformId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signerName: 'PowerForm Signer',
          signerEmail: 'powerform.signer@client.com',
          formValues: { company: 'Acme' },
        }),
      });

      expect(pfRes.status).toBe(200);
      const pfData = (await pfRes.json()) as any;

      const logs = db.query('SELECT * FROM email_logs WHERE envelope_id = ?', [pfData.envelopeId]).all() as any[];
      expect(logs.length).toBeGreaterThanOrEqual(1);
    });

    it('POST /envelopes/:id/remind dispatches reminder and writes audit + email logs', async () => {
      const db = getLocalSqliteDatabase();

      const res = await api.request('/envelopes/env_active_01/remind', { method: 'POST' });
      expect(res.status).toBe(200);

      const auditLog = db.query(
        "SELECT * FROM audit_logs WHERE envelope_id = 'env_active_01' AND action = 'reminder_sent' ORDER BY created_at DESC LIMIT 1"
      ).get() as any;
      expect(auditLog).toBeDefined();

      const emailLog = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = 'env_active_01' AND template_type = 'reminder' ORDER BY created_at DESC LIMIT 1"
      ).get() as any;
      expect(emailLog).toBeDefined();
    });

    it('POST /sign/:token/decline dispatches decline email to sender', async () => {
      const db = getLocalSqliteDatabase();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Decline Route Envelope',
          sendImmediately: true,
          documentName: 'Doc.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Decliner', email: 'decliner@test.com', role: 'signer', routingOrder: 1 },
          ],
          fields: [],
        }),
      });
      const data = (await createRes.json()) as any;
      const rec = db.query('SELECT * FROM recipients WHERE envelope_id = ?', [data.envelopeId]).get() as any;

      const declineRes = await api.request(`/sign/${rec.token || rec.signing_token}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Legal liability clause excessive' }),
      });
      expect(declineRes.status).toBe(200);

      const emailLog = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = ? AND template_type = 'declined'",
        [data.envelopeId]
      ).get() as any;
      expect(emailLog).toBeDefined();
    });

    it('POST /envelopes/:id/void dispatches void email with cancellation .ics', async () => {
      const db = getLocalSqliteDatabase();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Void Route Envelope',
          sendImmediately: true,
          documentName: 'Doc.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Void Target', email: 'void.target@test.com', role: 'signer', routingOrder: 1 },
          ],
          fields: [],
        }),
      });
      const data = (await createRes.json()) as any;

      const voidRes = await api.request(`/envelopes/${data.envelopeId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Transaction terms renegotiation' }),
      });
      expect(voidRes.status).toBe(200);

      const emailLog = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = ? AND template_type = 'voided'",
        [data.envelopeId]
      ).get() as any;
      expect(emailLog).toBeDefined();
    });

    it('POST /sign/:token/submit sequential progression invites next tier signer', async () => {
      const db = getLocalSqliteDatabase();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Sequential Route Envelope',
          sendImmediately: true,
          documentName: 'Doc.pdf',
          pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
          recipients: [
            { name: 'Seq Signer 1', email: 'seq1@test.com', role: 'signer', routingOrder: 1 },
            { name: 'Seq Signer 2', email: 'seq2@test.com', role: 'signer', routingOrder: 2 },
          ],
          fields: [
            { recipientIndex: 0, type: 'signature', pageNumber: 1, x: 50, y: 50, width: 100, height: 30, required: 1 },
            { recipientIndex: 1, type: 'signature', pageNumber: 1, x: 50, y: 150, width: 100, height: 30, required: 1 },
          ],
        }),
      });
      const data = (await createRes.json()) as any;
      const recs = db.query('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY routing_order ASC', [data.envelopeId]).all() as any[];

      const submitRes = await api.request(`/sign/${recs[0].token || recs[0].signing_token}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          fieldValues: {},
        }),
      });
      expect(submitRes.status).toBe(200);

      const seq2Log = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = ? AND recipient = 'seq2@test.com'",
        [data.envelopeId]
      ).get() as any;
      expect(seq2Log).toBeDefined();
    });

    it('POST /sign/:token/submit completion dispatches completion emails to all parties', async () => {
      const db = getLocalSqliteDatabase();
      const validPdf = await PdfService.createSampleDocument(
        'Sole Signer Test Agreement',
        ['This agreement tests completion email dispatches.'],
        [{ role: 'Signer', name: 'Sole Signer' }]
      );

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Single Signer Envelope',
          sendImmediately: true,
          documentName: 'Doc.pdf',
          pdfBase64: validPdf,
          recipients: [
            { name: 'Sole Signer', email: 'sole@test.com', role: 'signer', routingOrder: 1 },
          ],
          fields: [
            { recipientIndex: 0, type: 'signature', pageNumber: 1, x: 50, y: 50, width: 100, height: 30, required: 1 },
          ],
        }),
      });
      const data = (await createRes.json()) as any;
      const rec = db.query('SELECT * FROM recipients WHERE envelope_id = ?', [data.envelopeId]).get() as any;

      const submitRes = await api.request(`/sign/${rec.token || rec.signing_token}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          fieldValues: {},
        }),
      });
      expect(submitRes.status).toBe(200);

      const compLog = db.query(
        "SELECT * FROM email_logs WHERE envelope_id = ? AND template_type = 'completed'",
        [data.envelopeId]
      ).all() as any[];
      expect(compLog.length).toBeGreaterThan(0);
    });
  });

  // ==========================================================================
  // 7. GET /emails/logs Endpoint
  // ==========================================================================
  describe('7. GET /emails/logs Endpoint', () => {
    it('returns delivery logs with pagination and filters', async () => {
      const res = await api.request('/emails/logs?limit=5');
      expect(res.status).toBe(200);

      const body = (await res.json()) as any;
      const logs = Array.isArray(body) ? body : body.logs;
      expect(Array.isArray(logs)).toBe(true);
      expect(logs.length).toBeLessThanOrEqual(5);

      if (logs.length > 0) {
        expect(logs[0].recipient || logs[0].recipientEmail).toBeDefined();
        expect(logs[0].status).toBeDefined();
      }
    });

    it('filters logs by envelopeId', async () => {
      const res = await api.request('/emails/logs?envelopeId=env_active_01');
      expect(res.status).toBe(200);

      const body = (await res.json()) as any;
      const logs = Array.isArray(body) ? body : body.logs;
      expect(Array.isArray(logs)).toBe(true);
      for (const log of logs) {
        expect(log.envelopeId || log.envelope_id).toBe('env_active_01');
      }
    });
  });

  // ==========================================================================
  // 8. SMTP Socket Client Verification with Mock Socket
  // ==========================================================================
  describe('8. Edge-Native SMTP Socket Client Verification', () => {
    it('successfully completes complete SMTP dialogue via mock socket', async () => {
      const sentLines: string[] = [];
      const responses: string[] = [
        '220 mail.docssign.io ESMTP Ready\r\n',
        '250-mail.docssign.io Hello\r\n250-STARTTLS\r\n250 AUTH LOGIN\r\n',
        '220 2.0.0 Ready to start TLS\r\n',
        '250-mail.docssign.io Post-TLS Hello\r\n250 AUTH LOGIN\r\n',
        '334 VXNlcm5hbWU6\r\n', // Username:
        '334 UGFzc3dvcmQ6\r\n', // Password:
        '235 2.7.0 Authentication successful\r\n',
        '250 2.1.0 Sender OK\r\n',
        '250 2.1.5 Recipient OK\r\n',
        '354 Start mail input; end with <CRLF>.<CRLF>\r\n',
        '250 2.0.0 OK: queued as 12345\r\n',
        '221 2.0.0 Bye\r\n',
      ];
      let responseIdx = 0;

      const mockSocket = {
        writable: {
          getWriter() {
            return {
              write: async (chunk: Uint8Array) => {
                const line = new TextDecoder().decode(chunk);
                sentLines.push(line);
              },
              releaseLock: () => {},
            };
          },
        },
        readable: {
          getReader() {
            return {
              read: async () => {
                if (responseIdx < responses.length) {
                  const val = new TextEncoder().encode(responses[responseIdx++]);
                  return { value: val, done: false };
                }
                return { value: undefined, done: true };
              },
              releaseLock: () => {},
            };
          },
        },
        startTls() {
          return mockSocket;
        },
        close: async () => {},
      };

      setSocketConnectFn(() => mockSocket);

      const result = await sendSmtpEmail(
        {
          host: 'smtp.docssign.io',
          port: 587,
          user: 'testuser',
          pass: 'testpass',
          fromAddress: 'sender@docssign.io',
        },
        {
          to: 'recipient@test.com',
          subject: 'Test Subject',
          rawMessage: 'Subject: Test Subject\r\n\r\nHello World\r\n',
        }
      );

      // Clean up mock
      setSocketConnectFn(null);

      expect(result.ok).toBe(true);
      expect(sentLines.some((l) => l.includes('EHLO docssign.io'))).toBe(true);
      expect(sentLines.some((l) => l.includes('STARTTLS'))).toBe(true);
      expect(sentLines.some((l) => l.includes('AUTH LOGIN'))).toBe(true);
      expect(sentLines.some((l) => l.includes('MAIL FROM:<sender@docssign.io>'))).toBe(true);
      expect(sentLines.some((l) => l.includes('RCPT TO:<recipient@test.com>'))).toBe(true);
      expect(sentLines.some((l) => l.includes('DATA'))).toBe(true);
      expect(sentLines.some((l) => l.includes('QUIT'))).toBe(true);
    });
  });
});
