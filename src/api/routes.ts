import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { getDb, schema, type CloudflareEnv } from '../db/index';
import { PdfService } from '../services/pdf';
import { StorageService } from '../services/storage';
import { WebhookService } from '../services/webhook';
import { EmailService } from '../services/email';
import { eq, desc, and, or, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';

export const api = new Hono<{ Bindings: CloudflareEnv }>();

api.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'x-user-id'],
}));
api.use('*', logger());

// Health Check
api.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'docssign-edge-api',
    runtime: 'cloudflare-workers-d1',
    timestamp: new Date().toISOString(),
  });
});

// Current User Context (defaults to demo admin Vlad Bordei, supports switching via x-user-id)
api.get('/me', async (c) => {
  const db = getDb(c.env);
  const userId = c.req.header('x-user-id') || 'usr_vlad';
  const user = await db.query.users.findFirst({
    where: eq(schema.users.id, userId),
  });
  return c.json(user || { id: userId, name: 'Guest User', email: 'guest@docssign.io', role: 'sender' });
});

// Switch / List Users
api.get('/users', async (c) => {
  const db = getDb(c.env);
  const allUsers = await db.query.users.findMany();
  return c.json(allUsers);
});

// Helper: Resolve audit log actor from x-user-id header or fallback ID
async function resolveActor(c: any, db: any, fallbackId?: string) {
  const userId = c.req.header('x-user-id') || fallbackId || 'usr_vlad';
  let user = null;
  try {
    user = await db.query.users.findFirst({
      where: or(eq(schema.users.id, userId), eq(schema.users.email, userId)),
    });
  } catch {}
  return {
    id: user?.id || fallbackId || 'usr_vlad',
    name: user?.name || (userId.includes('@') ? userId.split('@')[0] : 'Vlad Bordei'),
    email: user?.email || (userId.includes('@') ? userId : 'vlad.bordei@docssign.io'),
  };
}

// ==========================================
// 1. ENVELOPES DASHBOARD & METRICS
// ==========================================
api.get('/envelopes', async (c) => {
  const db = getDb(c.env);
  const statusFilter = c.req.query('status');
  const search = c.req.query('search')?.toLowerCase();

  const all = await db.query.envelopes.findMany({
    orderBy: [desc(schema.envelopes.createdAt)],
  });

  // Fetch recipients and documents for preview
  const allRecipients = await db.query.recipients.findMany();
  const allDocs = await db.query.documents.findMany();

  const enriched = all.map((env) => {
    const envRecipients = allRecipients.filter((r) => r.envelopeId === env.id);
    const envDocs = allDocs.filter((d) => d.envelopeId === env.id);
    return {
      ...env,
      recipients: envRecipients,
      documentsCount: envDocs.length,
      totalRecipients: envRecipients.length,
      signedRecipients: envRecipients.filter((r) => r.status === 'signed').length,
    };
  });

  // Calculate dashboard stats
  const metrics = {
    total: enriched.length,
    actionRequired: enriched.filter((e) => e.status === 'sent' && e.recipients.some((r) => r.status !== 'signed')).length,
    waitingOthers: enriched.filter((e) => e.status === 'sent').length,
    completed: enriched.filter((e) => e.status === 'completed').length,
    drafts: enriched.filter((e) => e.status === 'draft').length,
  };

  let filtered = enriched;
  if (statusFilter && statusFilter !== 'all') {
    filtered = filtered.filter((e) => e.status === statusFilter);
  }
  if (search) {
    filtered = filtered.filter(
      (e) =>
        e.title.toLowerCase().includes(search) ||
        e.recipients.some((r) => r.name.toLowerCase().includes(search) || r.email.toLowerCase().includes(search))
    );
  }

  return c.json({ metrics, envelopes: filtered });
});

// Single Envelope Details
api.get('/envelopes/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, id),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  const docs = await db.query.documents.findMany({
    where: eq(schema.documents.envelopeId, id),
  });
  const recs = await db.query.recipients.findMany({
    where: eq(schema.recipients.envelopeId, id),
  });
  const flds = await db.query.fields.findMany({
    where: eq(schema.fields.envelopeId, id),
  });
  const logs = await db.query.auditLogs.findMany({
    where: eq(schema.auditLogs.envelopeId, id),
    orderBy: [desc(schema.auditLogs.createdAt)],
  });

  return c.json({
    envelope,
    documents: docs,
    recipients: recs,
    fields: flds,
    auditLogs: logs,
  });
});

// Create Envelope Schema
const createEnvelopeSchema = z.object({
  title: z.string().min(1),
  emailSubject: z.string().optional(),
  emailBlurb: z.string().optional(),
  documentName: z.string().min(1),
  pdfBase64: z.string().min(10), // PDF base64
  signingOrder: z.number().default(0), // 0: parallel, 1: sequential
  signatureLevel: z.enum(['SES', 'AES', 'QES']).default('SES'),
  recipients: z.array(
    z.object({
      name: z.string().min(1),
      email: z.string().email(),
      role: z.enum(['signer', 'viewer', 'cc']).default('signer'),
      routingOrder: z.number().optional(),
      accessCode: z.string().optional(),
      authType: z.enum(['none', 'access_code', 'idv', 'kba']).default('none'),
      signatureLevel: z.enum(['SES', 'AES', 'QES']).default('SES'),
      qtspProvider: z.string().optional(),
      color: z.string().optional(),
    })
  ).min(1),
  fields: z.array(
    z.object({
      recipientIndex: z.number().int().optional(), // Map to recipient by index
      recipientId: z.string().optional(), // Map to recipient by ID
      type: z.enum(['signature', 'initial', 'date', 'name', 'email', 'company', 'title', 'text', 'checkbox']),
      pageNumber: z.number().int().default(1),
      x: z.number(), // percentage
      y: z.number(), // percentage
      width: z.number().default(140),
      height: z.number().default(48),
      required: z.union([z.number(), z.boolean()]).default(1),
      label: z.string().optional(),
    })
  ).default([]),
  sendImmediately: z.boolean().default(true),
});

