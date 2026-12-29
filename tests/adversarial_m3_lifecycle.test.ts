import { describe, it, expect, beforeAll } from 'bun:test';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getDb } from '../src/db/index';
import * as schema from '../src/db/schema';
import { EmailService } from '../src/services/email';
import { eq, and, desc } from 'drizzle-orm';

const SAMPLE_PDF_BASE64 = Buffer.from(
  '%PDF-1.4 1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj xref 0 4 0000000000 65535 f 0000000010 00000 n 0000000060 00000 n 00000000115 00000 n trailer<</Size 4/Root 1 0 R>>startxref 190 %%EOF'
).toString('base64');

describe('Milestone 3 Adversarial Challenge Suite: Lifecycle Routing & Fallback Logging', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  // ==========================================================================
  // Category 1: Sequential Signer Progression Invariants
  // ==========================================================================
  describe('1. Sequential Signer Progression Invariants', () => {
    it('enforces strict step-by-step 3-tier routing: tier 1 -> tier 2 -> tier 3 -> completion', async () => {
      const db = getDb();

      // 1. Create envelope with 3 signers in routingOrder 1, 2, 3
      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Adversarial 3-Tier Sequential Agreement',
          documentName: 'contract.pdf',
          pdfBase64: SAMPLE_PDF_BASE64,
          signingOrder: 1, // Strict sequential
          sendImmediately: true,
          recipients: [
            { name: 'Signer Tier 1', email: 'tier1@adversarial.test', role: 'signer', routingOrder: 1 },
            { name: 'Signer Tier 2', email: 'tier2@adversarial.test', role: 'signer', routingOrder: 2 },
            { name: 'Signer Tier 3', email: 'tier3@adversarial.test', role: 'signer', routingOrder: 3 },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 100, y: 100, width: 100, height: 40, recipientIndex: 0 },
            { type: 'signature', pageNumber: 1, x: 100, y: 200, width: 100, height: 40, recipientIndex: 1 },
            { type: 'signature', pageNumber: 1, x: 100, y: 300, width: 100, height: 40, recipientIndex: 2 },
          ],
        }),
      });

      expect(createRes.status).toBe(200);
      const createData = await createRes.json();
      const envelopeId = createData.envelopeId || createData.id;
      const [r1, r2, r3] = createData.recipients;

      // Invariant 1: ONLY Tier 1 recipient invited on initial send
      const logsInit = await db.query.emailLogs.findMany({
        where: eq(schema.emailLogs.envelopeId, envelopeId),
      });
      expect(logsInit.length).toBe(1);
      expect(logsInit[0].recipient).toBe('tier1@adversarial.test');
      expect(logsInit[0].templateType).toBe('invitation');
      expect(logsInit[0].hasIcs).toBe(1);

      // Invariant 2: Submitting Tier 1 signature invites ONLY Tier 2 (NOT Tier 3)
      const sign1Res = await api.request(`/sign/${r1.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'data:image/png;base64,sig1' }),
      });
      expect(sign1Res.status).toBe(200);
      const sign1Data = await sign1Res.json();
      expect(sign1Data.envelopeCompleted).toBe(false);

      const logsAfter1 = await db.query.emailLogs.findMany({
        where: eq(schema.emailLogs.envelopeId, envelopeId),
      });
      expect(logsAfter1.length).toBe(2);
      const recipientsAfter1 = logsAfter1.map((l) => l.recipient);
      expect(recipientsAfter1).toContain('tier1@adversarial.test');
      expect(recipientsAfter1).toContain('tier2@adversarial.test');
      expect(recipientsAfter1).not.toContain('tier3@adversarial.test');

      // Invariant 3: Submitting Tier 2 signature invites Tier 3
      const sign2Res = await api.request(`/sign/${r2.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'data:image/png;base64,sig2' }),
      });
      expect(sign2Res.status).toBe(200);
      const sign2Data = await sign2Res.json();
      expect(sign2Data.envelopeCompleted).toBe(false);

      const logsAfter2 = await db.query.emailLogs.findMany({
        where: eq(schema.emailLogs.envelopeId, envelopeId),
      });
      expect(logsAfter2.length).toBe(3);
      const recipientsAfter2 = logsAfter2.map((l) => l.recipient);
      expect(recipientsAfter2).toContain('tier3@adversarial.test');

      // Invariant 4: Submitting Tier 3 signature completes envelope and notifies all parties
      const sign3Res = await api.request(`/sign/${r3.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'data:image/png;base64,sig3' }),
      });
      expect(sign3Res.status).toBe(200);
      const sign3Data = await sign3Res.json();
      expect(sign3Data.envelopeCompleted).toBe(true);

      const logsFinal = await db.query.emailLogs.findMany({
        where: eq(schema.emailLogs.envelopeId, envelopeId),
      });
      // 3 invitations + 4 completion notices (tier1, tier2, tier3, sender) = 7
      expect(logsFinal.length).toBe(7);
      const completionLogs = logsFinal.filter((l) => l.templateType === 'completed');
      expect(completionLogs.length).toBe(4);

      const completionRecipients = completionLogs.map((l) => l.recipient);
      expect(completionRecipients).toContain('tier1@adversarial.test');
      expect(completionRecipients).toContain('tier2@adversarial.test');
      expect(completionRecipients).toContain('tier3@adversarial.test');
      expect(completionRecipients).toContain('vlad.bordei@docssign.io');

      // Verify completion email contains download and certificate links
      for (const compLog of completionLogs) {
        expect(compLog.bodyText).toContain(`/api/envelopes/${envelopeId}/download`);
        expect(compLog.bodyText).toContain(`/api/envelopes/${envelopeId}/certificate`);
      }
    });

    it('correctly handles non-consecutive routing orders (e.g., 5, 20, 100)', async () => {
      const db = getDb();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Non-Consecutive Routing Agreement',
          documentName: 'contract.pdf',
          pdfBase64: SAMPLE_PDF_BASE64,
          signingOrder: 1,
          sendImmediately: true,
          recipients: [
            { name: 'Signer Order 5', email: 'order5@test.com', role: 'signer', routingOrder: 5 },
            { name: 'Signer Order 20', email: 'order20@test.com', role: 'signer', routingOrder: 20 },
            { name: 'Signer Order 100', email: 'order100@test.com', role: 'signer', routingOrder: 100 },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 100, y: 100, width: 100, height: 40, recipientIndex: 0 },
            { type: 'signature', pageNumber: 1, x: 100, y: 200, width: 100, height: 40, recipientIndex: 1 },
            { type: 'signature', pageNumber: 1, x: 100, y: 300, width: 100, height: 40, recipientIndex: 2 },
          ],
        }),
      });

      const createData = await createRes.json();
      const envelopeId = createData.envelopeId || createData.id;
      const [r5, r20, r100] = createData.recipients;

      // Only order 5 invited
      let logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(1);
      expect(logs[0].recipient).toBe('order5@test.com');

      // Order 5 signs -> order 20 invited
      await api.request(`/sign/${r5.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig5' }),
      });

      logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(2);
      expect(logs.map((l) => l.recipient)).toContain('order20@test.com');
      expect(logs.map((l) => l.recipient)).not.toContain('order100@test.com');

      // Order 20 signs -> order 100 invited
      await api.request(`/sign/${r20.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig20' }),
      });

      logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(3);
      expect(logs.map((l) => l.recipient)).toContain('order100@test.com');
    });

    it('waits for ALL signers in a multi-party tier before inviting next tier', async () => {
      const db = getDb();

      // Tier 1 has TWO signers (1A and 1B), Tier 2 has ONE signer (2A)
      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Multi-Party Tier Envelope',
          documentName: 'agreement.pdf',
          pdfBase64: SAMPLE_PDF_BASE64,
          signingOrder: 1,
          sendImmediately: true,
          recipients: [
            { name: 'Signer 1A', email: 'tier1a@multi.test', role: 'signer', routingOrder: 1 },
            { name: 'Signer 1B', email: 'tier1b@multi.test', role: 'signer', routingOrder: 1 },
            { name: 'Signer 2A', email: 'tier2a@multi.test', role: 'signer', routingOrder: 2 },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 100, y: 100, width: 100, height: 40, recipientIndex: 0 },
            { type: 'signature', pageNumber: 1, x: 100, y: 200, width: 100, height: 40, recipientIndex: 1 },
            { type: 'signature', pageNumber: 1, x: 100, y: 300, width: 100, height: 40, recipientIndex: 2 },
          ],
        }),
      });

      const createData = await createRes.json();
      const envelopeId = createData.envelopeId || createData.id;
      const [r1a, r1b, r2a] = createData.recipients;

      // Both 1A and 1B should be invited initially
      let logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(2);
      const initialRecipients = logs.map((l) => l.recipient);
      expect(initialRecipients).toContain('tier1a@multi.test');
      expect(initialRecipients).toContain('tier1b@multi.test');
      expect(initialRecipients).not.toContain('tier2a@multi.test');

      // Signer 1A signs: Tier 2 must NOT be invited yet because 1B is still pending
      await api.request(`/sign/${r1a.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig1a' }),
      });

      logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(2); // No new invitation triggered
      expect(logs.map((l) => l.recipient)).not.toContain('tier2a@multi.test');

      // Signer 1B signs: Tier 1 is now fully complete -> Tier 2 MUST be invited
      await api.request(`/sign/${r1b.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig1b' }),
      });

      logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(3);
      expect(logs.map((l) => l.recipient)).toContain('tier2a@multi.test');
    });

    it('invites all recipients concurrently when signingOrder is 0 (parallel)', async () => {
      const db = getDb();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Parallel Signing Envelope',
          documentName: 'parallel.pdf',
          pdfBase64: SAMPLE_PDF_BASE64,
          signingOrder: 0, // Parallel
          sendImmediately: true,
          recipients: [
            { name: 'Signer P1', email: 'p1@parallel.test', role: 'signer', routingOrder: 1 },
            { name: 'Signer P2', email: 'p2@parallel.test', role: 'signer', routingOrder: 2 },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 100, y: 100, width: 100, height: 40, recipientIndex: 0 },
            { type: 'signature', pageNumber: 1, x: 100, y: 200, width: 100, height: 40, recipientIndex: 1 },
          ],
        }),
      });

      const createData = await createRes.json();
      const envelopeId = createData.envelopeId || createData.id;

      // Both P1 and P2 should be invited immediately
      const logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      expect(logs.length).toBe(2);
      expect(logs.map((l) => l.recipient)).toContain('p1@parallel.test');
      expect(logs.map((l) => l.recipient)).toContain('p2@parallel.test');
    });
  });

  // ==========================================================================
  // Category 2: Decline & Void State Machine & Calendar Cancellation
  // ==========================================================================
  describe('2. Decline & Void State Machine & Calendar Cancellation', () => {
    it('halts progression upon tier 2 decline and alerts creator with reason', async () => {
      const db = getDb();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Decline Protocol Test',
          documentName: 'decline_test.pdf',
          pdfBase64: SAMPLE_PDF_BASE64,
          signingOrder: 1,
          sendImmediately: true,
          recipients: [
            { name: 'Signer Tier 1', email: 'dec1@test.com', role: 'signer', routingOrder: 1 },
            { name: 'Signer Tier 2', email: 'dec2@test.com', role: 'signer', routingOrder: 2 },
            { name: 'Signer Tier 3', email: 'dec3@test.com', role: 'signer', routingOrder: 3 },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 100, y: 100, width: 100, height: 40, recipientIndex: 0 },
            { type: 'signature', pageNumber: 1, x: 100, y: 200, width: 100, height: 40, recipientIndex: 1 },
            { type: 'signature', pageNumber: 1, x: 100, y: 300, width: 100, height: 40, recipientIndex: 2 },
          ],
        }),
      });

      const createData = await createRes.json();
      const envelopeId = createData.envelopeId || createData.id;
      const [r1, r2, r3] = createData.recipients;

      // Signer 1 signs
      await api.request(`/sign/${r1.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig1' }),
      });

      // Signer 2 declines
      const declineRes = await api.request(`/sign/${r2.signingToken}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Legal indemnification terms unacceptable' }),
      });

      expect(declineRes.status).toBe(200);
      const declineBody = await declineRes.json();
      expect(declineBody.status).toBe('declined');

      // Verify envelope status in database
      const envDb = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, envelopeId) });
      expect(envDb?.status).toBe('declined');
      expect(envDb?.declinedReason).toBe('Legal indemnification terms unacceptable');

      // Verify decline email dispatched to creator
      const logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      const declineEmail = logs.find((l) => l.templateType === 'declined');
      expect(declineEmail).toBeDefined();
      expect(declineEmail?.recipient).toBe('vlad.bordei@docssign.io');
      expect(declineEmail?.bodyText).toContain('Legal indemnification terms unacceptable');

      // Invariant: Signer 3 must NEVER be invited
      expect(logs.map((l) => l.recipient)).not.toContain('dec3@test.com');

      // Invariant: Any further signature submission attempt must return 403 Forbidden
      const submitAfterDecline = await api.request(`/sign/${r3.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig3' }),
      });
      expect(submitAfterDecline.status).toBe(403);
      const errBody = await submitAfterDecline.json();
      expect(errBody.error).toBe('Envelope has been declined');
    });

    it('dispatches METHOD:CANCEL .ics calendar cancellation to signers when envelope is voided', async () => {
      const db = getDb();

      const createRes = await api.request('/envelopes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Void Calendar Protocol Test',
          documentName: 'void_test.pdf',
          pdfBase64: SAMPLE_PDF_BASE64,
          signingOrder: 0,
          sendImmediately: true,
          recipients: [
            { name: 'Signer V1', email: 'v1@test.com', role: 'signer', routingOrder: 1 },
            { name: 'Signer V2', email: 'v2@test.com', role: 'signer', routingOrder: 2 },
          ],
          fields: [
            { type: 'signature', pageNumber: 1, x: 100, y: 100, width: 100, height: 40, recipientIndex: 0 },
            { type: 'signature', pageNumber: 1, x: 100, y: 200, width: 100, height: 40, recipientIndex: 1 },
          ],
        }),
      });

      const createData = await createRes.json();
      const envelopeId = createData.envelopeId || createData.id;
      const [r1] = createData.recipients;

      // Void the envelope
      const voidRes = await api.request(`/envelopes/${envelopeId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Commercial agreement cancelled by executive order' }),
      });

      expect(voidRes.status).toBe(200);
      const voidBody = await voidRes.json();
      expect(voidBody.status).toBe('voided');

      // Verify envelope status in database
      const envDb = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, envelopeId) });
      expect(envDb?.status).toBe('voided');
      expect(envDb?.voidReason).toBe('Commercial agreement cancelled by executive order');

      // Verify email logs for void notifications
      const logs = await db.query.emailLogs.findMany({ where: eq(schema.emailLogs.envelopeId, envelopeId) });
      const voidLogs = logs.filter((l) => l.templateType === 'voided');
      expect(voidLogs.length).toBe(2);

      // Verify that calendar cancellation attachment is indicated in email_logs
      for (const vl of voidLogs) {
        expect(vl.hasIcs).toBe(1);
        expect(vl.status).toBe('logged');
        expect(vl.bodyText).toContain('Commercial agreement cancelled by executive order');
      }

      // Invariant: Submitting signature on voided envelope returns 403 Forbidden
      const submitAfterVoid = await api.request(`/sign/${r1.signingToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signatureData: 'sig' }),
      });
      expect(submitAfterVoid.status).toBe(403);
      const voidErr = await submitAfterVoid.json();
      expect(voidErr.error).toBe('Envelope has been voided');
    });
  });

  // ==========================================================================
  // Category 3: Fallback Logging with Missing SMTP Credentials
  // ==========================================================================
  describe('3. Fallback Logging with Missing SMTP Credentials', () => {
    it('persists outbound emails to email_logs with status logged without throwing exceptions', async () => {
      const db = getDb();

      // Test with completely empty environment
      const res = await EmailService.sendEmail(
        {}, // No SMTP config
        db,
        {
          to: 'fallback.recipient@test.com',
          toName: 'Fallback Signer',
          subject: 'Fallback Test Agreement',
          templateType: 'invitation',
          bodyHtml: '<p>Please review and sign</p>',
          bodyText: 'Please review and sign',
          signingUrl: 'https://docssign.pages.dev/sign/tok_fallback_safe',
        }
      );

      expect(res.ok).toBe(true);
      expect(res.status).toBe('logged');
      expect(res.logId).toMatch(/^eml_/);
      expect(res.messageId).toContain('simulated');

      // Verify record in database
      const row = await db.query.emailLogs.findFirst({ where: eq(schema.emailLogs.id, res.logId) });
      expect(row).toBeDefined();
      expect(row?.recipient).toBe('fallback.recipient@test.com');
      expect(row?.status).toBe('logged');
      expect(row?.signingUrl).toBe('https://docssign.pages.dev/sign/tok_fallback_safe');
      expect(row?.errorMessage).toBeNull();
    });

    it('correctly logs attachments metadata (hasIcs, hasPdf) in fallback mode', async () => {
      const db = getDb();

      const res = await EmailService.sendEmail(
        {},
        db,
        {
          to: 'attachment.test@test.com',
          subject: 'Agreement with Attachments',
          templateType: 'completed',
          bodyHtml: '<p>Completed</p>',
          bodyText: 'Completed',
          attachments: [
            { filename: 'deadline.ics', contentType: 'text/calendar', content: 'BEGIN:VCALENDAR\nEND:VCALENDAR' },
            { filename: 'executed.pdf', contentType: 'application/pdf', content: 'JVBERi0xLjQK' },
          ],
        }
      );

      expect(res.ok).toBe(true);
      const row = await db.query.emailLogs.findFirst({ where: eq(schema.emailLogs.id, res.logId) });
      expect(row?.hasIcs).toBe(1);
      expect(row?.hasPdf).toBe(1);
    });

    it('handles multibyte Unicode, emojis, and large text bodies safely in fallback log', async () => {
      const db = getDb();
      const largeText = 'A'.repeat(25000);

      const res = await EmailService.sendEmail(
        {},
        db,
        {
          to: 'unicode.test@test.com',
          toName: 'テスト ユーザー 🌟',
          subject: '契約書の確認依頼 ✍️ [URGENT]',
          templateType: 'reminder',
          bodyHtml: `<p>${largeText}</p>`,
          bodyText: largeText,
        }
      );

      expect(res.ok).toBe(true);
      const row = await db.query.emailLogs.findFirst({ where: eq(schema.emailLogs.id, res.logId) });
      expect(row?.recipientName).toBe('テスト ユーザー 🌟');
      expect(row?.subject).toBe('契約書の確認依頼 ✍️ [URGENT]');
      expect(row?.bodyText?.length).toBe(25000);
    });
  });

  // ==========================================================================
  // Category 4: Filter Query Attacks & Resilience on GET /emails/logs
  // ==========================================================================
  describe('4. Filter Query Attacks & Resilience on GET /emails/logs', () => {
    it('defends against SQL injection strings in envelopeId, recipient, and status', async () => {
      const sqlInjectionPayloads = [
        "' OR '1'='1",
        "'; DROP TABLE email_logs; --",
        "admin' UNION SELECT 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18 --",
        "1' OR 1=1 ORDER BY id DESC --",
      ];

      for (const payload of sqlInjectionPayloads) {
        const resEnv = await api.request(`/emails/logs?envelopeId=${encodeURIComponent(payload)}`);
        expect(resEnv.status).toBe(200);
        const dataEnv = await resEnv.json();
        expect(Array.isArray(dataEnv)).toBe(true);
        expect(dataEnv.length).toBe(0);

        const resRec = await api.request(`/emails/logs?recipient=${encodeURIComponent(payload)}`);
        expect(resRec.status).toBe(200);
        const dataRec = await resRec.json();
        expect(Array.isArray(dataRec)).toBe(true);
        expect(dataRec.length).toBe(0);

        const resStatus = await api.request(`/emails/logs?status=${encodeURIComponent(payload)}`);
        expect(resStatus.status).toBe(200);
        const dataStatus = await resStatus.json();
        expect(Array.isArray(dataStatus)).toBe(true);
        expect(dataStatus.length).toBe(0);
      }
    });

    it('correctly filters email logs by envelopeId, recipient, and status', async () => {
      const db = getDb();
      const uniqueEnvelopeId = `env_filter_${Date.now()}`;
      const uniqueRecipient = `filter_target_${Date.now()}@test.com`;

      // Create envelope row to satisfy FOREIGN KEY constraint
      await db.insert(schema.envelopes).values({
        id: uniqueEnvelopeId,
        title: 'Filter Envelope',
        status: 'sent',
        senderId: 'usr_vlad',
        emailSubject: 'Filter Subject',
      });

      await EmailService.sendEmail({}, db, {
        envelopeId: uniqueEnvelopeId,
        to: uniqueRecipient,
        subject: 'Target Filter Mail',
        templateType: 'invitation',
        bodyHtml: 'html',
        bodyText: 'text',
      });

      // Filter by envelopeId
      const res1 = await api.request(`/emails/logs?envelopeId=${uniqueEnvelopeId}`);
      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.length).toBe(1);
      expect(data1[0].envelopeId).toBe(uniqueEnvelopeId);

      // Filter by recipient
      const res2 = await api.request(`/emails/logs?recipient=${uniqueRecipient}`);
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.length).toBe(1);
      expect(data2[0].recipient).toBe(uniqueRecipient);

      // Filter by status=logged
      const res3 = await api.request(`/emails/logs?status=logged&envelopeId=${uniqueEnvelopeId}`);
      expect(res3.status).toBe(200);
      const data3 = await res3.json();
      expect(data3.length).toBe(1);

      // Filter by non-existent status
      const res4 = await api.request(`/emails/logs?status=nonexistent&envelopeId=${uniqueEnvelopeId}`);
      expect(res4.status).toBe(200);
      const data4 = await res4.json();
      expect(data4.length).toBe(0);
    });

    it('clamps extreme positive limits to 100', async () => {
      const res = await api.request('/emails/logs?limit=999999');
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBeLessThanOrEqual(100);
    });

    it('returns empty array when offset exceeds available records', async () => {
      const res = await api.request('/emails/logs?offset=99999999');
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(0);
    });

    it('handles non-numeric limit and offset gracefully by defaulting', async () => {
      const res = await api.request('/emails/logs?limit=invalid_limit&offset=invalid_offset');
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
    });

    it('clamps negative limit and offset parameters safely to prevent SQLite syntax errors', async () => {
      // In src/api/routes.ts, limit is clamped via Math.max(1, Math.min(100, limit))
      // and offset via Math.max(0, offset).
      // Negative limit with non-zero offset no longer triggers SQLite syntax error:
      const res = await api.request('/emails/logs?limit=-1&offset=1');
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);

      // Verify negative limit and negative offset together
      const resBothNeg = await api.request('/emails/logs?limit=-5&offset=-10');
      expect(resBothNeg.status).toBe(200);
      const dataBothNeg = await resBothNeg.json();
      expect(Array.isArray(dataBothNeg)).toBe(true);
    });
  });
});
