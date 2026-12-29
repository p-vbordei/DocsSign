export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: 'admin' | 'sender' | 'signer';
  company?: string;
  jobTitle?: string;
}

export interface Envelope {
  id: string;
  title: string;
  status: 'draft' | 'sent' | 'delivered' | 'completed' | 'declined' | 'voided';
  senderId: string;
  emailSubject: string;
  emailBlurb?: string;
  signingOrder: number;
  completedAt?: string;
  voidReason?: string;
  declinedReason?: string;
  envelopeHash?: string;
  signatureLevel?: 'SES' | 'AES' | 'QES';
  createdAt: string;
  updatedAt: string;
  recipients?: Recipient[];
  documentsCount?: number;
  totalRecipients?: number;
  signedRecipients?: number;
}

export interface DocumentModel {
  id: string;
  envelopeId: string;
  name: string;
  fileSize: number;
  mimeType: string;
  pageCount: number;
  pdfBase64: string;
  signedPdfBase64?: string;
  orderIndex: number;
  createdAt: string;
}

export interface Recipient {
  id: string;
  envelopeId: string;
  name: string;
  email: string;
  role: 'signer' | 'viewer' | 'approver' | 'cc';
  status: 'waiting' | 'sent' | 'delivered' | 'signed' | 'declined';
  routingOrder: number;
  signingToken: string;
  accessCode?: string;
  authType?: 'none' | 'access_code' | 'idv' | 'kba';
  idvStatus?: 'not_required' | 'pending' | 'verified' | 'failed';
  idvData?: string;
  kbaStatus?: 'not_required' | 'pending' | 'passed' | 'failed';
  kbaData?: string;
  signatureLevel?: 'SES' | 'AES' | 'QES';
  qtspProvider?: string;
  qesCertificateInfo?: string;
  viewedAt?: string;
  signedAt?: string;
  ipAddress?: string;
  userAgent?: string;
  color?: string;
}

export interface UserSignature {
  id: string;
  userId: string;
  type: 'drawn' | 'typed' | 'uploaded';
  signatureData: string;
  initialsData?: string;
  fontFamily?: string;
  isDefault: number;
  createdAt: string;
}

export interface DocumentField {
  id: string;
  envelopeId: string;
  documentId: string;
  recipientId: string;
  type: 'signature' | 'initial' | 'date' | 'name' | 'email' | 'company' | 'title' | 'text' | 'checkbox';
  pageNumber: number;
  x: number; // percentage (0-100)
  y: number; // percentage (0-100)
  width: number;
  height: number;
  required: number;
  value?: string | null;
  label?: string;
}

export interface AuditLog {
  id: string;
  envelopeId: string;
  action: string;
  actorName: string;
  actorEmail: string;
  ipAddress: string;
  userAgent: string;
  details?: string;
  sha256Hash?: string;
  createdAt: string;
}

export interface TemplateModel {
  id: string;
  title: string;
  description: string;
  category: string;
  documentName: string;
  pdfBase64: string;
  defaultRoles: { role: string; order: number; email?: string }[];
  defaultFields: {
    type: 'signature' | 'initial' | 'date' | 'name' | 'email' | 'company' | 'title' | 'text' | 'checkbox';
    pageNumber: number;
    x: number;
    y: number;
    width: number;
    height: number;
    required: number;
    label?: string;
    recipientRole?: string;
  }[];
  usageCount: number;
  createdAt: string;
}

export interface Brand {
  id: string;
  companyName: string;
  logoUrl?: string | null;
  primaryColor: string;
  accentColor: string;
  headerBgColor: string;
  emailHeaderBg: string;
  footerText?: string | null;
  termsUrl?: string | null;
  privacyUrl?: string | null;
  isDefault: number;
}

export interface PowerForm {
  id: string;
  title: string;
  description?: string | null;
  templateId: string;
  templateTitle?: string;
  templateCategory?: string;
  senderId: string;
  isActive: number;
  maxResponses?: number | null;
  responsesCount: number;
  instructions?: string | null;
  publicUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface Webhook {
  id: string;
  name: string;
  url: string;
  secret: string;
  events: string[];
  isActive: number;
  totalDeliveries?: number;
  successDeliveries?: number;
  failedDeliveries?: number;
  lastDelivery?: WebhookDelivery | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  envelopeId?: string | null;
  url: string;
  status: 'delivered' | 'failed';
  statusCode?: number | null;
  payload: string;
  responseBody?: string | null;
  attempts: number;
  durationMs: number;
  createdAt: string;
}