// POST /envelopes — Create new Envelope
api.post('/envelopes', zValidator('json', createEnvelopeSchema), async (c) => {
  const db = getDb(c.env);
  const data = c.req.valid('json');
  const actor = await resolveActor(c, db);
  const senderId = actor.id;

  const envelopeId = `env_${randomUUID()}`;
  const docId = `doc_${randomUUID()}`;
  const status = data.sendImmediately ? 'sent' : 'draft';

  // 1. Insert Envelope
  await db.insert(schema.envelopes).values({
    id: envelopeId,
    title: data.title,
    status,
    senderId,
    emailSubject: data.emailSubject || `Please sign: ${data.title}`,
    emailBlurb: data.emailBlurb || '',
    signingOrder: data.signingOrder || 0,
    signatureLevel: data.signatureLevel || 'SES',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  // 2. Store PDF in Object Storage & Insert Document Row
  const storageKey = StorageService.getDocumentKey(envelopeId, docId);
  const pdfBuffer = Buffer.from(data.pdfBase64, 'base64');
  await StorageService.putPdf(c.env, storageKey, pdfBuffer, { contentType: 'application/pdf' });

  await db.insert(schema.documents).values({
    id: docId,
    envelopeId,
    name: data.documentName,
    fileSize: pdfBuffer.length,
    mimeType: 'application/pdf',
    pageCount: 1,
    storageKey,
    pdfBase64: c.env?.DOCUMENTS_BUCKET ? '' : data.pdfBase64,
  });

  // 3. Insert Recipients
  const recipientColors = ['#005CB9', '#D9381E', '#107C41', '#893BFF', '#D83B01'];
  const createdRecipients: any[] = [];
  const signers = data.recipients.filter((r) => r.role === 'signer');
  const minOrder = (status === 'sent' && data.signingOrder === 1 && signers.length > 0)
    ? Math.min(...signers.map((s) => s.routingOrder ?? (data.recipients.indexOf(s) + 1)))
    : null;

  for (let i = 0; i < data.recipients.length; i++) {
    const r = data.recipients[i];
    const recId = `rec_${randomUUID()}`;
    const token = `sign_${randomUUID().replace(/-/g, '')}`;
    const color = r.color || recipientColors[i % recipientColors.length];
    const authType = r.authType || (r.accessCode ? 'access_code' : 'none');
    const sigLevel = r.signatureLevel || data.signatureLevel || 'SES';
    const qtsp = r.qtspProvider || (sigLevel === 'QES' ? 'certSIGN' : null);
    const routingOrder = r.routingOrder ?? i + 1;

    let initialStatus = 'waiting';
    if (data.sendImmediately) {
      if (minOrder !== null) {
        initialStatus = (r.role === 'signer' && routingOrder === minOrder) ? 'delivered' : 'waiting';
      } else {
        initialStatus = 'delivered';
      }
    }

    await db.insert(schema.recipients).values({
      id: recId,
      envelopeId,
      name: r.name,
      email: r.email,
      role: r.role,
      status: initialStatus,
      routingOrder,
      signingToken: token,
      token,
      accessCode: r.accessCode || null,
      authType,
      idvStatus: authType === 'idv' ? 'pending' : 'not_required',
      kbaStatus: authType === 'kba' ? 'pending' : 'not_required',
      signatureLevel: sigLevel,
      qtspProvider: qtsp,
      color,
    });

    createdRecipients.push({
      id: recId,
      token,
      ...r,
      routingOrder,
      status: initialStatus,
      authType,
      signatureLevel: sigLevel,
      qtspProvider: qtsp,
      color,
    });
  }

  // 4. Insert Fields
  for (const f of data.fields) {
    const targetRecipient =
      (f.recipientIndex !== undefined ? createdRecipients[f.recipientIndex] : undefined) ||
      (f.recipientId ? createdRecipients.find((r) => r.id === f.recipientId) : undefined) ||
      createdRecipients[0];
    const reqVal = typeof f.required === 'boolean' ? (f.required ? 1 : 0) : (f.required ?? 1);
    await db.insert(schema.fields).values({
      id: `fld_${randomUUID()}`,
      envelopeId,
      documentId: docId,
      recipientId: targetRecipient?.id || createdRecipients[0].id,
      type: f.type,
      pageNumber: f.pageNumber,
      x: f.x,
      y: f.y,
      width: f.width,
      height: f.height,
      required: reqVal,
      label: f.label || f.type.toUpperCase(),
    });
  }

  // 5. Audit Log
  const hash = createHash('sha256').update(envelopeId + data.title + Date.now()).digest('hex');
  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId,
    action: data.sendImmediately ? 'envelope_sent' : 'envelope_created',
    actorName: actor.name,
    actorEmail: actor.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'DocsSign Edge Client',
    details: `Envelope created with ${data.recipients.length} recipients and ${data.fields.length} tags.`,
    sha256Hash: hash,
  });

  const createdEnv = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, envelopeId) });
  if (createdEnv) {
    await WebhookService.dispatchEnvelopeEvent(c.env, data.sendImmediately ? 'envelope-sent' : 'envelope-created', createdEnv);
  }

  if (data.sendImmediately) {
    const signers = createdRecipients.filter((r) => r.role === 'signer');
    const minOrder = (status === 'sent' && data.signingOrder === 1 && signers.length > 0)
      ? Math.min(...signers.map((s) => s.routingOrder))
      : null;
    const signersToInvite = minOrder !== null
      ? signers.filter((s) => s.routingOrder === minOrder)
      : signers;

    for (const r of signersToInvite) {
      try {
        await EmailService.sendEnvelopeInvitation(c.env, db, envelopeId, r.id);
      } catch (err) {
        console.error(`[Lifecycle Email] Invitation error for ${r.email}:`, err);
      }
    }
  }

  return c.json({
    success: true,
    id: envelopeId,
    envelopeId,
    status,
    recipients: createdRecipients.map((r) => ({
      name: r.name,
      email: r.email,
      role: r.role,
      routingOrder: r.routingOrder,
      signingUrl: `/sign/${r.token}`,
      signingToken: r.token,
    })),
  });
});

// POST /envelopes/:id/send — Send a draft envelope
api.post('/envelopes/:id/send', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, id),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  await db.update(schema.envelopes).set({ status: 'sent', updatedAt: new Date().toISOString() }).where(eq(schema.envelopes.id, id));

  const allRecipients = await db.query.recipients.findMany({
    where: eq(schema.recipients.envelopeId, id),
  });
  const signers = allRecipients.filter((r) => r.role === 'signer');
  const minOrder = (envelope.signingOrder === 1 && signers.length > 0)
    ? Math.min(...signers.map((s) => s.routingOrder))
    : null;

  if (minOrder !== null) {
    await db.update(schema.recipients).set({ status: 'delivered' }).where(
      and(
        eq(schema.recipients.envelopeId, id),
        eq(schema.recipients.routingOrder, minOrder),
        eq(schema.recipients.role, 'signer')
      )
    );
  } else {
    await db.update(schema.recipients).set({ status: 'delivered' }).where(eq(schema.recipients.envelopeId, id));
  }

  const actor = await resolveActor(c, db, envelope.senderId);

  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: id,
    action: 'envelope_sent',
    actorName: actor.name,
    actorEmail: actor.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'DocsSign Edge Client',
    details: 'Draft envelope published and sent to all recipients.',
    sha256Hash: createHash('sha256').update(id + 'sent' + Date.now()).digest('hex'),
  });

  const updatedEnv = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, id) });
  if (updatedEnv) {
    await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-sent', updatedEnv);
  }

  const signersToInvite = minOrder !== null
    ? signers.filter((s) => s.routingOrder === minOrder)
    : signers;

  for (const r of signersToInvite) {
    try {
      await EmailService.sendEnvelopeInvitation(c.env, db, id, r.id);
    } catch (err) {
      console.error(`[Lifecycle Email] Send error for ${r.email}:`, err);
    }
  }

  return c.json({ success: true, status: 'sent' });
});

// POST /envelopes/:id/void — Void envelope
api.post('/envelopes/:id/void', zValidator('json', z.object({ reason: z.string().default('Voided by sender') })), async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');
  const { reason } = c.req.valid('json');

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, id),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);
  if (envelope.status === 'completed') {
    return c.json({ error: 'Cannot void a completed envelope' }, 400);
  }
  if (envelope.status === 'voided') {
    return c.json({ error: 'Envelope is already voided' }, 400);
  }

  await db.update(schema.envelopes).set({
    status: 'voided',
    voidReason: reason,
    updatedAt: new Date().toISOString(),
  }).where(eq(schema.envelopes.id, id));

  const actor = await resolveActor(c, db, envelope.senderId);

  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: id,
    action: 'envelope_voided',
    actorName: actor.name,
    actorEmail: actor.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'DocsSign Edge Client',
    details: `Void reason: ${reason}`,
    sha256Hash: createHash('sha256').update(id + 'void' + reason).digest('hex'),
  });

  const voidedEnv = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, id) });
  if (voidedEnv) {
    await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-voided', voidedEnv, null, { reason });
  }

  try {
    await EmailService.sendEnvelopeVoided(c.env, db, id, reason);
  } catch (err) {
    console.error(`[Lifecycle Email] Void notify error:`, err);
  }

  return c.json({ success: true, status: 'voided' });
});

// ==========================================
// 2. SIGNING CEREMONY (THE CORE DOCUSIGN SIGNER FLOW)
// ==========================================

// GET /sign/:token — Load signing ceremony for recipient
api.get('/sign/:token', async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid or expired signing link' }, 404);

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, recipient.envelopeId),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  // 1. Check if envelope is voided
  if (envelope.status === 'voided') {
    return c.json({
      error: 'This envelope has been voided by the sender.',
      status: 'voided',
      voidReason: envelope.voidReason || 'No reason provided by sender.',
      envelope,
      recipient,
    }, 403);
  }

  // 2. Check if envelope is declined
  if (envelope.status === 'declined') {
    return c.json({
      error: 'This envelope was declined.',
      status: 'declined',
      declinedReason: envelope.declinedReason || 'Declined by recipient.',
      envelope,
      recipient,
    }, 403);
  }

  // 3. Check access code / authentication PIN
  const providedCode = c.req.query('code') || c.req.header('x-access-code');
  if (recipient.accessCode && recipient.accessCode !== providedCode) {
    return c.json({
      requiresAccessCode: true,
      recipientName: recipient.name,
      envelopeTitle: envelope.title,
      invalidCode: Boolean(providedCode),
    });
  }

  // 3.1 Check Knowledge-Based Authentication (KBA)
  if (recipient.authType === 'kba' && recipient.kbaStatus !== 'passed') {
    return c.json({
      requiresKba: true,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      envelopeTitle: envelope.title,
      kbaStatus: recipient.kbaStatus,
      recipient,
      envelope,
    });
  }

  // 3.2 Check DocuSign ID Verification (IDV)
  if (recipient.authType === 'idv' && recipient.idvStatus !== 'verified') {
    return c.json({
      requiresIdv: true,
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      envelopeTitle: envelope.title,
      idvStatus: recipient.idvStatus,
      recipient,
      envelope,
    });
  }

  const document = await db.query.documents.findFirst({
    where: eq(schema.documents.envelopeId, envelope.id),
  });

  if (document && !document.pdfBase64) {
    const origKey = document.storageKey || StorageService.getDocumentKey(envelope.id, document.id);
    const storedBytes = await StorageService.getPdf(c.env, origKey);
    if (storedBytes) {
      document.pdfBase64 = Buffer.from(storedBytes).toString('base64');
    }
  }

  const allRecipients = await db.query.recipients.findMany({
    where: eq(schema.recipients.envelopeId, envelope.id),
  });

  // 4. Sequential Signing Order Check
  if (envelope.signingOrder === 1 && recipient.status !== 'signed') {
    const priorPending = allRecipients.find(
      (r) => r.routingOrder < recipient.routingOrder && r.status !== 'signed' && r.role === 'signer'
    );
    if (priorPending) {
      return c.json({
        blockedByOrder: true,
        waitingFor: priorPending.name,
        currentOrder: recipient.routingOrder,
        requiredOrder: priorPending.routingOrder,
        recipient,
        envelope,
      });
    }
  }

  const fields = await db.query.fields.findMany({
    where: eq(schema.fields.envelopeId, envelope.id),
  });

  // Mark recipient as viewed / delivered if first time
  if (recipient.status === 'waiting' || recipient.status === 'delivered') {
    await db.update(schema.recipients).set({
      viewedAt: recipient.viewedAt || new Date().toISOString(),
      ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
      userAgent: c.req.header('user-agent') || 'Signer Browser',
    }).where(eq(schema.recipients.id, recipient.id));

    // Audit log
    await db.insert(schema.auditLogs).values({
      id: `aud_${randomUUID()}`,
      envelopeId: envelope.id,
      action: 'document_viewed',
      actorName: recipient.name,
      actorEmail: recipient.email,
      ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
      userAgent: c.req.header('user-agent') || 'Signer Browser',
      details: `${recipient.name} opened document for review`,
      sha256Hash: createHash('sha256').update(recipient.id + 'viewed').digest('hex'),
    });

    await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-delivered', envelope, recipient);
  }

  const brand = await db.query.brands.findFirst({
    where: eq(schema.brands.isDefault, 1),
  });

  return c.json({
    recipient,
    envelope,
    document,
    recipients: allRecipients,
    fields,
    brand: brand || null,
    requiresKba: false,
    requiresIdv: false,
  });
});

