import { createHmac, randomUUID } from 'node:crypto';
import { eq, desc } from 'drizzle-orm';
import { getDb } from '../db';
import * as schema from '../db/schema';
import type { Envelope, Recipient } from '../../web/types';

export type WebhookEvent =
  | 'envelope-created'
  | 'envelope-sent'
  | 'envelope-delivered'
  | 'envelope-signed'
  | 'envelope-completed'
  | 'envelope-declined'
  | 'envelope-voided';

export class WebhookService {
  /**
   * Dispatches envelope events to all registered & active DocuSign Connect webhooks
   */
  static async dispatchEnvelopeEvent(
    env: any,
    event: WebhookEvent,
    envelope: any,
    recipient?: any,
    extraDetails?: Record<string, any>
  ): Promise<{ delivered: number; failed: number }> {
    try {
      const db = getDb(env);
      const allWebhooks = await db.query.webhooks.findMany({
        where: eq(schema.webhooks.isActive, 1),
      });

      if (!allWebhooks || allWebhooks.length === 0) {
        return { delivered: 0, failed: 0 };
      }

      // Fetch envelope recipients and docs for rich DocuSign Connect payload
      const envelopeRecipients = await db.query.recipients.findMany({
        where: eq(schema.recipients.envelopeId, envelope.id),
      });
      const envelopeDocs = await db.query.documents.findMany({
        where: eq(schema.documents.envelopeId, envelope.id),
      });

      const nowIso = new Date().toISOString();
      const payloadObj = {
        event,
        apiVersion: 'v2.1',
        uri: `/api/envelopes/${envelope.id}`,
        generatedAt: nowIso,
        data: {
          envelopeId: envelope.id,
          envelopeStatus: envelope.status,
          title: envelope.title,
          emailSubject: envelope.emailSubject,
          senderId: envelope.senderId,
          signatureLevel: envelope.signatureLevel || 'SES',
          createdAt: envelope.createdAt,
          completedAt: envelope.completedAt || null,
          voidReason: envelope.voidReason || null,
          declinedReason: envelope.declinedReason || null,
          envelopeHash: envelope.envelopeHash || null,
          documents: envelopeDocs.map((d) => ({
            id: d.id,
            name: d.name,
            mimeType: d.mimeType,
            orderIndex: d.orderIndex,
          })),
          recipients: envelopeRecipients.map((r) => ({
            id: r.id,
            name: r.name,
            email: r.email,
            role: r.role,
            status: r.status,
            routingOrder: r.routingOrder,
            authType: r.authType,
            idvStatus: r.idvStatus,
            kbaStatus: r.kbaStatus,
            signatureLevel: r.signatureLevel,
            qtspProvider: r.qtspProvider,
            signedAt: r.signedAt,
          })),
          triggeredBy: recipient
            ? {
                name: recipient.name,
                email: recipient.email,
                role: recipient.role,
              }
            : null,
          metadata: extraDetails || {},
        },
      };

      const payloadString = JSON.stringify(payloadObj);
      let delivered = 0;
      let failed = 0;

      for (const wh of allWebhooks) {
        // Parse subscribed events
        let subscribedEvents: string[] = [];
        try {
          subscribedEvents = JSON.parse(wh.events);
        } catch {
          subscribedEvents = [wh.events];
        }

        const isSubscribed =
          subscribedEvents.includes('*') ||
          subscribedEvents.includes(event) ||
          subscribedEvents.includes('all');

        if (!isSubscribed) continue;

        // Calculate HMAC-SHA256 signature for payload verification
        const hmacSignature = createHmac('sha256', wh.secret)
          .update(payloadString)
          .digest('base64');

        const startTime = Date.now();
        let status: 'delivered' | 'failed' = 'failed';
        let statusCode: number = 0;
        let responseBody: string = '';

        try {
          const res = await fetch(wh.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-DocsSign-Signature-SHA256': hmacSignature,
              'X-DocsSign-Event': event,
              'X-DocsSign-Delivery-Id': `del_${randomUUID()}`,
              'User-Agent': 'DocsSign-Connect/2.1 (Cloudflare Edge)',
            },
            body: payloadString,
            signal: AbortSignal.timeout(5000), // 5-second edge timeout
          });

          statusCode = res.status;
          responseBody = await res.text().catch(() => '');
          if (res.ok) {
            status = 'delivered';
            delivered++;
          } else {
            status = 'failed';
            failed++;
          }
        } catch (fetchErr: any) {
          status = 'failed';
          statusCode = 504;
          responseBody = fetchErr.message || 'Connection timeout or network failure';
          failed++;
        }

        const durationMs = Date.now() - startTime;

        // Log delivery to database
        await db.insert(schema.webhookDeliveries).values({
          id: `whd_${randomUUID()}`,
          webhookId: wh.id,
          event,
          envelopeId: envelope.id,
          url: wh.url,
          status,
          statusCode,
          payload: payloadString,
          responseBody: responseBody.slice(0, 1000),
          attempts: 1,
          durationMs,
        });
      }

      return { delivered, failed };
    } catch (err) {
      console.error('Failed to dispatch webhook event:', err);
      return { delivered: 0, failed: 0 };
    }
  }

  /**
   * Sends a manual test ping to verify endpoint connectivity
   */
  static async sendTestPing(
    env: any,
    webhookId: string
  ): Promise<{ success: boolean; statusCode: number; durationMs: number; responseBody: string; delivery?: any }> {
    const db = getDb(env);
    const wh = await db.query.webhooks.findFirst({
      where: eq(schema.webhooks.id, webhookId),
    });

    if (!wh) {
      throw new Error('Webhook not found');
    }

    const testPayload = {
      event: 'test-ping',
      apiVersion: 'v2.1',
      generatedAt: new Date().toISOString(),
      data: {
        message: 'DocsSign Connect Test Ping — Verified Webhook Handshake',
        webhookId: wh.id,
        webhookName: wh.name,
        targetUrl: wh.url,
      },
    };

    const payloadString = JSON.stringify(testPayload);
    const hmacSignature = createHmac('sha256', wh.secret)
      .update(payloadString)
      .digest('base64');

    const startTime = Date.now();
    let status: 'delivered' | 'failed' = 'failed';
    let statusCode = 0;
    let responseBody = '';

    try {
      const res = await fetch(wh.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-DocsSign-Signature-SHA256': hmacSignature,
          'X-DocsSign-Event': 'test-ping',
          'X-DocsSign-Delivery-Id': `del_test_${randomUUID()}`,
          'User-Agent': 'DocsSign-Connect/2.1 (Cloudflare Edge)',
        },
        body: payloadString,
        signal: AbortSignal.timeout(6000),
      });

      statusCode = res.status;
      responseBody = await res.text().catch(() => '');
      status = res.ok ? 'delivered' : 'failed';
    } catch (err: any) {
      statusCode = 504;
      responseBody = err.message || 'Connection error';
      status = 'failed';
    }

    const durationMs = Date.now() - startTime;

    const deliveryRecord = {
      id: `whd_${randomUUID()}`,
      webhookId: wh.id,
      event: 'test-ping',
      envelopeId: null,
      url: wh.url,
      status,
      statusCode,
      payload: payloadString,
      responseBody: responseBody.slice(0, 1000),
      attempts: 1,
      durationMs,
    };

    await db.insert(schema.webhookDeliveries).values(deliveryRecord);

    return {
      success: status === 'delivered',
      statusCode,
      durationMs,
      responseBody,
      delivery: deliveryRecord,
    };
  }
}
