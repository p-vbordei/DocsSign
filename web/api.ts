import type { Envelope, TemplateModel, User, DocumentField, Recipient, DocumentModel, AuditLog, Brand, PowerForm, Webhook, WebhookDelivery } from './types';

const API_BASE = '/api';

export function getStoredUserId(): string {
  return localStorage.getItem('docssign_user_id') || 'usr_vlad';
}

export function setStoredUserId(id: string): void {
  localStorage.setItem('docssign_user_id', id);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('x-user-id', getStoredUserId());
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const errorData = (await res.json().catch(() => ({ error: res.statusText }))) as any;
    throw new Error(errorData.error || errorData.message || `Request failed (${res.status})`);
  }

  return res.json() as Promise<T>;
}

export const api = {
  // Current user & switch user
  getMe: () => request<User>('/me'),
  getUsers: () => request<User[]>('/users'),

  // Envelopes
  getEnvelopes: (status?: string, search?: string) => {
    const params = new URLSearchParams();
    if (status && status !== 'all') params.set('status', status);
    if (search) params.set('search', search);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ metrics: Record<string, number>; envelopes: Envelope[] }>(`/envelopes${qs}`);
  },

  getEnvelope: (id: string) =>
    request<{
      envelope: Envelope;
      documents: DocumentModel[];
      recipients: Recipient[];
      fields: DocumentField[];
      auditLogs: AuditLog[];
    }>(`/envelopes/${id}`),

  createEnvelope: (data: {
    title: string;
    emailSubject: string;
    emailBlurb?: string;
    documentName: string;
    pdfBase64: string;
    signingOrder?: number;
    signatureLevel?: 'SES' | 'AES' | 'QES';
    recipients: {
      name: string;
      email: string;
      role?: string;
      routingOrder?: number;
      accessCode?: string;
      authType?: 'none' | 'access_code' | 'idv' | 'kba';
      signatureLevel?: 'SES' | 'AES' | 'QES';
      qtspProvider?: string;
      color?: string;
    }[];
    fields: {
      recipientIndex: number;
      type: string;
      pageNumber: number;
      x: number;
      y: number;
      width?: number;
      height?: number;
      required?: number;
      label?: string;
    }[];
    sendImmediately?: boolean;
  }) =>
    request<{
      success: boolean;
      envelopeId: string;
      status: string;
      recipients: { name: string; email: string; signingUrl: string; signingToken: string }[];
    }>('/envelopes', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  sendDraftEnvelope: (id: string) =>
    request<{ success: boolean; status: string }>(`/envelopes/${id}/send`, { method: 'POST' }),

  voidEnvelope: (id: string, reason: string) =>
    request<{ success: boolean; status: string }>(`/envelopes/${id}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // Signing Ceremony
  getSigningCeremony: (token: string) =>
    request<{
      recipient: Recipient;
      envelope: Envelope;
      document: DocumentModel;
      recipients: Recipient[];
      fields: DocumentField[];
    }>(`/sign/${token}`),

  submitSigningCeremony: (token: string, fieldValues: Record<string, string>, signatureData?: string) =>
    request<{
      success: boolean;
      recipientStatus: string;
      envelopeCompleted: boolean;
      signedAt: string;
    }>(`/sign/${token}/submit`, {
      method: 'POST',
      body: JSON.stringify({ fieldValues, signatureData }),
    }),

  // Templates
  getTemplates: () => request<TemplateModel[]>('/templates'),
  useTemplate: (templateId: string, options?: { title?: string; recipientEmails?: Record<string, string> }) =>
    request<{
      success: boolean;
      envelopeId: string;
      title: string;
      recipients: { name: string; email: string; role: string; signingUrl: string; signingToken: string }[];
    }>(`/templates/${templateId}/use`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  // Download PDF
  getDownloadUrl: (envelopeId: string) => `${API_BASE}/envelopes/${envelopeId}/download`,
  getCertificateUrl: (envelopeId: string) => `${API_BASE}/envelopes/${envelopeId}/certificate`,

  // Actions
  remindSigners: (envelopeId: string) =>
    request<{ success: boolean; remindedCount: number }>(`/envelopes/${envelopeId}/remind`, {
      method: 'POST',
    }),

  declineSigning: (token: string, reason: string) =>
    request<{ success: boolean; status: string }>(`/sign/${token}/decline`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  verifyAccessCode: (token: string, code: string) =>
    request<{ success: boolean; error?: string }>(`/sign/${token}/verify-code`, {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  // DocuSign ID Verification (IDV)
  verifyIdv: (token: string, data: {
    docType: 'passport' | 'id_card' | 'drivers_license';
    country: string;
    docNumber: string;
    frontImageBase64?: string;
    selfieImageBase64?: string;
    livenessPassed?: boolean;
  }) =>
    request<{ success: boolean; idvStatus: string; faceMatchScore: number; verifiedAt: string }>(
      `/sign/${token}/idv/verify`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    ),

  // Knowledge-Based Authentication (KBA)
  getKbaQuestions: (token: string) =>
    request<{
      recipientName: string;
      timeLimitSeconds: number;
      questions: { id: string; prompt: string; options: string[] }[];
    }>(`/sign/${token}/kba/questions`),

  verifyKba: (token: string, ssnOrCnpLast4: string, answers: Record<string, number>) =>
    request<{ success: boolean; kbaStatus: string; score: string }>(`/sign/${token}/kba/verify`, {
      method: 'POST',
      body: JSON.stringify({ ssnOrCnpLast4, answers }),
    }),

  // Qualified Electronic Signatures (QES via CSC API)
  getCscProviders: () =>
    request<{
      id: string;
      name: string;
      country: string;
      eidasQualified: boolean;
      standard: string;
      description: string;
      badgeColor: string;
    }[]>('/csc/providers'),

  requestCscOtp: (token: string, qtspProvider: string) =>
    request<{
      success: boolean;
      challengeId: string;
      qtspProvider: string;
      message: string;
      sampleOtp?: string;
    }>(`/sign/${token}/csc/request-otp`, {
      method: 'POST',
      body: JSON.stringify({ qtspProvider }),
    }),

  authorizeCsc: (token: string, challengeId: string, otp: string, qtspProvider: string) =>
    request<{
      success: boolean;
      signatureLevel: string;
      qtspProvider: string;
      certificate: any;
    }>(`/sign/${token}/csc/authorize`, {
      method: 'POST',
      body: JSON.stringify({ challengeId, otp, qtspProvider }),
    }),

  // Signatures Profile
  getSignatures: () => request<any[]>('/signatures'),
  saveSignature: (data: { type: string; signatureData: string; initialsData?: string; fontFamily?: string }) =>
    request<{ success: boolean; signatureId: string }>('/signatures', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Branding & White-labeling
  getBrand: () => request<Brand>('/brand'),
  updateBrand: (data: Partial<Brand>) =>
    request<{ success: boolean; brand: Brand }>('/brand', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  resetBrand: () => request<{ success: boolean; message: string }>('/brand/reset', { method: 'POST' }),

  // PowerForms (Public Self-Service Links)
  getPowerForms: () => request<PowerForm[]>('/powerforms'),
  getPowerForm: (id: string) => request<PowerForm & { template: any }>('/powerforms/' + id),
  createPowerForm: (data: {
    title: string;
    description?: string;
    templateId: string;
    maxResponses?: number | null;
    instructions?: string;
  }) =>
    request<{ success: boolean; powerformId: string; publicUrl: string }>('/powerforms', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updatePowerForm: (id: string, data: Partial<PowerForm>) =>
    request<{ success: boolean }>('/powerforms/' + id, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deletePowerForm: (id: string) =>
    request<{ success: boolean }>('/powerforms/' + id, {
      method: 'DELETE',
    }),
  getPublicPowerForm: (id: string) =>
    request<{ powerform: any; template: any; brand: Brand }>('/powerforms/public/' + id),
  submitPublicPowerForm: (id: string, data: { signerName: string; signerEmail: string }) =>
    request<{ success: boolean; envelopeId: string; signingToken: string; signingUrl: string }>(
      '/powerforms/public/' + id + '/submit',
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    ),

  // Webhooks (DocuSign Connect)
  getWebhooks: () => request<Webhook[]>('/webhooks'),
  getWebhook: (id: string) => request<Webhook & { deliveries: WebhookDelivery[] }>('/webhooks/' + id),
  createWebhook: (data: { name: string; url: string; events: string[]; secret?: string }) =>
    request<{ success: boolean; webhookId: string; secret: string }>('/webhooks', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateWebhook: (id: string, data: Partial<Webhook>) =>
    request<{ success: boolean }>('/webhooks/' + id, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteWebhook: (id: string) =>
    request<{ success: boolean }>('/webhooks/' + id, {
      method: 'DELETE',
    }),
  testWebhook: (id: string) =>
    request<{ success: boolean; statusCode: number; durationMs: number; responseBody: string }>(
      '/webhooks/' + id + '/test',
      {
        method: 'POST',
      }
    ),
  getWebhookDeliveries: (id: string) =>
    request<WebhookDelivery[]>('/webhooks/' + id + '/deliveries'),
};