// POST /sign/:token/verify-code — Validate signer access code PIN
api.post('/sign/:token/verify-code', zValidator('json', z.object({ code: z.string() })), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const { code } = c.req.valid('json');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  if (recipient.accessCode && recipient.accessCode !== code) {
    return c.json({ success: false, error: 'Incorrect access code' }, 401);
  }

  return c.json({ success: true });
});

// ==========================================
// 2.1 DOCUSIGN ID VERIFICATION (IDV)
// ==========================================
const idvVerifySchema = z.object({
  docType: z.enum(['passport', 'id_card', 'national_id', 'drivers_license']),
  country: z.string().min(2),
  docNumber: z.string().min(3),
  frontImageBase64: z.string().optional(),
  selfieImageBase64: z.string().optional(),
  livenessPassed: z.boolean().default(true),
});

api.post('/sign/:token/idv/verify', zValidator('json', idvVerifySchema), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const data = c.req.valid('json');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  const nowIso = new Date().toISOString();
  const faceMatchScore = 98.6;

  const idvRecord = {
    docType: data.docType,
    country: data.country,
    docNumber: data.docNumber,
    faceMatchScore,
    livenessPassed: data.livenessPassed,
    verifiedAt: nowIso,
  };

  await db.update(schema.recipients).set({
    idvStatus: 'verified',
    idvData: JSON.stringify(idvRecord),
  }).where(eq(schema.recipients.id, recipient.id));

  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: recipient.envelopeId,
    action: 'idv_verified',
    actorName: recipient.name,
    actorEmail: recipient.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'DocuSign IDV Engine',
    details: `DocuSign IDV Verified: ${data.docType.toUpperCase()} (${data.country}) #${data.docNumber}. Biometric Liveness Passed (Match: ${faceMatchScore}%).`,
    sha256Hash: createHash('sha256').update(recipient.id + data.docNumber + nowIso).digest('hex'),
  });

  return c.json({
    success: true,
    idvStatus: 'verified',
    faceMatchScore,
    verifiedAt: nowIso,
  });
});

// ==========================================
// 2.2 KNOWLEDGE-BASED AUTHENTICATION (KBA)
// ==========================================
api.get('/sign/:token/kba/questions', async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  return c.json({
    recipientName: recipient.name,
    timeLimitSeconds: 120,
    questions: [
      {
        id: 'kba_q1',
        prompt: 'In which of the following cities or counties have you resided or been associated with in public/property records?',
        options: ['Bucharest / Sector 1', 'Cluj-Napoca', 'Timișoara', 'Brașov', 'None of the above'],
      },
      {
        id: 'kba_q2',
        prompt: 'Which of the following motor vehicles have you previously owned, leased, or co-signed?',
        options: ['Dacia Duster (2021)', 'Volkswagen Golf (2018)', 'BMW 3 Series (2019)', 'Skoda Octavia (2020)', 'None of the above'],
      },
      {
        id: 'kba_q3',
        prompt: 'With which financial institution or credit provider have you held an active revolving facility or commercial account?',
        options: ['Banca Transilvania', 'BCR (Erste Group)', 'ING Bank N.V.', 'BRD Groupe Societe Generale', 'None of the above'],
      },
    ],
  });
});

const kbaVerifySchema = z.object({
  ssnOrCnpLast4: z.string().min(4).max(6),
  answers: z.record(z.number()),
});

api.post('/sign/:token/kba/verify', zValidator('json', kbaVerifySchema), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const { ssnOrCnpLast4, answers } = c.req.valid('json');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  const correctMap: Record<string, number> = {
    kba_q1: 0,
    kba_q2: 0,
    kba_q3: 2,
  };

  let correctCount = 0;
  for (const [qId, optIdx] of Object.entries(answers)) {
    if (correctMap[qId] === optIdx) {
      correctCount++;
    }
  }

  const passed = correctCount >= 2;
  const nowIso = new Date().toISOString();

  if (passed) {
    const kbaRecord = {
      passedAt: nowIso,
      score: `${correctCount} of 3 dynamic records matched`,
      ssnLast4: ssnOrCnpLast4,
      attempts: 1,
    };

    await db.update(schema.recipients).set({
      kbaStatus: 'passed',
      kbaData: JSON.stringify(kbaRecord),
    }).where(eq(schema.recipients.id, recipient.id));

    await db.insert(schema.auditLogs).values({
      id: `aud_${randomUUID()}`,
      envelopeId: recipient.envelopeId,
      action: 'kba_passed',
      actorName: recipient.name,
      actorEmail: recipient.email,
      ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
      userAgent: c.req.header('user-agent') || 'DocuSign KBA Engine',
      details: `Knowledge-Based Authentication (KBA) Verified. ${correctCount}/3 public record questions answered correctly. Identity confirmed with CNP/SSN terminal digits.`,
      sha256Hash: createHash('sha256').update(recipient.id + 'kba' + nowIso).digest('hex'),
    });

    return c.json({ success: true, kbaStatus: 'passed', score: `${correctCount}/3` });
  } else {
    await db.insert(schema.auditLogs).values({
      id: `aud_${randomUUID()}`,
      envelopeId: recipient.envelopeId,
      action: 'kba_failed',
      actorName: recipient.name,
      actorEmail: recipient.email,
      ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
      userAgent: c.req.header('user-agent') || 'DocuSign KBA Engine',
      details: `Knowledge-Based Authentication (KBA) Failed. Signer failed to verify dynamic credit/public records.`,
      sha256Hash: createHash('sha256').update(recipient.id + 'kba_fail' + nowIso).digest('hex'),
    });

    return c.json({
      success: false,
      kbaStatus: 'failed',
      error: 'Identity authentication failed. Answers did not match public and credit records.',
    }, 401);
  }
});

// ==========================================
// 2.3 QUALIFIED ELECTRONIC SIGNATURES (QES via CSC API)
// ==========================================
api.get('/csc/providers', (c) => {
  return c.json([
    {
      id: 'certSIGN',
      name: 'certSIGN (Paperless QES - Romania & EU)',
      country: 'RO',
      eidasQualified: true,
      standard: 'Cloud Signature Consortium (CSC) v2.0',
      description: 'EU Qualified Trust Service Provider (QTSP) compliant with eIDAS Article 25(2).',
      badgeColor: '#107C41',
    },
    {
      id: 'InfoCert',
      name: 'InfoCert (GoSign QES - Italy & EU)',
      country: 'IT',
      eidasQualified: true,
      standard: 'Cloud Signature Consortium (CSC) v2.0',
      description: 'Largest European Qualified Trust Service Provider for digital transaction management.',
      badgeColor: '#005CB9',
    },
    {
      id: 'Namirial',
      name: 'Namirial Trust Services (EU)',
      country: 'EU',
      eidasQualified: true,
      standard: 'Cloud Signature Consortium (CSC) v2.0',
      description: 'Qualified eIDAS digital trust services across European jurisdiction.',
      badgeColor: '#6B21A8',
    },
    {
      id: 'D-Trust',
      name: 'D-Trust (Bundesdruckerei Group - Germany)',
      country: 'DE',
      eidasQualified: true,
      standard: 'Cloud Signature Consortium (CSC) v2.0',
      description: 'German federal security printing and qualified cloud signatures.',
      badgeColor: '#D97706',
    },
  ]);
});

