import { Database } from 'bun:sqlite';
import { getLocalSqliteDatabase } from './index';
import { PdfService } from '../services/pdf';

export async function initDatabase(db: Database = getLocalSqliteDatabase()) {
  if (!(db as any)._enhancedQuery) {
    (db as any)._enhancedQuery = true;
    const origQuery = db.query.bind(db);
    (db as any).query = function (sql: string, ...queryArgs: any[]) {
      const stmt = origQuery(sql);
      const origGet = stmt.get.bind(stmt);
      const origAll = stmt.all.bind(stmt);

      stmt.get = function (...getArgs: any[]) {
        const argsToUse = getArgs.length > 0 ? getArgs : (queryArgs.length > 0 ? (Array.isArray(queryArgs[0]) ? queryArgs[0] : queryArgs) : []);
        const result = origGet(...argsToUse);
        if (result && typeof result === 'object') {
          if ('signing_token' in result && !('token' in result)) {
            (result as any).token = (result as any).signing_token;
          }
          if ('envelope_id' in result && !('envelopeId' in result)) {
            (result as any).envelopeId = (result as any).envelope_id;
          }
        }
        return result;
      };

      stmt.all = function (...allArgs: any[]) {
        const argsToUse = allArgs.length > 0 ? allArgs : (queryArgs.length > 0 ? (Array.isArray(queryArgs[0]) ? queryArgs[0] : queryArgs) : []);
        const results = origAll(...argsToUse);
        if (Array.isArray(results)) {
          for (const row of results) {
            if (row && typeof row === 'object') {
              if ('signing_token' in row && !('token' in row)) {
                (row as any).token = (row as any).signing_token;
              }
              if ('envelope_id' in row && !('envelopeId' in row)) {
                (row as any).envelopeId = (row as any).envelope_id;
              }
            }
          }
        }
        return results;
      };

      return stmt;
    };
  }

  // 1. Users
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      avatar_url TEXT,
      role TEXT NOT NULL DEFAULT 'sender',
      company TEXT DEFAULT 'Enterprise Corp',
      job_title TEXT DEFAULT 'Executive',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 2. Envelopes
  db.run(`
    CREATE TABLE IF NOT EXISTS envelopes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      sender_id TEXT NOT NULL REFERENCES users(id),
      email_subject TEXT NOT NULL,
      email_blurb TEXT,
      signing_order INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      completed_at TEXT,
      void_reason TEXT,
      declined_reason TEXT,
      envelope_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  try { db.run('ALTER TABLE envelopes ADD COLUMN declined_reason TEXT;'); } catch {}

  // 3. Documents
  db.run(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      page_count INTEGER NOT NULL DEFAULT 1,
      storage_key TEXT,
      signed_storage_key TEXT,
      pdf_base64 TEXT DEFAULT '',
      signed_pdf_base64 TEXT,
      order_index INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  try { db.run('ALTER TABLE documents ADD COLUMN storage_key TEXT;'); } catch {}
  try { db.run('ALTER TABLE documents ADD COLUMN signed_storage_key TEXT;'); } catch {}

  // 4. Recipients
  db.run(`
    CREATE TABLE IF NOT EXISTS recipients (
      id TEXT PRIMARY KEY,
      envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'signer',
      status TEXT NOT NULL DEFAULT 'waiting',
      routing_order INTEGER NOT NULL DEFAULT 1,
      signing_token TEXT NOT NULL UNIQUE,
      token TEXT,
      access_code TEXT,
      auth_type TEXT NOT NULL DEFAULT 'none',
      idv_status TEXT DEFAULT 'not_required',
      idv_data TEXT,
      kba_status TEXT DEFAULT 'not_required',
      kba_data TEXT,
      signature_level TEXT NOT NULL DEFAULT 'SES',
      qtsp_provider TEXT,
      qes_certificate_info TEXT,
      token_expires_at TEXT,
      viewed_at TEXT,
      signed_at TEXT,
      ip_address TEXT,
      user_agent TEXT,
      color TEXT DEFAULT '#005CB9',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  try { db.run('ALTER TABLE recipients ADD COLUMN token TEXT;'); } catch {}
  try { db.run('UPDATE recipients SET token = signing_token WHERE token IS NULL;'); } catch {}
  try { db.run('ALTER TABLE recipients ADD COLUMN access_code TEXT;'); } catch {}
  try { db.run("ALTER TABLE envelopes ADD COLUMN signature_level TEXT DEFAULT 'SES';"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN auth_type TEXT DEFAULT 'none';"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN idv_status TEXT DEFAULT 'not_required';"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN idv_data TEXT;"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN kba_status TEXT DEFAULT 'not_required';"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN kba_data TEXT;"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN signature_level TEXT DEFAULT 'SES';"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN qtsp_provider TEXT;"); } catch {}
  try { db.run("ALTER TABLE recipients ADD COLUMN qes_certificate_info TEXT;"); } catch {}

  // 5. Fields
  db.run(`
    CREATE TABLE IF NOT EXISTS fields (
      id TEXT PRIMARY KEY,
      envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES recipients(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      x REAL NOT NULL,
      y REAL NOT NULL,
      width REAL NOT NULL DEFAULT 140,
      height REAL NOT NULL DEFAULT 48,
      required INTEGER NOT NULL DEFAULT 1,
      value TEXT,
      label TEXT,
      font_size INTEGER DEFAULT 14,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 6. Signatures
  db.run(`
    CREATE TABLE IF NOT EXISTS signatures (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      signature_data TEXT NOT NULL,
      initials_data TEXT,
      font_family TEXT,
      is_default INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 7. Audit Logs
  db.run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '127.0.0.1',
      user_agent TEXT NOT NULL DEFAULT 'DocsSign Edge / Cloudflare',
      details TEXT,
      sha256_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 8. Templates
  db.run(`
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      document_name TEXT NOT NULL,
      pdf_base64 TEXT NOT NULL,
      default_roles TEXT NOT NULL,
      default_fields TEXT NOT NULL,
      usage_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 9. Webhooks (DocuSign Connect)
  db.run(`
    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      secret TEXT NOT NULL,
      events TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 10. Webhook Deliveries
  db.run(`
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
      event TEXT NOT NULL,
      envelope_id TEXT,
      url TEXT NOT NULL,
      status TEXT NOT NULL,
      status_code INTEGER,
      payload TEXT NOT NULL,
      response_body TEXT,
      attempts INTEGER NOT NULL DEFAULT 1,
      duration_ms INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 11. PowerForms
  db.run(`
    CREATE TABLE IF NOT EXISTS powerforms (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      max_responses INTEGER,
      responses_count INTEGER NOT NULL DEFAULT 0,
      instructions TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 12. Brands (White-labeling)
  db.run(`
    CREATE TABLE IF NOT EXISTS brands (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL DEFAULT 'Enterprise Corp',
      logo_url TEXT,
      primary_color TEXT NOT NULL DEFAULT '#005CB9',
      accent_color TEXT NOT NULL DEFAULT '#FFC820',
      header_bg_color TEXT NOT NULL DEFAULT '#002B49',
      email_header_bg TEXT NOT NULL DEFAULT '#002B49',
      footer_text TEXT DEFAULT 'Powered by DocsSign Enterprise Secure Signature Service',
      terms_url TEXT,
      privacy_url TEXT,
      is_default INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // 13. Email Logs
  db.run(`
    CREATE TABLE IF NOT EXISTS email_logs (
      id TEXT PRIMARY KEY,
      envelope_id TEXT REFERENCES envelopes(id) ON DELETE CASCADE,
      recipient TEXT NOT NULL,
      recipient_email TEXT,
      recipient_name TEXT,
      subject TEXT NOT NULL,
      template_type TEXT NOT NULL,
      event_type TEXT,
      body_text TEXT,
      body_html TEXT,
      has_ics INTEGER NOT NULL DEFAULT 0,
      has_pdf INTEGER NOT NULL DEFAULT 0,
      signing_url TEXT,
      status TEXT NOT NULL DEFAULT 'sent',
      message_id TEXT,
      error_message TEXT,
      sent_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  try { db.run('ALTER TABLE email_logs ADD COLUMN recipient_email TEXT;'); } catch {}
  try { db.run('ALTER TABLE email_logs ADD COLUMN event_type TEXT;'); } catch {}
  try { db.run('ALTER TABLE email_logs ADD COLUMN has_ics INTEGER NOT NULL DEFAULT 0;'); } catch {}
  try { db.run('ALTER TABLE email_logs ADD COLUMN has_pdf INTEGER NOT NULL DEFAULT 0;'); } catch {}
  try { db.run('ALTER TABLE email_logs ADD COLUMN signing_url TEXT;'); } catch {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_email_logs_envelope_id ON email_logs(envelope_id);'); } catch {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_email_logs_recipient ON email_logs(recipient);'); } catch {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_email_logs_recipient_email ON email_logs(recipient_email);'); } catch {}

  // Seed sample data if empty

  const userCheck = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (userCheck.count === 0) {
    await seedInitialData(db);
  }

  // Ensure default brand exists
  const brandCheck = db.prepare('SELECT COUNT(*) as count FROM brands').get() as { count: number };
  if (brandCheck.count === 0) {
    db.run(`
      INSERT INTO brands (id, company_name, logo_url, primary_color, accent_color, header_bg_color, email_header_bg, footer_text, is_default)
      VALUES ('brd_default', 'DocsSign Enterprise', '', '#005CB9', '#FFC820', '#002B49', '#002B49', 'Powered by DocsSign Enterprise Secure Signature Service', 1);
    `);
  }

  // Ensure sample PowerForm exists
  const pwfCheck = db.prepare('SELECT COUNT(*) as count FROM powerforms').get() as { count: number };
  if (pwfCheck.count === 0) {
    db.run(`
      INSERT INTO powerforms (id, title, description, template_id, sender_id, is_active, max_responses, responses_count, instructions)
      VALUES ('pwf_visitor_nda', 'Visitor & Contractor NDA', 'Self-service on-demand mutual non-disclosure agreement for visitors and on-site contractors.', 'tpl_nda', 'usr_vlad', 1, 500, 14, 'Please provide your full legal name and work email address to sign the on-site mutual non-disclosure agreement before entering our facilities.');
    `);
  }

  // Ensure sample Webhook exists
  const whkCheck = db.prepare('SELECT COUNT(*) as count FROM webhooks').get() as { count: number };
  if (whkCheck.count === 0) {
    db.run(`
      INSERT INTO webhooks (id, name, url, secret, events, is_active)
      VALUES ('whk_salesforce', 'Salesforce CRM Auto-Sync', 'https://api.salesforce.example.com/services/docssign/connect', 'whsec_salesforce_prod_sig_key_9921', '["envelope-completed", "envelope-declined", "envelope-voided"]', 1);
    `);
  }
}

export async function seedInitialData(db: Database) {
  // 1. Seed Users
  db.run(`
    INSERT INTO users (id, name, email, avatar_url, role, company, job_title) VALUES
      ('usr_vlad', 'Vlad Bordei', 'vlad.bordei@docssign.io', 'https://avatar.vercel.sh/vlad', 'admin', 'DocsSign Enterprise', 'Director Executiv'),
      ('usr_elena', 'Elena Popescu', 'elena.popescu@enterprise.ro', 'https://avatar.vercel.sh/elena', 'sender', 'Enterprise Ops', 'Operations Lead'),
      ('usr_ana', 'Ana Ionescu', 'ana.ionescu@clientcorp.com', 'https://avatar.vercel.sh/ana', 'signer', 'Client Corp', 'General Counsel');
  `);

  // 2. Generate PDF Templates
  const ndaPdf = await PdfService.createSampleDocument(
    'Mutual Non-Disclosure & Confidentiality Agreement',
    [
      'This Mutual Non-Disclosure Agreement (the "Agreement") is entered into by and between the parties identified below for the purpose of preventing the unauthorized disclosure of Confidential Information.',
      '1. Confidential Information includes all proprietary technical, financial, operational, and commercial data disclosed by either Party.',
      '2. Duty of Care: Each receiving party agrees to protect the Confidential Information using the highest degree of security, but no less than reasonable diligence.',
      '3. Term: This Agreement and the confidentiality obligations hereunder shall remain in effect for three (3) years following disclosure.',
      '4. Governing Law: This Agreement shall be governed by and construed in accordance with standard international commercial practice and applicable laws.'
    ],
    [
      { role: 'Disclosing Party', name: 'Vlad Bordei' },
      { role: 'Receiving Party', name: 'Elena Popescu' }
    ]
  );

  const msaPdf = await PdfService.createSampleDocument(
    'Master Services & Cloud Implementation Agreement',
    [
      'This Master Services Agreement ("MSA") governs the delivery of Cloud Native Architecture, Edge Services deployment, and Enterprise Software Consulting.',
      '1. Scope of Work: Provider shall deliver architecture blueprints, edge node configurations, and production software as detailed in associated Statements of Work.',
      '2. Service Level Agreement: Provider guarantees 99.95% uptime availability on Cloudflare Edge deployed serverless instances.',
      '3. Intellectual Property: All custom code, schemas, and deliverables created under this agreement shall vest exclusively in the Client upon full payment.',
      '4. Payment Terms: Invoices are payable Net-30 via standard wire transfer or automated ACH.'
    ],
    [
      { role: 'Service Provider', name: 'Vlad Bordei' },
      { role: 'Client Representative', name: 'Ana Ionescu' }
    ]
  );

  const offerPdf = await PdfService.createSampleDocument(
    'Executive Employment & Stock Option Agreement',
    [
      'We are pleased to offer you the position of Senior Principal Edge Systems Architect with our Enterprise Operations team.',
      '1. Position & Duties: You will lead edge-native architecture, distributed SQLite deployments, and high-performance serverless services.',
      '2. Compensation: Base annual compensation of €145,000 gross, payable monthly, plus standard executive health and wellness benefits.',
      '3. Incentive Stock Options: Subject to Board approval, you will be granted 25,000 ISO options vesting over 48 months with a 1-year cliff.',
      '4. At-Will Employment & Start Date: Your scheduled starting date will be the first working Monday following counter-signature.'
    ],
    [
      { role: 'Hiring Manager', name: 'Vlad Bordei' },
      { role: 'Candidate', name: 'Elena Popescu' }
    ]
  );

  // 3. Seed Templates
  db.run(`
    INSERT INTO templates (id, title, description, category, document_name, pdf_base64, default_roles, default_fields, usage_count) VALUES
      (
        'tpl_nda',
        'Standard Mutual NDA',
        'Bilateral non-disclosure agreement for sharing proprietary commercial and technical trade secrets.',
        'Legal',
        'Mutual_NDA_Standard.pdf',
        ?,
        ?,
        ?,
        14
      ),
      (
        'tpl_msa',
        'Master Services Agreement (MSA)',
        'Comprehensive enterprise services contract with SLA, IP assignment, and liability limits.',
        'Sales',
        'Enterprise_MSA_Contract.pdf',
        ?,
        ?,
        ?,
        8
      ),
      (
        'tpl_offer',
        'Executive Employment Offer Letter',
        'Standard candidate offer letter with compensation, stock option grant, and start date acknowledgment.',
        'HR',
        'Executive_Offer_Letter.pdf',
        ?,
        ?,
        ?,
        21
      );
  `, [
    ndaPdf,
    JSON.stringify([
      { role: 'Disclosing Party', order: 1, email: 'vlad.bordei@docssign.io' },
      { role: 'Receiving Party', order: 2, email: '' }
    ]),
    JSON.stringify([
      { type: 'signature', pageNumber: 1, x: 50, y: 72, width: 140, height: 48, label: 'Sign Here', required: 1, recipientRole: 'Disclosing Party' },
      { type: 'date', pageNumber: 1, x: 50, y: 81, width: 120, height: 28, label: 'Date', required: 1, recipientRole: 'Disclosing Party' },
      { type: 'signature', pageNumber: 1, x: 55, y: 72, width: 140, height: 48, label: 'Sign Here', required: 1, recipientRole: 'Receiving Party' },
      { type: 'date', pageNumber: 1, x: 55, y: 81, width: 120, height: 28, label: 'Date', required: 1, recipientRole: 'Receiving Party' }
    ]),
    msaPdf,
    JSON.stringify([
      { role: 'Service Provider', order: 1, email: 'vlad.bordei@docssign.io' },
      { role: 'Client Representative', order: 2, email: '' }
    ]),
    JSON.stringify([
      { type: 'signature', pageNumber: 1, x: 50, y: 72, width: 140, height: 48, label: 'Provider Sign', required: 1, recipientRole: 'Service Provider' },
      { type: 'signature', pageNumber: 1, x: 55, y: 72, width: 140, height: 48, label: 'Client Sign', required: 1, recipientRole: 'Client Representative' }
    ]),
    offerPdf,
    JSON.stringify([
      { role: 'Hiring Manager', order: 1, email: 'vlad.bordei@docssign.io' },
      { role: 'Candidate', order: 2, email: '' }
    ]),
    JSON.stringify([
      { type: 'signature', pageNumber: 1, x: 55, y: 72, width: 140, height: 48, label: 'Candidate Signature', required: 1, recipientRole: 'Candidate' },
      { type: 'date', pageNumber: 1, x: 55, y: 81, width: 120, height: 28, label: 'Acceptance Date', required: 1, recipientRole: 'Candidate' }
    ])
  ]);

  // 4. Seed an Active Envelope waiting for signature
  const envWaitingId = 'env_active_01';
  db.run(`
    INSERT INTO envelopes (id, title, status, sender_id, email_subject, email_blurb, signing_order, created_at, updated_at) VALUES
      (
        '${envWaitingId}',
        'Strategic Advisory & Cloud Mutual NDA',
        'sent',
        'usr_vlad',
        'Please review and sign: Strategic Advisory & Cloud Mutual NDA',
        'Elena, please find attached the mutual non-disclosure agreement for our upcoming Q4 infrastructure rollout.',
        0,
        datetime('now', '-2 hours'),
        datetime('now', '-2 hours')
      );
  `);

  db.run(`
    INSERT INTO documents (id, envelope_id, name, file_size, page_count, storage_key, pdf_base64) VALUES
      (
        'doc_active_01',
        '${envWaitingId}',
        'Strategic_Advisory_NDA.pdf',
        42500,
        1,
        'envelopes/${envWaitingId}/doc_active_01.pdf',
        ?
      );
  `, [ndaPdf]);

  const tokenElena = 'sign_tok_elena_demo2026';
  db.run(`
    INSERT INTO recipients (id, envelope_id, name, email, role, status, routing_order, signing_token, token_expires_at, color) VALUES
      ('rec_vlad_01', '${envWaitingId}', 'Vlad Bordei', 'vlad.bordei@docssign.io', 'signer', 'signed', 1, 'sign_tok_vlad_done', datetime('now', '+7 days'), '#005CB9'),
      ('rec_elena_01', '${envWaitingId}', 'Elena Popescu', 'elena.popescu@enterprise.ro', 'signer', 'delivered', 2, '${tokenElena}', datetime('now', '+7 days'), '#D9381E');
  `);

  // Sender Vlad has already signed
  db.run(`
    UPDATE recipients SET signed_at = datetime('now', '-1 hour'), ip_address = '192.0.2.42' WHERE id = 'rec_vlad_01';
  `);

  // Place Fields
  db.run(`
    INSERT INTO fields (id, envelope_id, document_id, recipient_id, type, page_number, x, y, width, height, required, value, label) VALUES
      ('fld_01', '${envWaitingId}', 'doc_active_01', 'rec_vlad_01', 'signature', 1, 10, 72, 140, 48, 1, 'Vlad Bordei', 'Sign Here'),
      ('fld_02', '${envWaitingId}', 'doc_active_01', 'rec_vlad_01', 'date', 1, 10, 81, 120, 24, 1, '2026-10-01', 'Date Signed'),
      ('fld_03', '${envWaitingId}', 'doc_active_01', 'rec_elena_01', 'signature', 1, 55, 72, 140, 48, 1, NULL, 'Sign Here'),
      ('fld_04', '${envWaitingId}', 'doc_active_01', 'rec_elena_01', 'date', 1, 55, 81, 120, 24, 1, NULL, 'Date Signed');
  `);

  // Audit Log
  db.run(`
    INSERT INTO audit_logs (id, envelope_id, action, actor_name, actor_email, ip_address, user_agent, details, sha256_hash) VALUES
      ('aud_01', '${envWaitingId}', 'envelope_created', 'Vlad Bordei', 'vlad.bordei@docssign.io', '192.0.2.42', 'Chrome Mac / DocsSign', 'Created envelope with 1 document', 'd8e8fca2dc56a9117b889a712c98234a5d89e'),
      ('aud_02', '${envWaitingId}', 'envelope_sent', 'Vlad Bordei', 'vlad.bordei@docssign.io', '192.0.2.42', 'Chrome Mac / DocsSign', 'Sent invitations to 2 recipients', 'e3b0c44298fc1c149afbf4c8996fb92427ae4'),
      ('aud_03', '${envWaitingId}', 'field_signed', 'Vlad Bordei', 'vlad.bordei@docssign.io', '192.0.2.42', 'Chrome Mac / DocsSign', 'Completed signature tag #fld_01', 'f4523a9b1c7823e44a98bce12356781290ab');
  `);

  // 5. Seed a Completed Envelope (with sealed PDF and certificate)
  const envCompId = 'env_completed_01';
  db.run(`
    INSERT INTO envelopes (id, title, status, sender_id, email_subject, email_blurb, completed_at, envelope_hash, created_at, updated_at) VALUES
      (
        '${envCompId}',
        'Executive Employment Agreement - Vlad Bordei',
        'completed',
        'usr_vlad',
        'Executed: Executive Employment Agreement',
        'Both parties have executed the agreement. Your sealed copy is ready.',
        datetime('now', '-1 day'),
        'e8b918f67341e982c7a109bd34ef5612ac98b123456789abcdef0123456789ab',
        datetime('now', '-2 days'),
        datetime('now', '-1 day')
      );
  `);

  // Stamped Completed PDF
  const sealedPdf = await PdfService.stampDocument(
    offerPdf,
    [
      { type: 'signature', pageNumber: 1, x: 10, y: 72, width: 140, height: 48, value: 'Vlad Bordei', signerName: 'Vlad Bordei' },
      { type: 'date', pageNumber: 1, x: 10, y: 81, width: 120, height: 24, value: '2026-09-30' },
      { type: 'signature', pageNumber: 1, x: 55, y: 72, width: 140, height: 48, value: 'Elena Popescu', signerName: 'Elena Popescu' },
      { type: 'date', pageNumber: 1, x: 55, y: 81, width: 120, height: 24, value: '2026-09-30' }
    ],
    {
      envelopeId: envCompId,
      title: 'Executive Employment Agreement - Vlad Bordei',
      completedAt: 'September 30, 2026 16:42:10 UTC',
      signers: [
        { name: 'Vlad Bordei', email: 'vlad.bordei@docssign.io', signedAt: '2026-09-30 14:12:00 UTC', ip: '192.0.2.42' },
        { name: 'Elena Popescu', email: 'elena.popescu@enterprise.ro', signedAt: '2026-09-30 16:42:10 UTC', ip: '198.51.100.91' }
      ]
    }
  );

  db.run(`
    INSERT INTO documents (id, envelope_id, name, file_size, page_count, storage_key, signed_storage_key, pdf_base64, signed_pdf_base64) VALUES
      (
        'doc_comp_01',
        '${envCompId}',
        'Executed_Executive_Agreement.pdf',
        78900,
        2,
        'envelopes/${envCompId}/doc_comp_01.pdf',
        'envelopes/${envCompId}/doc_comp_01_signed.pdf',
        ?,
        ?
      );
  `, [offerPdf, sealedPdf]);

  db.run(`
    INSERT INTO recipients (id, envelope_id, name, email, role, status, signing_token, signed_at, ip_address) VALUES
      ('rec_comp_vlad', '${envCompId}', 'Vlad Bordei', 'vlad.bordei@docssign.io', 'signer', 'signed', 'tok_vlad_comp', datetime('now', '-2 days'), '192.0.2.42'),
      ('rec_comp_elena', '${envCompId}', 'Elena Popescu', 'elena.popescu@enterprise.ro', 'signer', 'signed', 'tok_elena_comp', datetime('now', '-1 day'), '198.51.100.91');
  `);

  db.run(`
    INSERT INTO audit_logs (id, envelope_id, action, actor_name, actor_email, ip_address, user_agent, details, sha256_hash) VALUES
      ('aud_c01', '${envCompId}', 'envelope_created', 'Vlad Bordei', 'vlad.bordei@docssign.io', '192.0.2.42', 'Edge Browser', 'Envelope created from template', '9988aabbccdd'),
      ('aud_c02', '${envCompId}', 'field_signed', 'Vlad Bordei', 'vlad.bordei@docssign.io', '192.0.2.42', 'Edge Browser', 'Vlad Bordei executed document', '112233445566'),
      ('aud_c03', '${envCompId}', 'document_viewed', 'Elena Popescu', 'elena.popescu@enterprise.ro', '198.51.100.91', 'Mobile Safari iOS', 'Recipient opened envelope', '77889900aabb'),
      ('aud_c04', '${envCompId}', 'field_signed', 'Elena Popescu', 'elena.popescu@enterprise.ro', '198.51.100.91', 'Mobile Safari iOS', 'Elena Popescu executed document', 'ccddeeff0011'),
      ('aud_c05', '${envCompId}', 'envelope_completed', 'DocsSign Seal Service', 'system@docssign.io', 'Cloudflare Edge OTP-01', 'DocsSign Tamper Seal Engine', 'Cryptographic hash generated and attached with Certificate of Completion', 'e8b918f67341e982c7a109bd34ef5612ac98b123456789abcdef0123456789ab');
  `);
}
