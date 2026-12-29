# DocsSign — Cloudflare Edge Electronic Signature Platform

An open-source, full-stack **electronic signature platform** built natively for **Cloudflare Workers**, **D1 (SQLite)**, and **R2 Object Storage**, using **TypeScript**, **Hono**, **Drizzle ORM**, **Zod**, **React 19**, **Tailwind CSS**, and **`pdf-lib`**.

---

## Key Capabilities

- **Envelope Lifecycle & Dashboard:** Create, send, track, void, and decline envelopes with status filtering (`In Progress`, `Completed`, `Declined`, `Voided`, `Draft`) and summary cards.
- **Interactive Signing Ceremony (`/sign/:token`):** Magic-token signing links, PIN/access-code protection, sequential routing enforcement, guiding `START / NEXT` tabs, signature adoption modal (draw/type/upload), and decline-with-reason audit capture.
- **PDF Execution & Sealing (`pdf-lib`):** Places signatures and metadata directly onto PDF coordinates, generates a **Certificate of Completion**, and verifies payload integrity via SHA-256.
- **Cloudflare R2 Binary Storage:** Streams executed PDFs and certificates from R2 with automatic in-memory/local fallback for offline testing.
- **Edge-Native Email & Calendar:** Direct SMTP transport over `cloudflare:sockets` with D1 delivery logs, plus zero-dependency **RFC 5545** `.ics` calendar deadline invitations.
- **HMAC-Signed Webhooks & PowerForms:** Outbound event webhooks signed with HMAC, reusable templates, self-service public PowerForms, and configurable white-label branding.
- **Identity Verification Flows (Reference Adapters):** Includes end-to-end UI and API flows for **IDV**, **KBA**, and **eIDAS QES/CSC**. These are implemented as reference adapters / simulators designed to be wired to a commercial Qualified Trust Service Provider (QTSP) in production.

## Architecture

| Layer | Technology | Role |
|---|---|---|
| **API & Edge Runtime** | Cloudflare Workers + Hono + Zod | REST API, signing ceremony, webhooks, static asset serving |
| **Database** | Cloudflare D1 (SQLite) + Drizzle ORM | Envelopes, recipients, fields, audit ledger, templates, email logs |
| **Object Storage** | Cloudflare R2 | Original PDFs, executed sealed PDFs, completion certificates |
| **PDF Engine** | `pdf-lib` | Signature placement, sealing, Certificate of Completion |
| **Email & Calendar** | `cloudflare:sockets` SMTP + RFC 5545 | Notifications, audit logging, `.ics` signing deadline invites |
| **Frontend** | React 19 + Vite + Tailwind CSS | Dashboard, envelope wizard, interactive signing ceremony |

## Quick Start

```bash
bun install
bun test          # 304 offline tests (PDF, R2 storage, SMTP, calendar, routes, security)
bun run build     # Vite production build + tsc --noEmit
```

### Local Development & Deployment (Wrangler)

1. Replace the placeholder `database_id` in `wrangler.toml` with your own Cloudflare D1 database ID and configure the `DOCUMENTS_BUCKET` R2 bucket.
2. Apply migrations locally:
   ```bash
   bun run db:migrate:local
   ```
3. Run the Worker locally or deploy:
   ```bash
   bun run worker:dev
   bun run worker:deploy
   ```

## License

[MIT](LICENSE)