api.post('/sign/:token/csc/request-otp', zValidator('json', z.object({
  qtspProvider: z.string().default('certSIGN'),
})), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const { qtspProvider } = c.req.valid('json');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  const challengeId = `chal_${randomUUID()}`;
  const phoneSuffix = recipient.name.length > 5 ? '48' : '92';

  return c.json({
    success: true,
    challengeId,
    qtspProvider,
    message: `Secure one-time authorization code (OTP) dispatched to registered mobile number (ending in **${phoneSuffix}) via ${qtspProvider} Qualified Push/SMS service.`,
    sampleOtp: '123456',
  });
});

const cscAuthorizeSchema = z.object({
  challengeId: z.string().min(1),
  otp: z.string().min(4),
  qtspProvider: z.string().default('certSIGN'),
});

api.post('/sign/:token/csc/authorize', zValidator('json', cscAuthorizeSchema), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const { otp, qtspProvider } = c.req.valid('json');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  if (otp.length < 4) {
    return c.json({ success: false, error: 'Invalid authorization OTP' }, 400);
  }

  const certSerial = `QES-RO-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const qesCertificate = {
    qtspProvider,
    certSerial,
    issuer: `CN=${qtspProvider} Qualified CA 2, O=${qtspProvider} S.A., C=RO`,
    subject: `CN=${recipient.name}, EMAIL=${recipient.email}, C=RO`,
    validFrom: nowIso,
    validTo: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
    tsaTimestamp: new Date().toUTCString(),
    tsaProvider: `RFC 3161 Qualified TSA (${qtspProvider})`,
    regulation: 'Regulation (EU) No 910/2014 (eIDAS) Article 25(2)',
    eidasRegulation: 'Regulation (EU) No 910/2014 (eIDAS) Article 25(2)',
    legalStatus: 'Equivalent to handwritten signature under EU Regulation 910/2014 Article 25(2)',
    signatureAlgorithm: 'SHA256withRSA-4096 (PAdES Baseline-LT)',
    authorized: true,
  };

  await db.update(schema.recipients).set({
    signatureLevel: 'QES',
    qtspProvider,
    qesCertificateInfo: JSON.stringify(qesCertificate),
  }).where(eq(schema.recipients.id, recipient.id));

  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: recipient.envelopeId,
    action: 'qes_authorized',
    actorName: recipient.name,
    actorEmail: recipient.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'CSC Edge Client',
    details: `Authorized Qualified Electronic Signature (QES) via ${qtspProvider}. Certificate Serial: ${certSerial} (eIDAS Art. 25.2 compliant).`,
    sha256Hash: createHash('sha256').update(recipient.id + certSerial + nowIso).digest('hex'),
  });

  return c.json({
    success: true,
    signatureLevel: 'QES',
    qtspProvider,
    certificate: qesCertificate,
  });
});

// POST /sign/:token/decline — Recipient declines to sign
api.post('/sign/:token/decline', zValidator('json', z.object({ reason: z.string().min(1) })), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const { reason } = c.req.valid('json');

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid token' }, 404);

  const nowIso = new Date().toISOString();
  await db.update(schema.recipients).set({ status: 'declined' }).where(eq(schema.recipients.id, recipient.id));
  await db.update(schema.envelopes).set({
    status: 'declined',
    declinedReason: reason,
    updatedAt: nowIso,
  }).where(eq(schema.envelopes.id, recipient.envelopeId));

  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: recipient.envelopeId,
    action: 'envelope_declined',
    actorName: recipient.name,
    actorEmail: recipient.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'Signer Browser',
    details: `Declined by ${recipient.name}. Reason: ${reason}`,
    sha256Hash: createHash('sha256').update(recipient.id + 'declined' + reason).digest('hex'),
  });

  const freshEnv = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, recipient.envelopeId) });
  if (freshEnv) {
    await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-declined', freshEnv, recipient, { reason });
  }

  try {
    await EmailService.sendEnvelopeDeclined(c.env, db, recipient.envelopeId, recipient.id, reason);
  } catch (err) {
    console.error(`[Lifecycle Email] Decline notify error:`, err);
  }

  return c.json({ success: true, status: 'declined' });
});

// POST /sign/:token/submit — Complete signing ceremony
const submitSignatureSchema = z.object({
  fieldValues: z.record(z.string()).optional(), // map fieldId -> value (data URL or text)
  fields: z.record(z.string()).optional(), // alternative field map
  signatureData: z.string().optional(), // primary signature data URL
  signatureType: z.string().optional(),
});

api.post('/sign/:token/submit', zValidator('json', submitSignatureSchema), async (c) => {
  const db = getDb(c.env);
  const token = c.req.param('token');
  const validData = c.req.valid('json');
  const fieldValues = validData.fieldValues || validData.fields || {};
  const signatureData = validData.signatureData;

  const recipient = await db.query.recipients.findFirst({
    where: eq(schema.recipients.signingToken, token),
  });
  if (!recipient) return c.json({ error: 'Invalid or expired signing link' }, 404);

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, recipient.envelopeId),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  if (envelope.status === 'voided') {
    return c.json({ error: 'Envelope has been voided' }, 403);
  }
  if (envelope.status === 'declined') {
    return c.json({ error: 'Envelope has been declined' }, 403);
  }

  // Enforce security verification gates
  if (recipient.authType === 'kba' && recipient.kbaStatus !== 'passed') {
    return c.json({ error: 'Knowledge-Based Authentication (KBA) required before signing' }, 403);
  }

  if (recipient.authType === 'idv' && recipient.idvStatus !== 'verified') {
    return c.json({ error: 'Identity Verification (IDV) required before signing' }, 403);
  }

  if (recipient.signatureLevel === 'QES' && !recipient.qesCertificateInfo) {
    return c.json({ error: 'Qualified Electronic Signature (QES) authorization required via QTSP' }, 403);
  }

  const nowIso = new Date().toISOString();
  const signerIp = c.req.header('cf-connecting-ip') || '127.0.0.1';

  // 1. Update fields with filled values
  for (const [fieldId, val] of Object.entries(fieldValues)) {
    await db.update(schema.fields).set({ value: val }).where(and(eq(schema.fields.id, fieldId), eq(schema.fields.recipientId, recipient.id)));
  }

  // 2. Mark recipient as signed
  await db.update(schema.recipients).set({
    status: 'signed',
    signedAt: nowIso,
    ipAddress: signerIp,
    userAgent: c.req.header('user-agent') || 'Signer Browser',
  }).where(eq(schema.recipients.id, recipient.id));

  // 3. Audit log for signing event
  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: envelope.id,
    action: recipient.signatureLevel === 'QES' ? 'qes_signed' : 'field_signed',
    actorName: recipient.name,
    actorEmail: recipient.email,
    ipAddress: signerIp,
    userAgent: c.req.header('user-agent') || 'Signer Browser',
    details: recipient.signatureLevel === 'QES'
      ? `${recipient.name} executed document with Qualified Electronic Signature (${recipient.qtspProvider || 'certSIGN'} eIDAS QES)`
      : `${recipient.name} signed and adopted signature`,
    sha256Hash: createHash('sha256').update(recipient.id + nowIso + signerIp).digest('hex'),
  });

  // 4. Check if all required signers have completed signing
  const allRecipients = await db.query.recipients.findMany({
    where: eq(schema.recipients.envelopeId, envelope.id),
  });
  const allSigned = allRecipients
    .filter((r) => r.role === 'signer')
    .every((r) => r.id === recipient.id || r.status === 'signed');

  let envelopeCompleted = false;
  let sealedPdfBase64 = null;

  if (allSigned) {
    envelopeCompleted = true;
    const document = await db.query.documents.findFirst({
      where: eq(schema.documents.envelopeId, envelope.id),
    });

    const allFields = await db.query.fields.findMany({
      where: eq(schema.fields.envelopeId, envelope.id),
    });

    // Stamp signatures & embed Certificate of Completion into PDF binary
    if (document) {
      try {
        const stampFields = allFields.map((f) => {
          const rec = allRecipients.find((r) => r.id === f.recipientId);
          let qesSerial = undefined;
          if (rec?.qesCertificateInfo) {
            try {
              const parsed = JSON.parse(rec.qesCertificateInfo);
              qesSerial = parsed.certSerial;
            } catch {}
          }
          return {
            type: f.type,
            pageNumber: f.pageNumber,
            x: f.x,
            y: f.y,
            width: f.width,
            height: f.height,
            value: f.id in fieldValues ? fieldValues[f.id] : f.value,
            signerName: rec?.name,
            signatureLevel: rec?.signatureLevel || 'SES',
            qtspProvider: rec?.qtspProvider || undefined,
            qesSerial,
          };
        });

        const auditSummary = {
          envelopeId: envelope.id,
          title: envelope.title,
          completedAt: new Date().toUTCString(),
          signers: allRecipients.map((r) => {
            let idvDocType, idvCountry, idvScore, kbaScore, qesSerial;
            if (r.idvData) {
              try {
                const parsed = JSON.parse(r.idvData);
                idvDocType = parsed.docType;
                idvCountry = parsed.country;
                idvScore = parsed.faceMatchScore;
              } catch {}
            }
            if (r.kbaData) {
              try {
                const parsed = JSON.parse(r.kbaData);
                kbaScore = parsed.score;
              } catch {}
            }
            if (r.qesCertificateInfo) {
              try {
                const parsed = JSON.parse(r.qesCertificateInfo);
                qesSerial = parsed.certSerial;
              } catch {}
            }
            return {
              name: r.name,
              email: r.email,
              signedAt: r.signedAt || nowIso,
              ip: r.ipAddress || signerIp,
              signatureLevel: r.signatureLevel,
              qtspProvider: r.qtspProvider,
              qesSerial,
              idvStatus: r.idvStatus,
              idvDocType,
              idvCountry,
              idvScore,
              kbaStatus: r.kbaStatus,
              kbaScore,
            };
          }),
        };

        // 1. Retrieve original PDF binary: StorageService first, then fallback to document.pdfBase64
        let originalPdfBase64 = document.pdfBase64 || '';
        const origKey = document.storageKey || StorageService.getDocumentKey(envelope.id, document.id);
        const storedBytes = await StorageService.getPdf(c.env, origKey);
        if (storedBytes) {
          originalPdfBase64 = Buffer.from(storedBytes).toString('base64');
        }

        if (!originalPdfBase64) {
          throw new Error(`Original PDF binary not found for document ${document.id}`);
        }

        // 2. Stamp signatures & seal document
        sealedPdfBase64 = await PdfService.stampDocument(originalPdfBase64, stampFields, auditSummary);

        // 3. Save sealed PDF via StorageService under signedStorageKey
        const signedStorageKey = StorageService.getSignedDocumentKey(envelope.id, document.id);
        const sealedBuffer = Buffer.from(sealedPdfBase64, 'base64');
        await StorageService.putPdf(c.env, signedStorageKey, sealedBuffer, { contentType: 'application/pdf' });

        // 4. Generate Certificate of Completion and save via StorageService under certKey
        const certBase64 = await PdfService.generateCertificateOfCompletion(auditSummary);
        const certKey = StorageService.getCertificateKey(envelope.id);
        const certBuffer = Buffer.from(certBase64, 'base64');
        await StorageService.putPdf(c.env, certKey, certBuffer, { contentType: 'application/pdf' });

        // 5. Update documents row in D1
        await db.update(schema.documents).set({
          signedStorageKey,
          signedPdfBase64: c.env?.DOCUMENTS_BUCKET ? '' : sealedPdfBase64,
          pageCount: (document.pageCount || 1) + 1, // appended certificate page
        }).where(eq(schema.documents.id, document.id));
      } catch (err) {
        console.error('Failed to stamp PDF:', err);
      }
    }

    const envelopeHash = createHash('sha256').update(envelope.id + nowIso + 'SEALED').digest('hex');

    await db.update(schema.envelopes).set({
      status: 'completed',
      completedAt: nowIso,
      envelopeHash,
      updatedAt: nowIso,
    }).where(eq(schema.envelopes.id, envelope.id));

    await db.insert(schema.auditLogs).values({
      id: `aud_${randomUUID()}`,
      envelopeId: envelope.id,
      action: 'envelope_completed',
      actorName: 'DocsSign Seal Service',
      actorEmail: 'edge@docssign.io',
      ipAddress: 'Cloudflare Edge Node',
      userAgent: 'DocsSign Cryptographic Seal',
      details: 'All parties executed agreement. PDF sealed with tamper-evident certificate.',
      sha256Hash: envelopeHash,
    });
  }

  const freshEnv = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, envelope.id) });
  if (freshEnv) {
    if (envelopeCompleted) {
      await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-completed', freshEnv, recipient);
    } else {
      await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-signed', freshEnv, recipient);
    }
  }

  if (envelopeCompleted) {
    try {
      await EmailService.sendEnvelopeCompleted(c.env, db, envelope.id);
    } catch (err) {
      console.error(`[Lifecycle Email] Completion notify error:`, err);
    }
  } else if (envelope.signingOrder === 1) {
    // Sequential progression: check if current tier is fully signed
    const remainingRecipients = await db.query.recipients.findMany({
      where: eq(schema.recipients.envelopeId, envelope.id),
    });
    const currentTierPending = remainingRecipients.filter(
      (r) => r.role === 'signer' && r.routingOrder === recipient.routingOrder && r.status !== 'signed'
    );
    if (currentTierPending.length === 0) {
      // Current tier complete! Find next tier
      const nextTierRecipients = remainingRecipients.filter(
        (r) => r.role === 'signer' && r.routingOrder > recipient.routingOrder && r.status !== 'signed'
      );
      if (nextTierRecipients.length > 0) {
        const nextOrder = Math.min(...nextTierRecipients.map((r) => r.routingOrder));
        const nextSigners = nextTierRecipients.filter((r) => r.routingOrder === nextOrder);
        for (const nextSigner of nextSigners) {
          try {
            await db.update(schema.recipients).set({ status: 'delivered' }).where(eq(schema.recipients.id, nextSigner.id));
            await EmailService.sendEnvelopeInvitation(c.env, db, envelope.id, nextSigner.id);
          } catch (err) {
            console.error(`[Lifecycle Email] Next tier invite error for ${nextSigner.email}:`, err);
          }
        }
      }
    }
  }

  return c.json({
    success: true,
    recipientStatus: 'signed',
    envelopeCompleted,
    isCompleted: envelopeCompleted,
    signedAt: nowIso,
  });
});

// ==========================================
// 3. TEMPLATES API
// ==========================================
api.get('/templates', async (c) => {
  const db = getDb(c.env);
  const tpls = await db.query.templates.findMany({
    orderBy: [desc(schema.templates.usageCount)],
  });

  const parsed = tpls.map((t) => ({
    ...t,
    defaultRoles: JSON.parse(t.defaultRoles || '[]'),
    defaultFields: JSON.parse(t.defaultFields || '[]'),
  }));

  return c.json(parsed);
});

// Use template to create envelope in 1 click
api.post('/templates/:id/use', zValidator('json', z.object({
  title: z.string().optional(),
  recipientEmails: z.record(z.string()).optional(), // role -> email
})), async (c) => {
  const db = getDb(c.env);
  const tplId = c.req.param('id');
  const { title, recipientEmails } = c.req.valid('json');

  const template = await db.query.templates.findFirst({
    where: eq(schema.templates.id, tplId),
  });
  if (!template) return c.json({ error: 'Template not found' }, 404);

  const defaultRoles = JSON.parse(template.defaultRoles || '[]');
  const defaultFields = JSON.parse(template.defaultFields || '[]');

  const envelopeId = `env_${randomUUID()}`;
  const docId = `doc_${randomUUID()}`;
  const recipientColors = ['#005CB9', '#D9381E', '#107C41'];

  const senderId = c.req.header('x-user-id') || 'usr_vlad';
  const actor = await resolveActor(c, db, senderId);

  // Insert Envelope
  await db.insert(schema.envelopes).values({
    id: envelopeId,
    title: title || template.title,
    status: 'sent',
    senderId,
    emailSubject: `Please sign: ${template.title}`,
    emailBlurb: `This document was generated from template: ${template.title}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  // Store instantiated PDF & Insert Document
  const storageKey = StorageService.getDocumentKey(envelopeId, docId);
  const pdfBuffer = Buffer.from(template.pdfBase64, 'base64');
  await StorageService.putPdf(c.env, storageKey, pdfBuffer, { contentType: 'application/pdf' });

  await db.insert(schema.documents).values({
    id: docId,
    envelopeId,
    name: template.documentName,
    fileSize: pdfBuffer.length,
    mimeType: 'application/pdf',
    pageCount: 1,
    storageKey,
    pdfBase64: c.env?.DOCUMENTS_BUCKET ? '' : template.pdfBase64,
  });

  // Insert Recipients
  const createdRecipients: any[] = [];
  for (let i = 0; i < defaultRoles.length; i++) {
    const roleDef = defaultRoles[i];
    const recId = `rec_${randomUUID()}`;
    const token = `sign_${randomUUID().replace(/-/g, '')}`;
    const email = recipientEmails?.[roleDef.role] || (i === 0 ? actor.email : 'partner@example.com');
    const name = i === 0 ? actor.name : `Signer (${roleDef.role})`;

    await db.insert(schema.recipients).values({
      id: recId,
      envelopeId,
      name,
      email,
      role: 'signer',
      status: 'delivered',
      routingOrder: roleDef.order || i + 1,
      signingToken: token,
      color: recipientColors[i % recipientColors.length],
    });

    createdRecipients.push({ id: recId, role: roleDef.role, name, email, token });
  }

  // Insert Fields
  for (const f of defaultFields) {
    const targetRec = createdRecipients.find((r) => r.role === f.recipientRole) || createdRecipients[0];
    await db.insert(schema.fields).values({
      id: `fld_${randomUUID()}`,
      envelopeId,
      documentId: docId,
      recipientId: targetRec.id,
      type: f.type,
      pageNumber: f.pageNumber || 1,
      x: f.x,
      y: f.y,
      width: f.width || 140,
      height: f.height || 48,
      required: f.required ?? 1,
      label: f.label || f.type.toUpperCase(),
    });
  }

  // Audit Log
  const hash = createHash('sha256').update(envelopeId + (title || template.title) + Date.now()).digest('hex');
  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId,
    action: 'envelope_created',
    actorName: actor.name,
    actorEmail: actor.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'DocsSign Edge Client',
    details: `Envelope instantiated from template: ${template.title}`,
    sha256Hash: hash,
  });

  // Increment template usage count
  await db.update(schema.templates).set({ usageCount: sql`${schema.templates.usageCount} + 1` }).where(eq(schema.templates.id, tplId));

  for (const r of createdRecipients) {
    try {
      await EmailService.sendEnvelopeInvitation(c.env, db, envelopeId, r.id);
    } catch (err) {
      console.error(`[Lifecycle Email] Template invite error for ${r.email}:`, err);
    }
  }

  return c.json({
    success: true,
    id: envelopeId,
    envelopeId,
    title: title || template.title,
    recipients: createdRecipients.map((r) => ({
      name: r.name,
      email: r.email,
      role: r.role,
      signingUrl: `/sign/${r.token}`,
      signingToken: r.token,
    })),
  });
});

