import { describe, it, expect, beforeAll } from 'bun:test';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getLocalSqliteDatabase } from '../src/db/index';
import { EmailService } from '../src/services/email';

const SAMPLE_PDF = 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==';

describe('Audit and Bug Fixes Verification Suite', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  // Bug 2: PIN failure feedback
  it('Bug 2: returns invalidCode: true on incorrect access code, false on initial load', async () => {
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'PIN Verification Envelope',
        emailSubject: 'Sign with PIN',
        documentName: 'pin_doc.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [
          { name: 'PIN Signer', email: 'pin@test.com', role: 'signer', accessCode: '9876' },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const token = created.recipients[0].signingToken;

    // Load without code
    const initialRes = await api.request(`/sign/${token}`);
    expect(initialRes.status).toBe(200);
    const initialBody = await initialRes.json() as any;
    expect(initialBody.requiresAccessCode).toBe(true);
    expect(initialBody.invalidCode).toBe(false);

    // Load with incorrect code
    const wrongRes = await api.request(`/sign/${token}?code=0000`);
    expect(wrongRes.status).toBe(200);
    const wrongBody = await wrongRes.json() as any;
    expect(wrongBody.requiresAccessCode).toBe(true);
    expect(wrongBody.invalidCode).toBe(true);

    // Load with correct code
    const correctRes = await api.request(`/sign/${token}?code=9876`);
    expect(correctRes.status).toBe(200);
    const correctBody = await correctRes.json() as any;
    expect(correctBody.requiresAccessCode).toBeUndefined();
    expect(correctBody.recipient.name).toBe('PIN Signer');
  });

  // Bug 3: Cross-signer field isolation
  it('Bug 3: prevents cross-signer field overwrite in POST /sign/:token/submit', async () => {
    const db = getLocalSqliteDatabase();
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cross-Signer Isolation Envelope',
        emailSubject: 'Sign isolated fields',
        documentName: 'isolation.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [
          { name: 'Signer A', email: 'signera@test.com', role: 'signer' },
          { name: 'Signer B', email: 'signerb@test.com', role: 'signer' },
        ],
        fields: [
          { recipientIndex: 0, type: 'text', label: 'Field A', pageNumber: 1, x: 10, y: 10, width: 100, height: 30 },
          { recipientIndex: 1, type: 'text', label: 'Field B', pageNumber: 1, x: 10, y: 50, width: 100, height: 30 },
        ],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const tokenA = created.recipients[0].signingToken;

    // Get fields
    const loadA = await api.request(`/sign/${tokenA}`);
    const bodyA = await loadA.json() as any;
    const fieldA = bodyA.fields.find((f: any) => f.label === 'Field A');
    const fieldB = bodyA.fields.find((f: any) => f.label === 'Field B');

    // Signer A attempts to submit a value for Field B (which belongs to Signer B)
    const submitA = await api.request(`/sign/${tokenA}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldValues: {
          [fieldA.id]: 'Signer A Valid Value',
          [fieldB.id]: 'Malicious Attempt Overwrite B',
        },
      }),
    });
    expect(submitA.status).toBe(200);

    // Verify in database: Field A must be updated, Field B must remain null/empty
    const rowA = db.query('SELECT value FROM fields WHERE id = ?', [fieldA.id]).get() as any;
    const rowB = db.query('SELECT value FROM fields WHERE id = ?', [fieldB.id]).get() as any;
    expect(rowA.value).toBe('Signer A Valid Value');
    expect(rowB.value).toBeNull();
  });

  // Bug 4: Sequential recipient status
  it('Bug 4: sets tier 1 to delivered and subsequent tiers to waiting, updating tier 2 on tier 1 submit', async () => {
    const db = getLocalSqliteDatabase();
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Sequential Status Envelope',
        emailSubject: 'Sequential Flow',
        documentName: 'seq.pdf',
        pdfBase64: SAMPLE_PDF,
        signingOrder: 1,
        recipients: [
          { name: 'Seq 1', email: 'seq1@test.com', role: 'signer', routingOrder: 1 },
          { name: 'Seq 2', email: 'seq2@test.com', role: 'signer', routingOrder: 2 },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const envId = created.envelopeId;
    const token1 = created.recipients[0].signingToken;

    // Check DB status initially
    const r1Initial = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 1', [envId]).get() as any;
    const r2Initial = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 2', [envId]).get() as any;
    expect(r1Initial.status).toBe('delivered');
    expect(r2Initial.status).toBe('waiting');

    // Submit tier 1
    const submitRes = await api.request(`/sign/${token1}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fieldValues: {} }),
    });
    expect(submitRes.status).toBe(200);

    // Check DB status after tier 1 submission: tier 2 must now be 'delivered'
    const r2After = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 2', [envId]).get() as any;
    expect(r2After.status).toBe('delivered');
  });

  it('Bug 4: POST /envelopes/:id/send on sequential draft sets only tier 1 to delivered', async () => {
    const db = getLocalSqliteDatabase();
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Sequential Draft Envelope',
        emailSubject: 'Sequential Draft Flow',
        documentName: 'seq_draft.pdf',
        pdfBase64: SAMPLE_PDF,
        signingOrder: 1,
        recipients: [
          { name: 'Draft Seq 1', email: 'dseq1@test.com', role: 'signer', routingOrder: 1 },
          { name: 'Draft Seq 2', email: 'dseq2@test.com', role: 'signer', routingOrder: 2 },
        ],
        fields: [],
        sendImmediately: false,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const envId = created.envelopeId;

    // Initially both waiting
    const r1Before = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 1', [envId]).get() as any;
    const r2Before = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 2', [envId]).get() as any;
    expect(r1Before.status).toBe('waiting');
    expect(r2Before.status).toBe('waiting');

    // Send envelope
    const sendRes = await api.request(`/envelopes/${envId}/send`, { method: 'POST' });
    expect(sendRes.status).toBe(200);

    // After send: tier 1 is delivered, tier 2 is still waiting
    const r1After = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 1', [envId]).get() as any;
    const r2After = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND routing_order = 2', [envId]).get() as any;
    expect(r1After.status).toBe('delivered');
    expect(r2After.status).toBe('waiting');
  });

  // Bug 5: Reminder targeting in sequential mode
  it('Bug 5: POST /envelopes/:id/remind and EmailService remind only active tier signers in sequential mode', async () => {
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Reminder Sequential Envelope',
        emailSubject: 'Please sign sequentially',
        documentName: 'remind_seq.pdf',
        pdfBase64: SAMPLE_PDF,
        signingOrder: 1,
        recipients: [
          { name: 'Remind Tier 1', email: 'remind1@test.com', role: 'signer', routingOrder: 1 },
          { name: 'Remind Tier 2', email: 'remind2@test.com', role: 'signer', routingOrder: 2 },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const envId = created.envelopeId;

    const remindRes = await api.request(`/envelopes/${envId}/remind`, { method: 'POST' });
    expect(remindRes.status).toBe(200);
    const remindBody = await remindRes.json() as any;
    // Only Tier 1 is active/pending, Tier 2 is in waiting
    expect(remindBody.remindedCount).toBe(1);

    // Test EmailService.sendEnvelopeReminders directly
    const db = getLocalSqliteDatabase();
    const serviceRes = await EmailService.sendEnvelopeReminders({}, db, envId);
    expect(serviceRes.remindedCount).toBe(1);
  });

  // Bug 6: KBA answer key leak
  it('Bug 6: GET /sign/:token/kba/questions does not leak correctIndex', async () => {
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'KBA Leak Test Envelope',
        emailSubject: 'KBA Test',
        documentName: 'kba.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [
          { name: 'KBA User', email: 'kbauser@test.com', role: 'signer', authType: 'kba' },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const token = created.recipients[0].signingToken;

    const qRes = await api.request(`/sign/${token}/kba/questions`);
    expect(qRes.status).toBe(200);
    const qBody = await qRes.json() as any;
    expect(qBody.questions.length).toBeGreaterThan(0);
    for (const q of qBody.questions) {
      expect(q.correctIndex).toBeUndefined();
    }
  });

  // Bug 8: Audit log actor resolution
  it('Bug 8: resolves actor from x-user-id header in create, send, void, remind, and template use', async () => {
    const db = getLocalSqliteDatabase();

    // 1. POST /envelopes with x-user-id: usr_elena
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'usr_elena',
      },
      body: JSON.stringify({
        title: 'Actor Resolution Envelope',
        emailSubject: 'Actor Subject',
        documentName: 'actor.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [{ name: 'Signer', email: 's@test.com', role: 'signer' }],
        fields: [],
        sendImmediately: false,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const envId = created.envelopeId;

    const createAudit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'envelope_created'", [envId]).get() as any;
    expect(createAudit.actor_name).toBe('Elena Popescu');
    expect(createAudit.actor_email).toBe('elena.popescu@enterprise.ro');

    // 2. POST /envelopes/:id/send with x-user-id: usr_ana
    const sendRes = await api.request(`/envelopes/${envId}/send`, {
      method: 'POST',
      headers: { 'x-user-id': 'usr_ana' },
    });
    expect(sendRes.status).toBe(200);
    const sendAudit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'envelope_sent'", [envId]).get() as any;
    expect(sendAudit.actor_name).toBe('Ana Ionescu');

    // 3. POST /envelopes/:id/remind with x-user-id: usr_elena
    const remindRes = await api.request(`/envelopes/${envId}/remind`, {
      method: 'POST',
      headers: { 'x-user-id': 'usr_elena' },
    });
    expect(remindRes.status).toBe(200);
    const remindAudit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'reminder_sent'", [envId]).get() as any;
    expect(remindAudit.actor_name).toBe('Elena Popescu');

    // 4. POST /envelopes/:id/void with x-user-id: usr_ana
    const voidRes = await api.request(`/envelopes/${envId}/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'usr_ana',
      },
      body: JSON.stringify({ reason: 'Voided by Ana' }),
    });
    expect(voidRes.status).toBe(200);
    const voidAudit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'envelope_voided'", [envId]).get() as any;
    expect(voidAudit.actor_name).toBe('Ana Ionescu');

    // 5. POST /templates/:id/use with x-user-id: usr_elena
    const useRes = await api.request('/templates/tpl_nda/use', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'usr_elena',
      },
      body: JSON.stringify({
        title: 'Elena Templated Envelope',
      }),
    });
    expect(useRes.status).toBe(200);
    const useData = await useRes.json() as any;
    const tplEnv = db.query('SELECT sender_id FROM envelopes WHERE id = ?', [useData.envelopeId]).get() as any;
    expect(tplEnv.sender_id).toBe('usr_elena');

    const tplAudit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'envelope_created'", [useData.envelopeId]).get() as any;
    expect(tplAudit).toBeDefined();
    expect(tplAudit.actor_name).toBe('Elena Popescu');
    expect(tplAudit.actor_email).toBe('elena.popescu@enterprise.ro');
  });

  // Bug 7: Dashboard Void button and voiding lifecycle
  it('Bug 7: voids delivered envelope, rejects voiding completed or nonexistent envelope', async () => {
    const db = getLocalSqliteDatabase();
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Void Lifecycle Envelope',
        emailSubject: 'Void Test',
        documentName: 'void.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [{ name: 'Void Target', email: 'void@test.com', role: 'signer' }],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const envId = created.envelopeId;

    // Transition envelope to delivered status to emulate Dashboard condition (sent || delivered)
    db.run("UPDATE envelopes SET status = 'delivered' WHERE id = ?", [envId]);

    // Void the delivered envelope
    const voidRes = await api.request(`/envelopes/${envId}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Business deal cancelled' }),
    });
    expect(voidRes.status).toBe(200);
    const voidBody = await voidRes.json() as any;
    expect(voidBody.success).toBe(true);
    expect(voidBody.status).toBe('voided');

    const envInDb = db.query('SELECT status, void_reason FROM envelopes WHERE id = ?', [envId]).get() as any;
    expect(envInDb.status).toBe('voided');
    expect(envInDb.void_reason).toBe('Business deal cancelled');

    // Attempting to void already voided envelope returns 400
    const reVoidRes = await api.request(`/envelopes/${envId}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Duplicate void' }),
    });
    expect(reVoidRes.status).toBe(400);

    // Attempting to void a nonexistent envelope returns 404
    const notFoundRes = await api.request('/envelopes/env_nonexistent_9999/void', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Invalid' }),
    });
    expect(notFoundRes.status).toBe(404);

    // Attempting to void an already completed envelope returns 400
    const completedEnvRes = await api.request('/envelopes/env_completed_01/void', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Cannot void executed contract' }),
    });
    expect(completedEnvRes.status).toBe(400);
  });

  // Bug 4: Sequential envelope when routingOrder is omitted
  it('Bug 4: handles sequential envelopes when routingOrder is omitted on recipients', async () => {
    const db = getLocalSqliteDatabase();
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Sequential Omitted Routing Order Envelope',
        emailSubject: 'Auto-sequence Flow',
        documentName: 'auto_seq.pdf',
        pdfBase64: SAMPLE_PDF,
        signingOrder: 1,
        recipients: [
          { name: 'Omitted Order 1', email: 'omitted1@test.com', role: 'signer' },
          { name: 'Omitted Order 2', email: 'omitted2@test.com', role: 'signer' },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const envId = created.envelopeId;

    // Check recipients returned in JSON
    expect(created.recipients[0].routingOrder).toBe(1);
    expect(created.recipients[1].routingOrder).toBe(2);

    // Check DB status: Tier 1 delivered, Tier 2 waiting
    const r1 = db.query('SELECT status, routing_order FROM recipients WHERE envelope_id = ? AND email = ?', [envId, 'omitted1@test.com']).get() as any;
    const r2 = db.query('SELECT status, routing_order FROM recipients WHERE envelope_id = ? AND email = ?', [envId, 'omitted2@test.com']).get() as any;
    expect(r1.status).toBe('delivered');
    expect(r1.routing_order).toBe(1);
    expect(r2.status).toBe('waiting');
    expect(r2.routing_order).toBe(2);

    // Submit Tier 1 signature
    const token1 = created.recipients[0].signingToken;
    const submitRes = await api.request(`/sign/${token1}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fieldValues: {} }),
    });
    expect(submitRes.status).toBe(200);

    // Verify Tier 2 transitioned to 'delivered'
    const r2After = db.query('SELECT status FROM recipients WHERE envelope_id = ? AND email = ?', [envId, 'omitted2@test.com']).get() as any;
    expect(r2After.status).toBe('delivered');
  });

  // Bug 6: KBA verification flow
  it('Bug 6: verifies answers in POST /sign/:token/kba/verify and records passed/failed audit logs', async () => {
    const db = getLocalSqliteDatabase();
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'KBA Verify Envelope',
        emailSubject: 'KBA Verification',
        documentName: 'kba_verify.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [
          { name: 'KBA Signer', email: 'kba_signer@test.com', role: 'signer', authType: 'kba' },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const token = created.recipients[0].signingToken;

    // Failing attempt: all incorrect answers
    const failRes = await api.request(`/sign/${token}/kba/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ssnOrCnpLast4: '1234',
        answers: { kba_q1: 4, kba_q2: 4, kba_q3: 4 },
      }),
    });
    expect(failRes.status).toBe(401);
    const failBody = await failRes.json() as any;
    expect(failBody.success).toBe(false);
    expect(failBody.kbaStatus).toBe('failed');

    // Passing attempt: correct answers (kba_q1: 0, kba_q2: 0, kba_q3: 2)
    const passRes = await api.request(`/sign/${token}/kba/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ssnOrCnpLast4: '8912',
        answers: { kba_q1: 0, kba_q2: 0, kba_q3: 2 },
      }),
    });
    expect(passRes.status).toBe(200);
    const passBody = await passRes.json() as any;
    expect(passBody.success).toBe(true);
    expect(passBody.kbaStatus).toBe('passed');

    const recInDb = db.query('SELECT kba_status FROM recipients WHERE signing_token = ?', [token]).get() as any;
    expect(recInDb.kba_status).toBe('passed');
  });

  // Bug 8: Actor resolution with email in x-user-id
  it('Bug 8: resolves actor when x-user-id is passed as an email address', async () => {
    const db = getLocalSqliteDatabase();
    // 1. Seeded user email in x-user-id
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'ana.ionescu@clientcorp.com',
      },
      body: JSON.stringify({
        title: 'Email Header Envelope',
        emailSubject: 'Email Header Test',
        documentName: 'email_hdr.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [{ name: 'Signer', email: 's@test.com', role: 'signer' }],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as any;
    const audit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'envelope_sent'", [created.envelopeId]).get() as any;
    expect(audit.actor_name).toBe('Ana Ionescu');
    expect(audit.actor_email).toBe('ana.ionescu@clientcorp.com');

    // 2. Unregistered external email in x-user-id
    const extRes = await api.request('/envelopes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'custom.auditor@externalfirm.com',
      },
      body: JSON.stringify({
        title: 'External Auditor Envelope',
        emailSubject: 'External Audit',
        documentName: 'audit_doc.pdf',
        pdfBase64: SAMPLE_PDF,
        recipients: [{ name: 'Signer', email: 's2@test.com', role: 'signer' }],
        fields: [],
        sendImmediately: true,
      }),
    });
    expect(extRes.status).toBe(200);
    const extCreated = await extRes.json() as any;
    const extAudit = db.query("SELECT * FROM audit_logs WHERE envelope_id = ? AND action = 'envelope_sent'", [extCreated.envelopeId]).get() as any;
    expect(extAudit.actor_name).toBe('custom.auditor');
    expect(extAudit.actor_email).toBe('custom.auditor@externalfirm.com');
  });

  // Bug 1: Multi-page field deletion logic verification
  it('Bug 1: preserves original placedFields index when filtering across multiple pages', () => {
    const placedFields = [
      { pageNumber: 1, label: 'Page 1 Field 0' },
      { pageNumber: 2, label: 'Page 2 Field 1' },
      { pageNumber: 2, label: 'Page 2 Field 2' },
      { pageNumber: 3, label: 'Page 3 Field 3' },
    ];

    const activePageNumber = 2;

    const page2Rendered = placedFields
      .map((field, originalIdx) => ({ field, originalIdx }))
      .filter(({ field }) => field.pageNumber === activePageNumber);

    expect(page2Rendered.length).toBe(2);
    expect(page2Rendered[0].originalIdx).toBe(1);
    expect(page2Rendered[1].originalIdx).toBe(2);

    // Simulate removing first tag rendered on Page 2:
    const toRemoveOriginalIdx = page2Rendered[0].originalIdx;
    const afterRemoval = placedFields.filter((_, idx) => idx !== toRemoveOriginalIdx);

    expect(afterRemoval.length).toBe(3);
    // Page 1 Field 0 MUST still exist
    expect(afterRemoval[0].label).toBe('Page 1 Field 0');
    // Page 2 Field 2 MUST still exist
    expect(afterRemoval[1].label).toBe('Page 2 Field 2');
    // Page 3 Field 3 MUST still exist
    expect(afterRemoval[2].label).toBe('Page 3 Field 3');
  });
});
