import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// 1. Users Table
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('sender'), // 'admin' | 'sender' | 'signer'
  company: text('company').default('Enterprise Corp'),
  jobTitle: text('job_title').default('Executive'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 2. Envelopes (The core DocuSign envelope container)
export const envelopes = sqliteTable('envelopes', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  status: text('status').notNull().default('draft'), // 'draft' | 'sent' | 'delivered' | 'completed' | 'declined' | 'voided'
  senderId: text('sender_id').notNull().references(() => users.id),
  emailSubject: text('email_subject').notNull(),
  emailBlurb: text('email_blurb'),
  signingOrder: integer('signing_order').notNull().default(0), // 0: parallel, 1: sequential
  expiresAt: text('expires_at'),
  completedAt: text('completed_at'),
  voidReason: text('void_reason'),
  declinedReason: text('declined_reason'),
  envelopeHash: text('envelope_hash'), // SHA-256 integrity seal
  signatureLevel: text('signature_level').notNull().default('SES'), // 'SES' | 'AES' | 'QES'
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});

// 3. Documents attached to an envelope
export const documents = sqliteTable('documents', {
  id: text('id').primaryKey(),
  envelopeId: text('envelope_id').notNull().references(() => envelopes.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  fileSize: integer('file_size').notNull().default(0),
  mimeType: text('mime_type').notNull().default('application/pdf'),
  pageCount: integer('page_count').notNull().default(1),
  storageKey: text('storage_key'), // R2 object key: envelopes/{envelopeId}/{documentId}.pdf
  signedStorageKey: text('signed_storage_key'), // R2 object key for sealed PDF
  pdfBase64: text('pdf_base64').default(''), // Base64 fallback (optional/empty in R2 mode)
  signedPdfBase64: text('signed_pdf_base64'), // Sealed final PDF with flattened signatures
  orderIndex: integer('order_index').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 4. Recipients (Signers, Viewers, CC)
export const recipients = sqliteTable('recipients', {
  id: text('id').primaryKey(),
  envelopeId: text('envelope_id').notNull().references(() => envelopes.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  role: text('role').notNull().default('signer'), // 'signer' | 'viewer' | 'approver' | 'cc'
  status: text('status').notNull().default('waiting'), // 'waiting' | 'sent' | 'delivered' | 'signed' | 'declined'
  routingOrder: integer('routing_order').notNull().default(1),
  signingToken: text('signing_token').notNull().unique(), // Secure token for magic signing link
  token: text('token'), // Compatibility alias for signingToken
  accessCode: text('access_code'), // Optional authentication PIN code
  authType: text('auth_type').notNull().default('none'), // 'none' | 'access_code' | 'idv' | 'kba'
  idvStatus: text('idv_status').default('not_required'), // 'not_required' | 'pending' | 'verified' | 'failed'
  idvData: text('idv_data'), // JSON: docType, country, docNumber, faceMatchScore, livenessPassed, verifiedAt
  kbaStatus: text('kba_status').default('not_required'), // 'not_required' | 'pending' | 'passed' | 'failed'
  kbaData: text('kba_data'), // JSON: questions, answers, passedAt
  signatureLevel: text('signature_level').notNull().default('SES'), // 'SES' | 'AES' | 'QES'
  qtspProvider: text('qtsp_provider'), // e.g. 'certSIGN', 'InfoCert', 'Namirial', 'D-Trust'
  qesCertificateInfo: text('qes_certificate_info'), // JSON: X.509 cert info, serial, issuer, TSA timestamp
  tokenExpiresAt: text('token_expires_at'),
  viewedAt: text('viewed_at'),
  signedAt: text('signed_at'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  color: text('color').default('#005CB9'), // Distinct highlight color for signer tags
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 5. Fields (Tags placed onto documents: Signature, Date, Initial, Textbox, Checkbox)
export const fields = sqliteTable('fields', {
  id: text('id').primaryKey(),
  envelopeId: text('envelope_id').notNull().references(() => envelopes.id, { onDelete: 'cascade' }),
  documentId: text('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  recipientId: text('recipient_id').notNull().references(() => recipients.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // 'signature' | 'initial' | 'date' | 'name' | 'email' | 'text' | 'checkbox'
  pageNumber: integer('page_number').notNull().default(1),
  x: real('x').notNull(), // X percentage (0-100) or pixels
  y: real('y').notNull(), // Y percentage (0-100) or pixels
  width: real('width').notNull().default(140),
  height: real('height').notNull().default(48),
  required: integer('required').notNull().default(1), // 1: true, 0: false
  value: text('value'), // Placed signature data URL or text entry
  label: text('label'),
  fontSize: integer('font_size').default(14),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 6. User Stored Signatures (Reusable profiles)
export const signatures = sqliteTable('signatures', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // 'drawn' | 'typed' | 'uploaded'
  signatureData: text('signature_data').notNull(), // Base64 data URL
  initialsData: text('initials_data'),
  fontFamily: text('font_family'), // For typed signatures
  isDefault: integer('is_default').notNull().default(1),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 7. Audit Log (Certificate of Completion & tamper-evident record)
export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey(),
  envelopeId: text('envelope_id').notNull().references(() => envelopes.id, { onDelete: 'cascade' }),
  action: text('action').notNull(), // 'envelope_created' | 'envelope_sent' | 'document_viewed' | 'field_signed' | 'envelope_completed' | 'envelope_voided'
  actorName: text('actor_name').notNull(),
  actorEmail: text('actor_email').notNull(),
  ipAddress: text('ip_address').notNull().default('127.0.0.1'),
  userAgent: text('user_agent').notNull().default('DocsSign Edge / Cloudflare'),
  details: text('details'), // JSON string
  sha256Hash: text('sha256_hash'), // Cryptographic audit seal
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 8. Templates (Pre-configured reusable workflows)
export const templates = sqliteTable('templates', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull().default('General'), // 'Legal' | 'HR' | 'Sales' | 'Finance'
  documentName: text('document_name').notNull(),
  pdfBase64: text('pdf_base64').notNull(),
  defaultRoles: text('default_roles').notNull(), // JSON: [{"role": "Signer 1", "order": 1}]
  defaultFields: text('default_fields').notNull(), // JSON: [{type, page, x, y, width, height}]
  usageCount: integer('usage_count').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 9. Webhooks (DocuSign Connect event delivery)
export const webhooks = sqliteTable('webhooks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  secret: text('secret').notNull(), // HMAC-SHA256 secret for X-DocsSign-Signature
  events: text('events').notNull(), // JSON array: ["envelope-sent", "envelope-completed", ...]
  isActive: integer('is_active').notNull().default(1), // 1: active, 0: paused
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});

// 10. Webhook Deliveries (Log & audit trail of sent webhooks)
export const webhookDeliveries = sqliteTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  webhookId: text('webhook_id').notNull().references(() => webhooks.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  envelopeId: text('envelope_id'),
  url: text('url').notNull(),
  status: text('status').notNull(), // 'delivered' | 'failed'
  statusCode: integer('status_code'),
  payload: text('payload').notNull(), // JSON body dispatched
  responseBody: text('response_body'),
  attempts: integer('attempts').notNull().default(1),
  durationMs: integer('duration_ms').default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

// 11. PowerForms (Public self-service on-demand signing links)
export const powerforms = sqliteTable('powerforms', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  templateId: text('template_id').notNull().references(() => templates.id, { onDelete: 'cascade' }),
  senderId: text('sender_id').notNull().references(() => users.id),
  isActive: integer('is_active').notNull().default(1),
  maxResponses: integer('max_responses'), // null for unlimited
  responsesCount: integer('responses_count').notNull().default(0),
  instructions: text('instructions'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});

// 12. Brands (White-labeling & customization settings)
export const brands = sqliteTable('brands', {
  id: text('id').primaryKey(),
  companyName: text('company_name').notNull().default('Enterprise Corp'),
  logoUrl: text('logo_url'),
  primaryColor: text('primary_color').notNull().default('#005CB9'),
  accentColor: text('accent_color').notNull().default('#FFC820'),
  headerBgColor: text('header_bg_color').notNull().default('#002B49'),
  emailHeaderBg: text('email_header_bg').notNull().default('#002B49'),
  footerText: text('footer_text').default('Powered by DocsSign Enterprise Secure Signature Service'),
  termsUrl: text('terms_url'),
  privacyUrl: text('privacy_url'),
  isDefault: integer('is_default').notNull().default(1),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});

// 13. Email Logs (Audit trail & dev/test fallback storage)
export const emailLogs = sqliteTable('email_logs', {
  id: text('id').primaryKey(),
  envelopeId: text('envelope_id').references(() => envelopes.id, { onDelete: 'cascade' }),
  recipient: text('recipient').notNull(),
  recipientEmail: text('recipient_email'),
  recipientName: text('recipient_name'),
  subject: text('subject').notNull(),
  templateType: text('template_type').notNull(),
  eventType: text('event_type'),
  bodyText: text('body_text'),
  bodyHtml: text('body_html'),
  hasIcs: integer('has_ics').notNull().default(0),
  hasPdf: integer('has_pdf').notNull().default(0),
  signingUrl: text('signing_url'),
  status: text('status').notNull().default('sent'), // 'sent' | 'logged' | 'failed'
  messageId: text('message_id'),
  errorMessage: text('error_message'),
  sentAt: text('sent_at').notNull().default(sql`(datetime('now'))`),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
});