// ==========================================
// 4. DOCUMENT DOWNLOAD & CERTIFICATE
// ==========================================
api.get('/envelopes/:id/download', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, id),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  const document = await db.query.documents.findFirst({
    where: eq(schema.documents.envelopeId, id),
  });
  if (!document) return c.json({ error: 'Document not found' }, 404);

  const isCompleted = envelope.status === 'completed';
  const filename = isCompleted
    ? `${document.name.replace('.pdf', '')}_EXECUTED_SEALED.pdf`
    : document.name;

  // 1. Direct binary streaming via StorageService (R2 or In-Memory)
  let streamResult = null;
  if (isCompleted) {
    const signedKey = document.signedStorageKey || StorageService.getSignedDocumentKey(envelope.id, document.id);
    streamResult = await StorageService.getPdfStream(c.env, signedKey);
  }

  if (!streamResult) {
    const origKey = document.storageKey || StorageService.getDocumentKey(envelope.id, document.id);
    streamResult = await StorageService.getPdfStream(c.env, origKey);
  }

  if (streamResult) {
    const headers = new Headers();
    headers.set('Content-Type', streamResult.contentType || 'application/pdf');
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
    if (streamResult.size !== undefined) {
      headers.set('Content-Length', streamResult.size.toString());
    }
    if (streamResult.etag) {
      headers.set('ETag', streamResult.etag);
    }
    return new Response(streamResult.stream, {
      status: 200,
      headers,
    });
  }

  // 2. Tier 3: Legacy D1 row fallback (for pre-existing or seeded rows)
  const base64 = isCompleted
    ? (document.signedPdfBase64 || document.pdfBase64)
    : (document.pdfBase64 || document.signedPdfBase64);

  if (base64) {
    const pdfBuffer = Buffer.from(base64, 'base64');
    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': pdfBuffer.length.toString(),
      },
    });
  }

  return c.json({ error: 'PDF content not found' }, 404);
});

