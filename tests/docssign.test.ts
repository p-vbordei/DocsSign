import { describe, it, expect, beforeAll } from 'bun:test';
import { api } from '../src/api/routes';
import { initDatabase } from '../src/db/init';
import { getLocalSqliteDatabase } from '../src/db/index';
import { PdfService } from '../src/services/pdf';

describe('DocsSign Enterprise E-Signature Suite on Cloudflare Edge', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  // 1. Health & System
  it('GET /health returns Cloudflare edge runtime status', async () => {
    const res = await api.request('/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('docssign-edge-api');
    expect(body.runtime).toBe('cloudflare-workers-d1');
  });

  // 2. Users & Switching
  it('GET /me returns current user context and switches with x-user-id header', async () => {
    const resDefault = await api.request('/me');
    expect(resDefault.status).toBe(200);
    const bodyDefault = (await resDefault.json()) as any;
    expect(bodyDefault.name).toBe('Vlad Bordei');
    expect(bodyDefault.role).toBe('admin');

    const resElena = await api.request('/me', {
      headers: { 'x-user-id': 'usr_elena' },
    });
    expect(resElena.status).toBe(200);
    const bodyElena = (await resElena.json()) as any;
    expect(bodyElena.name).toBe('Elena Popescu');
  });

  // 3. Envelopes List & Dashboard Metrics
  it('GET /envelopes returns dashboard metrics and enriched envelopes', async () => {
    const res = await api.request('/envelopes');
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.metrics).toBeDefined();
    expect(typeof body.metrics.total).toBe('number');
    expect(Array.isArray(body.envelopes)).toBe(true);
    expect(body.envelopes.length).toBeGreaterThan(0);

    // Verify envelope has recipients and status
    const firstEnv = body.envelopes[0];
    expect(firstEnv.id).toBeDefined();
    expect(firstEnv.title).toBeDefined();
    expect(Array.isArray(firstEnv.recipients)).toBe(true);
  });

  // 4. Templates Library & 1-Click Launch
  it('GET /templates returns pre-built enterprise templates', async () => {
    const res = await api.request('/templates');
    expect(res.status).toBe(200);
    const templates = (await res.json()) as any[];
    expect(templates.length).toBeGreaterThanOrEqual(3);

    const nda = templates.find((t) => t.id === 'tpl_nda');
    expect(nda).toBeDefined();
    expect(nda.title).toContain('Mutual NDA');
    expect(Array.isArray(nda.defaultRoles)).toBe(true);
    expect(Array.isArray(nda.defaultFields)).toBe(true);
  });

  it('POST /templates/:id/use instantiates an envelope with pre-placed fields in 1 click', async () => {
    const res = await api.request('/templates/tpl_nda/use', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Acquisition NDA - TechCorp Inc',
        recipientEmails: {
          'Disclosing Party': 'vlad.bordei@docssign.io',
          'Receiving Party': 'ceo@techcorp.com',
        },
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.envelopeId).toMatch(/^env_/);
    expect(body.recipients.length).toBe(2);
    expect(body.recipients[0].signingUrl).toContain('/sign/');
  });

  // 5. Envelope Creation from Scratch
  it('POST /envelopes creates a full custom envelope with placed tags and generates signing tokens', async () => {
    const newEnvPayload = {
      title: 'Senior Edge Architect Consulting SOW',
      emailSubject: 'Please sign: Senior Edge Architect SOW',
      emailBlurb: 'Please review and execute the Consulting SOW.',
      documentName: 'Consulting_SOW.pdf',
      pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==', // minimal valid PDF header
      recipients: [
        { name: 'Elena Popescu', email: 'elena.popescu@enterprise.ro', role: 'signer', routingOrder: 1 },
        { name: 'Vlad Bordei', email: 'vlad.bordei@docssign.io', role: 'signer', routingOrder: 2 },
      ],
      fields: [
        { recipientIndex: 0, type: 'signature', pageNumber: 1, x: 15, y: 75, width: 140, height: 48, required: 1, label: 'Sign Here' },
        { recipientIndex: 0, type: 'date', pageNumber: 1, x: 15, y: 82, width: 120, height: 26, required: 1, label: 'Date' },
        { recipientIndex: 1, type: 'signature', pageNumber: 1, x: 60, y: 75, width: 140, height: 48, required: 1, label: 'Sign Here' },
      ],
      sendImmediately: true,
    };

    const res = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newEnvPayload),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.envelopeId).toBeDefined();
    expect(body.recipients.length).toBe(2);
    expect(body.recipients[0].signingToken).toBeDefined();

    // Verify detail retrieval
    const detailRes = await api.request(`/envelopes/${body.envelopeId}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as any;
    expect(detail.envelope.status).toBe('sent');
    expect(detail.fields.length).toBe(3);
    expect(detail.auditLogs.length).toBeGreaterThan(0);
  });

  // 6. Signing Ceremony: Recipient Loads, Signs, and Seals Document
  it('GET /sign/:token and POST /sign/:token/submit execute the full signing ceremony', async () => {
    const realPdf = await PdfService.createSampleDocument(
      'Single-Signer NDA Test',
      ['1. Confidentiality obligations apply for 3 years.', '2. Standard commercial practice.'],
      [{ role: 'Signer', name: 'Elena Popescu' }]
    );

    // 1. Create dedicated envelope for testing signing ceremony
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Single-Signer NDA Test',
        emailSubject: 'Sign Test',
        documentName: 'NDA_Test.pdf',
        pdfBase64: realPdf,
        recipients: [
          { name: 'Elena Popescu', email: 'elena.popescu@enterprise.ro', role: 'signer', routingOrder: 1 },
        ],
        fields: [
          { recipientIndex: 0, type: 'signature', pageNumber: 1, x: 20, y: 70, width: 140, height: 48, required: 1 },
          { recipientIndex: 0, type: 'date', pageNumber: 1, x: 20, y: 80, width: 120, height: 26, required: 1 },
        ],
        sendImmediately: true,
      }),
    });

    const created = (await createRes.json()) as any;
    const token = created.recipients[0].signingToken;
    const envelopeId = created.envelopeId;

    // 2. Recipient opens ceremony
    const ceremonyRes = await api.request(`/sign/${token}`);
    expect(ceremonyRes.status).toBe(200);
    const ceremony = (await ceremonyRes.json()) as any;
    expect(ceremony.recipient.name).toBe('Elena Popescu');
    expect(ceremony.fields.length).toBe(2);

    const sigFieldId = ceremony.fields.find((f: any) => f.type === 'signature').id;
    const dateFieldId = ceremony.fields.find((f: any) => f.type === 'date').id;

    // 3. Recipient submits adopted signature and date
    const submitRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldValues: {
          [sigFieldId]: 'Elena Popescu (Adopted Digital Signature)',
          [dateFieldId]: '2026-10-01',
        },
        signatureData: 'Elena Popescu',
      }),
    });

    expect(submitRes.status).toBe(200);
    const submitBody = (await submitRes.json()) as any;
    expect(submitBody.success).toBe(true);
    expect(submitBody.recipientStatus).toBe('signed');
    expect(submitBody.envelopeCompleted).toBe(true); // Since it was the sole signer

    // 4. Verify envelope is now completed and sealed in DB
    const finalDetailRes = await api.request(`/envelopes/${envelopeId}`);
    const finalDetail = (await finalDetailRes.json()) as any;
    expect(finalDetail.envelope.status).toBe('completed');
    expect(finalDetail.envelope.completedAt).toBeDefined();
    expect(finalDetail.envelope.envelopeHash).toBeDefined();

    // Verify audit log has the completion seal
    const completedLog = finalDetail.auditLogs.find((l: any) => l.action === 'envelope_completed');
    expect(completedLog).toBeDefined();
  });

  // 7. PDF Download & Verification
  it('GET /envelopes/:id/download serves binary PDF stream', async () => {
    // Download completed envelope
    const res = await api.request('/envelopes/env_completed_01/download');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('attachment');

    const buffer = await res.arrayBuffer();
    const pdfHeader = new TextDecoder().decode(buffer.slice(0, 5));
    expect(pdfHeader).toBe('%PDF-');
  });

  // 8. Void Envelope
  it('POST /envelopes/:id/void voids an active envelope with audit trail', async () => {
    const res = await api.request('/envelopes/env_active_01/void', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Contract terms renegotiated by legal team' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.status).toBe('voided');

    const checkRes = await api.request('/envelopes/env_active_01');
    const checkBody = (await checkRes.json()) as any;
    expect(checkBody.envelope.status).toBe('voided');
    expect(checkBody.envelope.voidReason).toBe('Contract terms renegotiated by legal team');
  });

  // 9. Sequential Signing Routing Order
  it('enforces sequential signing order: blocks signer 2 until signer 1 signs', async () => {
    // Create sequential envelope with signingOrder = 1
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Sequential Multi-Party SOW',
        emailSubject: 'Please sign in order',
        documentName: 'Sequential_SOW.pdf',
        pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
        signingOrder: 1, // Sequential
        recipients: [
          { name: 'Signer One', email: 'one@enterprise.ro', role: 'signer', routingOrder: 1 },
          { name: 'Signer Two', email: 'two@enterprise.ro', role: 'signer', routingOrder: 2 },
        ],
        fields: [
          { recipientIndex: 0, type: 'signature', pageNumber: 1, x: 20, y: 70, width: 140, height: 48 },
          { recipientIndex: 1, type: 'signature', pageNumber: 1, x: 60, y: 70, width: 140, height: 48 },
        ],
        sendImmediately: true,
      }),
    });

    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as any;
    const token1 = created.recipients[0].signingToken;
    const token2 = created.recipients[1].signingToken;

    // Check Signer 2 access BEFORE Signer 1 signs: MUST be blocked
    const checkSigner2Blocked = await api.request(`/sign/${token2}`);
    expect(checkSigner2Blocked.status).toBe(200);
    const blockedBody = (await checkSigner2Blocked.json()) as any;
    expect(blockedBody.blockedByOrder).toBe(true);
    expect(blockedBody.waitingFor).toBe('Signer One');

    // Signer 1 loads ceremony: MUST NOT be blocked
    const checkSigner1 = await api.request(`/sign/${token1}`);
    expect(checkSigner1.status).toBe(200);
    const s1Body = (await checkSigner1.json()) as any;
    expect(s1Body.blockedByOrder).toBeFalsy();

    // Signer 1 signs
    const field1Id = s1Body.fields.find((f: any) => f.recipientId === s1Body.recipient.id).id;
    const submit1 = await api.request(`/sign/${token1}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldValues: { [field1Id]: 'Signer One (Approved)' },
      }),
    });
    expect(submit1.status).toBe(200);

    // Now Signer 2 loads ceremony: MUST BE UNBLOCKED!
    const checkSigner2Unblocked = await api.request(`/sign/${token2}`);
    expect(checkSigner2Unblocked.status).toBe(200);
    const unblockedBody = (await checkSigner2Unblocked.json()) as any;
    expect(unblockedBody.blockedByOrder).toBeFalsy();
    expect(unblockedBody.recipient.name).toBe('Signer Two');
  });

  // 10. Access Code / PIN Authentication
  it('protects envelopes with access code and validates PIN before access', async () => {
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Secret Board Resolution',
        emailSubject: 'Confidential Access',
        documentName: 'Board_Resolution.pdf',
        pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
        recipients: [
          { name: 'Ana Ionescu', email: 'ana.ionescu@law.ro', role: 'signer', routingOrder: 1, accessCode: '9876' },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });

    const created = (await createRes.json()) as any;
    const token = created.recipients[0].signingToken;

    // 1. Access without PIN: should return requiresAccessCode: true
    const noPinRes = await api.request(`/sign/${token}`);
    expect(noPinRes.status).toBe(200);
    const noPinBody = (await noPinRes.json()) as any;
    expect(noPinBody.requiresAccessCode).toBe(true);

    // 2. Validate PIN endpoint with wrong PIN: should return 401
    const wrongPinRes = await api.request(`/sign/${token}/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '0000' }),
    });
    expect(wrongPinRes.status).toBe(401);

    // 3. Validate PIN endpoint with correct PIN: should return 200
    const correctPinRes = await api.request(`/sign/${token}/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '9876' }),
    });
    expect(correctPinRes.status).toBe(200);
    const correctBody = (await correctPinRes.json()) as any;
    expect(correctBody.success).toBe(true);

    // 4. Access with PIN in query parameter: ceremony loads successfully
    const authCeremonyRes = await api.request(`/sign/${token}?code=9876`);
    expect(authCeremonyRes.status).toBe(200);
    const authCeremony = (await authCeremonyRes.json()) as any;
    expect(authCeremony.recipient.name).toBe('Ana Ionescu');
  });

  // 11. Decline to Sign Workflow
  it('POST /sign/:token/decline records decline reason and terminates envelope', async () => {
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Vendor Master Agreement',
        emailSubject: 'Please sign Vendor Agreement',
        documentName: 'Vendor_Agreement.pdf',
        pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
        recipients: [
          { name: 'Elena Popescu', email: 'elena.popescu@enterprise.ro', role: 'signer', routingOrder: 1 },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });

    const created = (await createRes.json()) as any;
    const token = created.recipients[0].signingToken;
    const envId = created.envelopeId;

    // Recipient declines
    const declineRes = await api.request(`/sign/${token}/decline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Indemnity clause section 4 is too broad.' }),
    });

    expect(declineRes.status).toBe(200);
    const declineBody = (await declineRes.json()) as any;
    expect(declineBody.success).toBe(true);
    expect(declineBody.status).toBe('declined');

    // Verify envelope status is updated to 'declined'
    const envRes = await api.request(`/envelopes/${envId}`);
    const envBody = (await envRes.json()) as any;
    expect(envBody.envelope.status).toBe('declined');
    expect(envBody.envelope.declinedReason).toBe('Indemnity clause section 4 is too broad.');

    // Next attempt to load /sign/:token should return 403 declined notice
    const reaccessRes = await api.request(`/sign/${token}`);
    expect(reaccessRes.status).toBe(403);
    const reaccessBody = (await reaccessRes.json()) as any;
    expect(reaccessBody.status).toBe('declined');
  });

  // 12. Send Notification Reminders
  it('POST /envelopes/:id/remind dispatches reminders to pending signers', async () => {
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Reminder Dispatch Agreement',
        emailSubject: 'Please sign promptly',
        documentName: 'Reminder_Agreement.pdf',
        pdfBase64: 'JVBERi0xLjUKJcfsj6IKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFIKPj4KZW5kb2JqCg==',
        recipients: [
          { name: 'Pending Signer', email: 'pending@enterprise.ro', role: 'signer', routingOrder: 1 },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });

    const created = (await createRes.json()) as any;
    const res = await api.request(`/envelopes/${created.envelopeId}/remind`, {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.remindedCount).toBe(1);
  });

  // 13. Download Official Certificate of Completion
  it('GET /envelopes/:id/certificate generates standalone official audit PDF', async () => {
    const res = await api.request('/envelopes/env_completed_01/certificate');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('Certificate_of_Completion');

    const buffer = await res.arrayBuffer();
    const pdfHeader = new TextDecoder().decode(buffer.slice(0, 5));
    expect(pdfHeader).toBe('%PDF-');
    expect(buffer.byteLength).toBeGreaterThan(1000);
  });

  // 14. User Signatures & Initials Management
  it('GET and POST /signatures manages user signature credentials', async () => {
    // 1. Save new signature
    const saveRes = await api.request('/signatures', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'usr_vlad',
      },
      body: JSON.stringify({
        type: 'typed',
        signatureData: 'Vlad Bordei (Executive)',
        initialsData: 'VB',
        fontFamily: 'Caveat',
      }),
    });

    expect(saveRes.status).toBe(200);
    const saveBody = (await saveRes.json()) as any;
    expect(saveBody.success).toBe(true);
    expect(saveBody.signatureId).toBeDefined();

    // 2. Retrieve signatures
    const listRes = await api.request('/signatures', {
      headers: { 'x-user-id': 'usr_vlad' },
    });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as any[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((s) => s.initialsData === 'VB')).toBe(true);
  });

  // 15. DocuSign ID Verification (IDV) Flow
  it('enforces DocuSign ID Verification (IDV) government ID and facial biometric liveness checks', async () => {
    const validPdf = await PdfService.createSampleDocument(
      'High-Value Enterprise License Agreement',
      ['1. Government ID verification and facial biometric matching required.'],
      [{ role: 'Signer', name: 'IDV Signer' }]
    );

    // 1. Create envelope requiring IDV
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'High-Value Enterprise License Agreement',
        emailSubject: 'Please verify ID and sign: Enterprise License',
        documentName: 'Enterprise_License.pdf',
        pdfBase64: validPdf,
        recipients: [
          {
            name: 'IDV Signer',
            email: 'idv.signer@enterprise.ro',
            role: 'signer',
            routingOrder: 1,
            authType: 'idv',
          },
        ],
        fields: [
          {
            recipientIndex: 0,
            type: 'signature',
            pageNumber: 1,
            x: 20,
            y: 80,
            width: 140,
            height: 48,
          },
        ],
        sendImmediately: true,
      }),
    });

    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as any;
    const token = created.recipients[0].signingToken;

    // 2. Fetch ceremony: verify requiresIdv is true
    const ceremonyRes = await api.request(`/sign/${token}`);
    expect(ceremonyRes.status).toBe(200);
    const ceremony = (await ceremonyRes.json()) as any;
    expect(ceremony.requiresIdv).toBe(true);
    expect(ceremony.recipient.idvStatus).toBe('pending');

    // 3. Attempt signing before IDV verification: must be rejected with 403
    const earlySignRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mock',
        fieldValues: {},
      }),
    });
    expect(earlySignRes.status).toBe(403);
    const earlySignBody = (await earlySignRes.json()) as any;
    expect(earlySignBody.error).toContain('Identity Verification (IDV) required');

    // 4. Perform IDV verification with National ID and biometric liveness
    const idvRes = await api.request(`/sign/${token}/idv/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        docType: 'national_id',
        country: 'RO',
        docNumber: 'RO84920194',
        livenessPassed: true,
      }),
    });
    expect(idvRes.status).toBe(200);
    const idvBody = (await idvRes.json()) as any;
    expect(idvBody.success).toBe(true);
    expect(idvBody.idvStatus).toBe('verified');
    expect(idvBody.faceMatchScore).toBeGreaterThanOrEqual(95);

    // 5. Check ceremony: requiresIdv is now false
    const reCheck = await api.request(`/sign/${token}`);
    const reCheckBody = (await reCheck.json()) as any;
    expect(reCheckBody.requiresIdv).toBe(false);
    expect(reCheckBody.recipient.idvStatus).toBe('verified');

    // 6. Complete signing successfully
    const signRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mock',
        fieldValues: {},
      }),
    });
    expect(signRes.status).toBe(200);
    const signBody = (await signRes.json()) as any;
    expect(signBody.success).toBe(true);
    expect(signBody.isCompleted).toBe(true);
  });

  // 16. Knowledge-Based Authentication (KBA) Flow
  it('enforces Knowledge-Based Authentication (KBA) with dynamic credit and public record questions', async () => {
    const validPdf = await PdfService.createSampleDocument(
      'Mortgage Loan Disclosure & Note',
      ['1. Knowledge-Based Authentication (KBA) security protocol.'],
      [{ role: 'Signer', name: 'KBA Signer' }]
    );

    // 1. Create envelope requiring KBA
    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Mortgage Loan Disclosure & Note',
        emailSubject: 'Please verify KBA and sign Mortgage Note',
        documentName: 'Mortgage_Note.pdf',
        pdfBase64: validPdf,
        recipients: [
          {
            name: 'KBA Signer',
            email: 'kba.signer@enterprise.ro',
            role: 'signer',
            routingOrder: 1,
            authType: 'kba',
          },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });

    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as any;
    const token = created.recipients[0].signingToken;

    // 2. Fetch ceremony: verify requiresKba is true
    const ceremonyRes = await api.request(`/sign/${token}`);
    expect(ceremonyRes.status).toBe(200);
    const ceremony = (await ceremonyRes.json()) as any;
    expect(ceremony.requiresKba).toBe(true);
    expect(ceremony.recipient.kbaStatus).toBe('pending');

    // 3. Attempt signing before KBA: rejected with 403
    const earlySignRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mock',
        fieldValues: {},
      }),
    });
    expect(earlySignRes.status).toBe(403);
    const earlySignBody = (await earlySignRes.json()) as any;
    expect(earlySignBody.error).toContain('Knowledge-Based Authentication (KBA) required');

    // 4. Fetch KBA questions
    const qRes = await api.request(`/sign/${token}/kba/questions`);
    expect(qRes.status).toBe(200);
    const qBody = (await qRes.json()) as any;
    expect(Array.isArray(qBody.questions)).toBe(true);
    expect(qBody.questions.length).toBe(3);
    expect(qBody.timeLimitSeconds).toBe(120);

    // 5. Submit KBA answers with correct indices (kba_q1: 0, kba_q2: 0, kba_q3: 2)
    const kbaRes = await api.request(`/sign/${token}/kba/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ssnOrCnpLast4: '4920',
        answers: {
          kba_q1: 0,
          kba_q2: 0,
          kba_q3: 2,
        },
      }),
    });
    expect(kbaRes.status).toBe(200);
    const kbaBody = (await kbaRes.json()) as any;
    expect(kbaBody.success).toBe(true);
    expect(kbaBody.kbaStatus).toBe('passed');

    // 6. Ceremony now unblocked
    const reCheck = await api.request(`/sign/${token}`);
    const reCheckBody = (await reCheck.json()) as any;
    expect(reCheckBody.requiresKba).toBe(false);
    expect(reCheckBody.recipient.kbaStatus).toBe('passed');

    // 7. Complete signing successfully
    const signRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mock',
        fieldValues: {},
      }),
    });
    expect(signRes.status).toBe(200);
    const signBody = (await signRes.json()) as any;
    expect(signBody.success).toBe(true);
    expect(signBody.isCompleted).toBe(true);
  });

  // 17. Qualified Electronic Signatures (QES / eIDAS CSC API) Flow
  it('enforces eIDAS Qualified Electronic Signatures (QES) via Cloud Signature Consortium (CSC API) with 2FA OTP', async () => {
    // 1. Check CSC providers
    const providersRes = await api.request('/csc/providers');
    expect(providersRes.status).toBe(200);
    const providers = (await providersRes.json()) as any[];
    expect(providers.length).toBeGreaterThanOrEqual(4);
    expect(providers.some((p) => p.id === 'certSIGN')).toBe(true);
    expect(providers.some((p) => p.id === 'InfoCert')).toBe(true);

    // 2. Create QES envelope
    const validPdf = await PdfService.createSampleDocument(
      'Notarial Deed of Transfer & Commercial Contract',
      ['1. Qualified Electronic Signature (QES) legally binding under eIDAS Article 25(2).'],
      [{ role: 'Signer', name: 'QES Qualified Signer' }]
    );

    const createRes = await api.request('/envelopes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Notarial Deed of Transfer & Commercial Contract',
        emailSubject: 'Please sign with Qualified Electronic Signature (QES)',
        documentName: 'Commercial_Deed.pdf',
        pdfBase64: validPdf,
        signatureLevel: 'QES',
        recipients: [
          {
            name: 'QES Qualified Signer',
            email: 'qes.signer@enterprise.ro',
            role: 'signer',
            routingOrder: 1,
            signatureLevel: 'QES',
            qtspProvider: 'certSIGN',
          },
        ],
        fields: [],
        sendImmediately: true,
      }),
    });

    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as any;
    const token = created.recipients[0].signingToken;

    // 3. Attempt signing before CSC OTP authorization: must be rejected with 403
    const earlySignRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mock',
        fieldValues: {},
      }),
    });
    expect(earlySignRes.status).toBe(403);
    const earlySignBody = (await earlySignRes.json()) as any;
    expect(earlySignBody.error).toContain('Qualified Electronic Signature (QES) authorization required');

    // 4. Request CSC OTP
    const otpReqRes = await api.request(`/sign/${token}/csc/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qtspProvider: 'certSIGN' }),
    });
    expect(otpReqRes.status).toBe(200);
    const otpReqBody = (await otpReqRes.json()) as any;
    expect(otpReqBody.success).toBe(true);
    expect(otpReqBody.challengeId).toBeDefined();

    // 5. Authorize with OTP
    const authRes = await api.request(`/sign/${token}/csc/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId: otpReqBody.challengeId,
        otp: '849201',
        qtspProvider: 'certSIGN',
      }),
    });
    expect(authRes.status).toBe(200);
    const authBody = (await authRes.json()) as any;
    expect(authBody.success).toBe(true);
    expect(authBody.signatureLevel).toBe('QES');
    expect(authBody.certificate.eidasRegulation).toMatch(/910\/2014/);
    expect(authBody.certificate.legalStatus).toMatch(/equivalent to handwritten signature/i);

    // 6. Complete QES submission
    const signRes = await api.request(`/sign/${token}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mock',
        fieldValues: {},
      }),
    });
    expect(signRes.status).toBe(200);
    const signBody = (await signRes.json()) as any;
    expect(signBody.success).toBe(true);
    expect(signBody.isCompleted).toBe(true);

    // 7. Verify Certificate of Completion contains QES & eIDAS Art. 25(2) audit
    const certRes = await api.request(`/envelopes/${created.envelopeId}/certificate`);
    expect(certRes.status).toBe(200);
    expect(certRes.headers.get('content-type')).toBe('application/pdf');
    const certBuffer = await certRes.arrayBuffer();
    expect(certBuffer.byteLength).toBeGreaterThan(1000);
  });

  // 19. Branding & White-Labeling (Company Logo, Palette, Legal Links)
  it('GET /brand, PUT /brand, and POST /brand/reset manage account white-labeling', async () => {
    // 1. Initial brand
    const getRes = await api.request('/brand');
    expect(getRes.status).toBe(200);
    const brand = (await getRes.json()) as any;
    expect(brand.companyName).toBeDefined();
    expect(brand.primaryColor).toBeDefined();

    // 2. Update brand
    const updatePayload = {
      companyName: 'Acme Global Enterprises',
      logoUrl: 'https://example.com/logo.svg',
      primaryColor: '#6366F1',
      accentColor: '#10B981',
      headerBgColor: '#0F172A',
      emailHeaderBg: '#1E293B',
      footerText: 'Custom Enterprise Legal Disclaimer © 2026',
      termsUrl: 'https://example.com/terms',
      privacyUrl: 'https://example.com/privacy',
    };
    const putRes = await api.request('/brand', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatePayload),
    });
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as any;
    expect(putBody.success).toBe(true);
    expect(putBody.brand.companyName).toBe('Acme Global Enterprises');
    expect(putBody.brand.primaryColor).toBe('#6366F1');

    // 3. Reset brand
    const resetRes = await api.request('/brand/reset', { method: 'POST' });
    expect(resetRes.status).toBe(200);
    const getResetRes = await api.request('/brand');
    const resetBrand = (await getResetRes.json()) as any;
    expect(resetBrand.companyName).toBe('DocsSign Enterprise');
    expect(resetBrand.primaryColor).toBe('#005CB9');
  });

  // 20. PowerForms (Public Self-Service Links)
  it('PowerForms: creates public form, serves landing page, and executes on-demand envelope signing', async () => {
    // 1. Create a PowerForm from template
    const createRes = await api.request('/powerforms', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'usr_vlad',
      },
      body: JSON.stringify({
        title: 'Visitor NDA & Safety Policy',
        description: 'Sign before entering enterprise headquarters',
        templateId: 'tpl_nda',
        maxResponses: 2,
        instructions: 'Please sign below before office tour.',
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as any;
    expect(created.success).toBe(true);
    expect(created.powerformId).toMatch(/^pwf_/);
    const powerformId = created.powerformId;

    // 2. Fetch public powerform metadata without credentials
    const pubRes = await api.request(`/powerforms/public/${powerformId}`);
    expect(pubRes.status).toBe(200);
    const pubData = (await pubRes.json()) as any;
    expect(pubData.powerform.title).toBe('Visitor NDA & Safety Policy');
    expect(pubData.template).toBeDefined();
    expect(pubData.brand).toBeDefined();

    // 3. Submit 1st visitor signature request
    const submitRes1 = await api.request(`/powerforms/public/${powerformId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signerName: 'Alex Visitor',
        signerEmail: 'alex.visitor@guest.com',
      }),
    });
    expect(submitRes1.status).toBe(200);
    const submitData1 = (await submitRes1.json()) as any;
    expect(submitData1.success).toBe(true);
    expect(submitData1.signingToken).toMatch(/^sign_/);
    expect(submitData1.envelopeId).toMatch(/^env_/);

    // 4. Verify signing ceremony loads for the visitor
    const signRes = await api.request(`/sign/${submitData1.signingToken}`);
    expect(signRes.status).toBe(200);
    const signData = (await signRes.json()) as any;
    expect(signData.recipient.email).toBe('alex.visitor@guest.com');
    expect(signData.brand).toBeDefined();

    // 5. Visitor signs and completes the document
    const signSubmit = await api.request(`/sign/${submitData1.signingToken}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signatureData: 'data:image/png;base64,mockVisitorSig',
        fieldValues: {},
      }),
    });
    expect(signSubmit.status).toBe(200);

    // 6. Submit 2nd visitor signature request (reaches maxResponses = 2)
    const submitRes2 = await api.request(`/powerforms/public/${powerformId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signerName: 'Dana Second',
        signerEmail: 'dana.second@guest.com',
      }),
    });
    expect(submitRes2.status).toBe(200);

    // 7. 3rd attempt must be rejected with 403 (capacity reached)
    const submitRes3 = await api.request(`/powerforms/public/${powerformId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signerName: 'Rejected Third',
        signerEmail: 'third@guest.com',
      }),
    });
    expect(submitRes3.status).toBe(403);
    const capBody = (await submitRes3.json()) as any;
    expect(capBody.maxReached).toBe(true);
  });

  // 21. Webhooks (DocuSign Connect API & Delivery Logging)
  it('DocuSign Connect Webhooks: registers subscriptions, sends HMAC pings, and dispatches lifecycle events', async () => {
    // 1. Create a webhook subscription
    const createRes = await api.request('/webhooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Enterprise Zapier Integration',
        url: 'https://httpbin.org/post',
        secret: 'whsec_test_secret_key_123',
        events: ['envelope-sent', 'envelope-signed', 'envelope-completed'],
        isActive: 1,
      }),
    });
    expect(createRes.status).toBe(200);
    const createdWh = (await createRes.json()) as any;
    expect(createdWh.success).toBe(true);
    expect(createdWh.webhookId).toMatch(/^whk_/);
    const webhookId = createdWh.webhookId;

    // 2. List webhooks
    const listRes = await api.request('/webhooks');
    expect(listRes.status).toBe(200);
    const allWh = (await listRes.json()) as any[];
    const found = allWh.find((w) => w.id === webhookId);
    expect(found).toBeDefined();
    expect(found.name).toBe('Enterprise Zapier Integration');
    expect(found.events).toContain('envelope-completed');

    // 3. Trigger manual test ping
    const testRes = await api.request(`/webhooks/${webhookId}/test`, { method: 'POST' });
    expect(testRes.status).toBe(200);
    const testBody = (await testRes.json()) as any;
    expect(testBody.delivery).toBeDefined();
    expect(testBody.delivery.event).toBe('test-ping');

    // 4. Retrieve delivery audit logs
    const deliveriesRes = await api.request(`/webhooks/${webhookId}/deliveries`);
    expect(deliveriesRes.status).toBe(200);
    const deliveries = (await deliveriesRes.json()) as any[];
    expect(deliveries.length).toBeGreaterThanOrEqual(1);
    expect(deliveries[0].webhookId).toBe(webhookId);
    expect(deliveries[0].event).toBe('test-ping');
  });
});
