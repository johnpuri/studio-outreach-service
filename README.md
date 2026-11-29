# 📬 Studio Outreach & Preview Gateway Service
> **Microservice 04** of the Autonomous Website Redesign & Concept Studio.

## 🎯 Role & Responsibility
- **Screenshot-First Deliverability:** Dispatches cold B2B proposals with an inline CID MIME comparison image and **ZERO external links** in Email 1 (maximizing primary inbox delivery).
- **Link-on-Request Gate:** Unlocks the live hosted preview link **only when the business owner replies asking to see it**.
- **Tokenized Preview Gateway:** Serves unlisted, watermarked 14-day previews with 256-bit cryptographically signed tokens.
- **Inbound Reply Router:** Classifies replies via OpenCode Go `mimo-v2.6-flash` and immediately syncs opt-outs to the global suppression ledger.

## 🛠️ Tech Stack
- **Email Dispatch:** Postmark / Amazon SES / Resend API
- **Edge Gateway:** Caddy v2 Reverse Proxy + Node.js token validator
- **Triage Intelligence:** OpenCode Go `mimo-v2.6-flash` (< 300ms classification)
- **Database:** PostgreSQL 17 (`mail_outbox`, `preview_grants`, `global_suppression`)