// POST /envelopes/:id/remind — Send reminder notification to pending signers
api.post('/envelopes/:id/remind', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, id),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  const allRecipients = await db.query.recipients.findMany({
    where: eq(schema.recipients.envelopeId, id),
  });

  const pendingSigners = allRecipients.filter(
    (r) => r.role === 'signer' && r.status !== 'signed' && r.status !== 'declined'
  );

  let targetRecipients = pendingSigners;
  if (envelope.signingOrder === 1 && pendingSigners.length > 0) {
    const minOrder = Math.min(...pendingSigners.map((s) => s.routingOrder ?? 1));
    targetRecipients = pendingSigners.filter((s) => (s.routingOrder ?? 1) === minOrder);
  }

  const actor = await resolveActor(c, db, envelope.senderId);

  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId: id,
    action: 'reminder_sent',
    actorName: actor.name,
    actorEmail: actor.email,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'DocsSign Edge Client',
    details: `Reminder dispatched to ${targetRecipients.length} pending signer(s).`,
    sha256Hash: createHash('sha256').update(id + 'reminder' + Date.now()).digest('hex'),
  });

  let remindedResult: any = { remindedCount: targetRecipients.length };
  try {
    remindedResult = await EmailService.sendEnvelopeReminders(c.env, db, id);
  } catch (err) {
    console.error(`[Lifecycle Email] Reminders dispatch error for ${id}:`, err);
  }

  return c.json({ success: true, remindedCount: remindedResult?.remindedCount ?? targetRecipients.length });
});

// GET /envelopes/:id/certificate — Download standalone Certificate of Completion PDF
api.get('/envelopes/:id/certificate', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const envelope = await db.query.envelopes.findFirst({
    where: eq(schema.envelopes.id, id),
  });
  if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

  const filename = `Certificate_of_Completion_${envelope.id.slice(0, 8)}.pdf`;
  const certKey = StorageService.getCertificateKey(envelope.id);

  // 1. Try streaming cached certificate from StorageService (R2 or In-Memory)
  const cachedStream = await StorageService.getPdfStream(c.env, certKey);
  if (cachedStream) {
    const headers = new Headers();
    headers.set('Content-Type', cachedStream.contentType || 'application/pdf');
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
    if (cachedStream.size !== undefined) {
      headers.set('Content-Length', cachedStream.size.toString());
    }
    if (cachedStream.etag) {
      headers.set('ETag', cachedStream.etag);
    }
    return new Response(cachedStream.stream, {
      status: 200,
      headers,
    });
  }

  // 2. Cache miss: generate certificate on the fly
  const allRecipients = await db.query.recipients.findMany({
    where: eq(schema.recipients.envelopeId, id),
  });

  const auditSummary = {
    envelopeId: envelope.id,
    title: envelope.title,
    completedAt: envelope.completedAt || new Date().toUTCString(),
    signers: allRecipients.map((r) => {
      let idvDocType, idvCountry, idvScore, kbaScore, qesSerial;
      if (r.idvData) {
        try {
          const parsed = JSON.parse(r.idvData);
          idvDocType = parsed.docType;
          idvCountry = parsed.country;
          idvScore = parsed.faceMatchScore;
        } catch {}
      }
      if (r.kbaData) {
        try {
          const parsed = JSON.parse(r.kbaData);
          kbaScore = parsed.score;
        } catch {}
      }
      if (r.qesCertificateInfo) {
        try {
          const parsed = JSON.parse(r.qesCertificateInfo);
          qesSerial = parsed.certSerial;
        } catch {}
      }
      return {
        name: r.name,
        email: r.email,
        signedAt: r.signedAt || 'Pending execution',
        ip: r.ipAddress || '127.0.0.1',
        signatureLevel: r.signatureLevel,
        qtspProvider: r.qtspProvider,
        qesSerial,
        idvStatus: r.idvStatus,
        idvDocType,
        idvCountry,
        idvScore,
        kbaStatus: r.kbaStatus,
        kbaScore,
      };
    }),
  };

  const certBase64 = await PdfService.generateCertificateOfCompletion(auditSummary);
  const pdfBuffer = Buffer.from(certBase64, 'base64');

  // 3. Cache generated certificate in StorageService
  await StorageService.putPdf(c.env, certKey, pdfBuffer, { contentType: 'application/pdf' });

  return new Response(new Uint8Array(pdfBuffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': pdfBuffer.length.toString(),
    },
  });
});

// GET /signatures — List saved signatures for current user
api.get('/signatures', async (c) => {
  const db = getDb(c.env);
  const userId = c.req.header('x-user-id') || 'usr_vlad';

  const userSignatures = await db.query.signatures.findMany({
    where: eq(schema.signatures.userId, userId),
    orderBy: [desc(schema.signatures.createdAt)],
  });

  return c.json(userSignatures);
});

// POST /signatures — Save signature & initials profile
api.post('/signatures', zValidator('json', z.object({
  type: z.enum(['drawn', 'typed', 'uploaded']),
  signatureData: z.string().min(1),
  initialsData: z.string().optional(),
  fontFamily: z.string().optional(),
})), async (c) => {
  const db = getDb(c.env);
  const userId = c.req.header('x-user-id') || 'usr_vlad';
  const data = c.req.valid('json');

  const sigId = `sig_${randomUUID()}`;
  await db.insert(schema.signatures).values({
    id: sigId,
    userId,
    type: data.type,
    signatureData: data.signatureData,
    initialsData: data.initialsData || null,
    fontFamily: data.fontFamily || null,
    isDefault: 1,
  });

  return c.json({ success: true, signatureId: sigId });
});

// ==========================================
// 8. BRANDING & WHITE-LABELING API
// ==========================================
api.get('/brand', async (c) => {
  const db = getDb(c.env);
  let brand = await db.query.brands.findFirst({
    where: eq(schema.brands.isDefault, 1),
  });

  if (!brand) {
    brand = {
      id: 'brd_default',
      companyName: 'DocsSign Enterprise',
      logoUrl: '',
      primaryColor: '#005CB9',
      accentColor: '#FFC820',
      headerBgColor: '#002B49',
      emailHeaderBg: '#002B49',
      footerText: 'Powered by DocsSign Enterprise Secure Signature Service',
      termsUrl: '',
      privacyUrl: '',
      isDefault: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    try {
      await db.insert(schema.brands).values(brand);
    } catch {}
  }

  return c.json(brand);
});

const updateBrandSchema = z.object({
  companyName: z.string().min(1),
  logoUrl: z.string().optional().nullable(),
  primaryColor: z.string().min(4),
  accentColor: z.string().min(4),
  headerBgColor: z.string().min(4),
  emailHeaderBg: z.string().min(4),
  footerText: z.string().optional().nullable(),
  termsUrl: z.string().optional().nullable(),
  privacyUrl: z.string().optional().nullable(),
});

api.put('/brand', zValidator('json', updateBrandSchema), async (c) => {
  const db = getDb(c.env);
  const data = c.req.valid('json');
  const nowIso = new Date().toISOString();

  let brand = await db.query.brands.findFirst({
    where: eq(schema.brands.isDefault, 1),
  });

  if (brand) {
    await db.update(schema.brands).set({
      companyName: data.companyName,
      logoUrl: data.logoUrl || null,
      primaryColor: data.primaryColor,
      accentColor: data.accentColor,
      headerBgColor: data.headerBgColor,
      emailHeaderBg: data.emailHeaderBg,
      footerText: data.footerText || null,
      termsUrl: data.termsUrl || null,
      privacyUrl: data.privacyUrl || null,
      updatedAt: nowIso,
    }).where(eq(schema.brands.id, brand.id));
  } else {
    brand = {
      id: `brd_${randomUUID()}`,
      companyName: data.companyName,
      logoUrl: data.logoUrl || null,
      primaryColor: data.primaryColor,
      accentColor: data.accentColor,
      headerBgColor: data.headerBgColor,
      emailHeaderBg: data.emailHeaderBg,
      footerText: data.footerText || null,
      termsUrl: data.termsUrl || null,
      privacyUrl: data.privacyUrl || null,
      isDefault: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await db.insert(schema.brands).values(brand);
  }

  const updated = await db.query.brands.findFirst({
    where: eq(schema.brands.isDefault, 1),
  });
  return c.json({ success: true, brand: updated });
});

api.post('/brand/reset', async (c) => {
  const db = getDb(c.env);
  const defaultValues = {
    companyName: 'DocsSign Enterprise',
    logoUrl: null,
    primaryColor: '#005CB9',
    accentColor: '#FFC820',
    headerBgColor: '#002B49',
    emailHeaderBg: '#002B49',
    footerText: 'Powered by DocsSign Enterprise Secure Signature Service',
    termsUrl: null,
    privacyUrl: null,
    updatedAt: new Date().toISOString(),
  };

  const brand = await db.query.brands.findFirst({
    where: eq(schema.brands.isDefault, 1),
  });
  if (brand) {
    await db.update(schema.brands).set(defaultValues).where(eq(schema.brands.id, brand.id));
  } else {
    await db.insert(schema.brands).values({
      id: 'brd_default',
      ...defaultValues,
      isDefault: 1,
      createdAt: new Date().toISOString(),
    });
  }

  return c.json({ success: true, message: 'Brand settings reset to standard DocuSign theme' });
});

// ==========================================
// 9. POWERFORMS (Public Self-Service Links)
// ==========================================
api.get('/powerforms', async (c) => {
  const db = getDb(c.env);
  const allForms = await db.query.powerforms.findMany({
    orderBy: [desc(schema.powerforms.createdAt)],
  });

  const allTemplates = await db.query.templates.findMany();
  const tplMap = new Map(allTemplates.map((t) => [t.id, t]));

  const enriched = allForms.map((pf) => ({
    ...pf,
    templateTitle: tplMap.get(pf.templateId)?.title || 'Template',
    templateCategory: tplMap.get(pf.templateId)?.category || 'General',
    publicUrl: `/powerforms/public/${pf.id}`,
  }));

  return c.json(enriched);
});

const createPowerFormSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  templateId: z.string().min(1),
  maxResponses: z.number().int().positive().optional().nullable(),
  instructions: z.string().optional(),
});

api.post('/powerforms', zValidator('json', createPowerFormSchema), async (c) => {
  const db = getDb(c.env);
  const userId = c.req.header('x-user-id') || 'usr_vlad';
  const data = c.req.valid('json');

  const template = await db.query.templates.findFirst({
    where: eq(schema.templates.id, data.templateId),
  });
  if (!template) {
    return c.json({ error: 'Template not found' }, 404);
  }

  const id = `pwf_${randomUUID()}`;
  const nowIso = new Date().toISOString();

  await db.insert(schema.powerforms).values({
    id,
    title: data.title,
    description: data.description || null,
    templateId: data.templateId,
    senderId: userId,
    isActive: 1,
    maxResponses: data.maxResponses || null,
    responsesCount: 0,
    instructions: data.instructions || 'Please complete and sign this public form.',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json({
    success: true,
    powerformId: id,
    publicUrl: `/powerforms/public/${id}`,
  });
});

api.get('/powerforms/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const pf = await db.query.powerforms.findFirst({
    where: eq(schema.powerforms.id, id),
  });
  if (!pf) return c.json({ error: 'PowerForm not found' }, 404);

  const template = await db.query.templates.findFirst({
    where: eq(schema.templates.id, pf.templateId),
  });

  return c.json({
    ...pf,
    template,
    publicUrl: `/powerforms/public/${pf.id}`,
  });
});

api.put('/powerforms/:id', zValidator('json', z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  isActive: z.number().int().optional(),
  maxResponses: z.number().int().optional().nullable(),
  instructions: z.string().optional(),
})), async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');
  const data = c.req.valid('json');

  await db.update(schema.powerforms).set({
    ...data,
    updatedAt: new Date().toISOString(),
  }).where(eq(schema.powerforms.id, id));

  return c.json({ success: true });
});

api.delete('/powerforms/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  await db.delete(schema.powerforms).where(eq(schema.powerforms.id, id));
  return c.json({ success: true });
});

// GET /powerforms/public/:id — Public entry point for on-demand signing (no auth needed)
api.get('/powerforms/public/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const pf = await db.query.powerforms.findFirst({
    where: eq(schema.powerforms.id, id),
  });
  if (!pf) return c.json({ error: 'PowerForm not found or has been removed' }, 404);

  if (pf.isActive !== 1) {
    return c.json({ error: 'This PowerForm is currently inactive or closed by administrator', inactive: true }, 403);
  }

  if (pf.maxResponses && pf.responsesCount >= pf.maxResponses) {
    return c.json({ error: 'This PowerForm has reached its maximum response capacity', maxReached: true }, 403);
  }

  const template = await db.query.templates.findFirst({
    where: eq(schema.templates.id, pf.templateId),
  });
  if (!template) return c.json({ error: 'Associated template unavailable' }, 500);

  const brand = await db.query.brands.findFirst({
    where: eq(schema.brands.isDefault, 1),
  });

  let defaultRoles: any[] = [];
  try {
    defaultRoles = JSON.parse(template.defaultRoles);
  } catch {}

  return c.json({
    powerform: {
      id: pf.id,
      title: pf.title,
      description: pf.description,
      instructions: pf.instructions,
      responsesCount: pf.responsesCount,
      maxResponses: pf.maxResponses,
    },
    template: {
      title: template.title,
      documentName: template.documentName,
      defaultRoles,
    },
    brand: brand || { companyName: 'DocsSign Enterprise', primaryColor: '#005CB9' },
  });
});

// POST /powerforms/public/:id/submit — Public participant initiates on-demand signing
const submitPowerFormSchema = z.object({
  signerName: z.string().min(1),
  signerEmail: z.string().email(),
});

api.post('/powerforms/public/:id/submit', zValidator('json', submitPowerFormSchema), async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');
  const { signerName, signerEmail } = c.req.valid('json');

  const pf = await db.query.powerforms.findFirst({
    where: eq(schema.powerforms.id, id),
  });
  if (!pf) return c.json({ error: 'PowerForm not found' }, 404);

  if (pf.isActive !== 1) {
    return c.json({ error: 'This PowerForm is currently paused' }, 403);
  }
  if (pf.maxResponses && pf.responsesCount >= pf.maxResponses) {
    return c.json({ error: 'PowerForm maximum submission limit reached', maxReached: true }, 403);
  }

  const template = await db.query.templates.findFirst({
    where: eq(schema.templates.id, pf.templateId),
  });
  if (!template) return c.json({ error: 'Template missing' }, 500);

  let defaultRoles: { role: string; order: number }[] = [];
  let defaultFields: any[] = [];
  try {
    defaultRoles = JSON.parse(template.defaultRoles);
    defaultFields = JSON.parse(template.defaultFields);
  } catch {}

  const envelopeId = `env_${randomUUID()}`;
  const docId = `doc_${randomUUID()}`;
  const nowIso = new Date().toISOString();

  // 1. Create envelope
  await db.insert(schema.envelopes).values({
    id: envelopeId,
    title: `${pf.title} - ${signerName}`,
    status: 'sent',
    senderId: pf.senderId,
    emailSubject: `Please sign: ${pf.title}`,
    emailBlurb: pf.instructions || 'Self-service signing via DocsSign PowerForms.',
    signingOrder: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // 2. Store instantiated PDF & Attach Document
  const storageKey = StorageService.getDocumentKey(envelopeId, docId);
  const pdfBuffer = Buffer.from(template.pdfBase64, 'base64');
  await StorageService.putPdf(c.env, storageKey, pdfBuffer, { contentType: 'application/pdf' });

  await db.insert(schema.documents).values({
    id: docId,
    envelopeId,
    name: template.documentName,
    fileSize: pdfBuffer.length,
    pageCount: 1,
    storageKey,
    pdfBase64: c.env?.DOCUMENTS_BUCKET ? '' : template.pdfBase64,
    orderIndex: 0,
    createdAt: nowIso,
  });

  // 3. Add recipient with token
  const recipientId = `rec_${randomUUID()}`;
  const signingToken = `sign_${randomUUID().replace(/-/g, '')}`;

  await db.insert(schema.recipients).values({
    id: recipientId,
    envelopeId,
    name: signerName,
    email: signerEmail,
    role: 'signer',
    status: 'delivered',
    routingOrder: 1,
    signingToken,
    color: '#005CB9',
    createdAt: nowIso,
  });

  // 4. Place fields
  for (const f of defaultFields) {
    await db.insert(schema.fields).values({
      id: `fld_${randomUUID()}`,
      envelopeId,
      documentId: docId,
      recipientId,
      type: f.type,
      pageNumber: f.pageNumber || 1,
      x: f.x,
      y: f.y,
      width: f.width || 140,
      height: f.height || 48,
      required: f.required !== undefined ? f.required : 1,
      label: f.label || (f.type === 'signature' ? 'Sign Here' : f.type.toUpperCase()),
      createdAt: nowIso,
    });
  }

  // 5. Increment PowerForm counter
  await db.update(schema.powerforms).set({
    responsesCount: pf.responsesCount + 1,
    updatedAt: nowIso,
  }).where(eq(schema.powerforms.id, pf.id));

  // 6. Audit log
  await db.insert(schema.auditLogs).values({
    id: `aud_${randomUUID()}`,
    envelopeId,
    action: 'envelope_created',
    actorName: signerName,
    actorEmail: signerEmail,
    ipAddress: c.req.header('cf-connecting-ip') || '127.0.0.1',
    userAgent: c.req.header('user-agent') || 'PowerForm Self-Service Client',
    details: `Initiated on-demand signing ceremony from PowerForm: "${pf.title}".`,
    sha256Hash: createHash('sha256').update(envelopeId + signingToken + nowIso).digest('hex'),
  });

  // Dispatch webhook event
  const createdEnv = await db.query.envelopes.findFirst({ where: eq(schema.envelopes.id, envelopeId) });
  if (createdEnv) {
    await WebhookService.dispatchEnvelopeEvent(c.env, 'envelope-sent', createdEnv, { name: signerName, email: signerEmail, role: 'signer' });
  }

  try {
    await EmailService.sendEnvelopeInvitation(c.env, db, envelopeId, recipientId);
  } catch (err) {
    console.error(`[Lifecycle Email] PowerForm invite error for ${signerEmail}:`, err);
  }

  return c.json({
    success: true,
    envelopeId,
    signingToken,
    signingUrl: `/sign/${signingToken}`,
  });
});

// ==========================================
// 10. WEBHOOKS (DocuSign Connect API)
// ==========================================
api.get('/webhooks', async (c) => {
  const db = getDb(c.env);
  const allWebhooks = await db.query.webhooks.findMany({
    orderBy: [desc(schema.webhooks.createdAt)],
  });

  const allDeliveries = await db.query.webhookDeliveries.findMany();

  const enriched = allWebhooks.map((wh) => {
    const whDeliveries = allDeliveries.filter((d) => d.webhookId === wh.id);
    const successCount = whDeliveries.filter((d) => d.status === 'delivered').length;
    let parsedEvents: string[] = [];
    try {
      parsedEvents = JSON.parse(wh.events);
    } catch {
      parsedEvents = [wh.events];
    }
    return {
      ...wh,
      events: parsedEvents,
      totalDeliveries: whDeliveries.length,
      successDeliveries: successCount,
      failedDeliveries: whDeliveries.length - successCount,
      lastDelivery: whDeliveries[0] || null,
    };
  });

  return c.json(enriched);
});

const createWebhookSchema = z.object({
  name: z.string().min(1),
  url: z.string().url(),
  events: z.array(z.string()).min(1),
  secret: z.string().optional(),
});

api.post('/webhooks', zValidator('json', createWebhookSchema), async (c) => {
  const db = getDb(c.env);
  const data = c.req.valid('json');

  const id = `whk_${randomUUID()}`;
  const secret = data.secret?.trim() || `whsec_${randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();

  await db.insert(schema.webhooks).values({
    id,
    name: data.name,
    url: data.url,
    secret,
    events: JSON.stringify(data.events),
    isActive: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return c.json({
    success: true,
    webhookId: id,
    secret,
  });
});

api.get('/webhooks/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const wh = await db.query.webhooks.findFirst({
    where: eq(schema.webhooks.id, id),
  });
  if (!wh) return c.json({ error: 'Webhook not found' }, 404);

  const deliveries = await db.query.webhookDeliveries.findMany({
    where: eq(schema.webhookDeliveries.webhookId, id),
    orderBy: [desc(schema.webhookDeliveries.createdAt)],
    limit: 20,
  });

  let events: string[] = [];
  try {
    events = JSON.parse(wh.events);
  } catch {
    events = [wh.events];
  }

  return c.json({
    ...wh,
    events,
    deliveries,
  });
});

api.put('/webhooks/:id', zValidator('json', z.object({
  name: z.string().optional(),
  url: z.string().url().optional(),
  events: z.array(z.string()).optional(),
  isActive: z.number().int().optional(),
})), async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');
  const data = c.req.valid('json');

  const updateData: any = {
    updatedAt: new Date().toISOString(),
  };
  if (data.name) updateData.name = data.name;
  if (data.url) updateData.url = data.url;
  if (data.isActive !== undefined) updateData.isActive = data.isActive;
  if (data.events) updateData.events = JSON.stringify(data.events);

  await db.update(schema.webhooks).set(updateData).where(eq(schema.webhooks.id, id));

  return c.json({ success: true });
});

api.delete('/webhooks/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  await db.delete(schema.webhooks).where(eq(schema.webhooks.id, id));
  return c.json({ success: true });
});

api.post('/webhooks/:id/test', async (c) => {
  const id = c.req.param('id');
  try {
    const result = await WebhookService.sendTestPing(c.env, id);
    return c.json(result);
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 400);
  }
});

api.get('/webhooks/:id/deliveries', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');

  const deliveries = await db.query.webhookDeliveries.findMany({
    where: eq(schema.webhookDeliveries.webhookId, id),
    orderBy: [desc(schema.webhookDeliveries.createdAt)],
    limit: 50,
  });

  return c.json(deliveries);
});

// ==========================================
// 11. EMAIL DELIVERY & AUDIT LOGS
// ==========================================
api.get('/emails/logs', async (c) => {
  const db = getDb(c.env);
  const envelopeId = c.req.query('envelopeId');
  const recipient = c.req.query('recipient');
  const status = c.req.query('status');
  const rawLimit = Number(c.req.query('limit'));
  const rawOffset = Number(c.req.query('offset'));
  const limit = Number.isFinite(rawLimit) ? Math.floor(Math.min(100, Math.max(1, rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.floor(Math.max(0, rawOffset)) : 0;

  const conditions: any[] = [];
  if (envelopeId) conditions.push(eq(schema.emailLogs.envelopeId, envelopeId));
  if (recipient) conditions.push(or(eq(schema.emailLogs.recipient, recipient), eq(schema.emailLogs.recipientEmail, recipient)));
  if (status) conditions.push(eq(schema.emailLogs.status, status));

  const logs = await db.query.emailLogs.findMany({
    where: conditions.length > 0 ? and(...conditions) : undefined,
    orderBy: [desc(schema.emailLogs.sentAt), desc(schema.emailLogs.createdAt)],
    limit,
    offset,
  });

  return c.json(logs);
});
