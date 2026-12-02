import express from 'express';
import nodemailer from 'nodemailer';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-key-change-in-prod';
const RELEASED_DIR = process.env.RELEASED_DIR || '/released';
const COMPARISONS_DIR = process.env.COMPARISONS_DIR || '/comparisons';
const SEND_MODE = process.env.SEND_MODE || 'draft';
const MAIL_DOMAIN = process.env.MAIL_DOMAIN || 'customdomain.com';
const SENDER_NAME = process.env.SENDER_NAME || 'John Puri';
const SENDER_ADDRESS = process.env.SENDER_PHYSICAL_ADDRESS || '100 Congress Ave, Austin, TX 78701';

function readSecret(filePath) {
  try {
    if (fs.existsSync(filePath)) return fs.readFileSync(filePath, 'utf8').trim();
  } catch {}
  return '';
}

const SMTP_PASSWORD = readSecret('/run/secrets/smtp_password') || process.env.SMTP_PASSWORD || '';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'mail.privateemail.com',
  port: parseInt(process.env.SMTP_PORT || '465', 10),
  secure: parseInt(process.env.SMTP_PORT || '465', 10) === 465,
  auth: {
    user: process.env.SMTP_USER || `hello@${MAIL_DOMAIN}`,
    pass: SMTP_PASSWORD
  }
});

let pgPool = null;
if (process.env.DATABASE_URL) {
  pgPool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  pgPool.on('error', err => console.warn('[Outreach Service] PG pool notice:', err.message));
}

// Standalone dev fallback store when running locally without Postgres
let fallbackStore = [
  {
    id: 'lead_01',
    businessName: 'Lone Star Dental Arts',
    domain: 'lonestardentalarts.com',
    vertical: 'dentist',
    phone: '+15125550192',
    contactEmail: 'office@lonestardentalarts.com',
    mobileFlaw: 'Emergency dispatch phone buried 1,800px below fold (no click-to-call)',
    status: 'READY_TO_SEND',
    sentAt: null,
    followUpDueAt: null,
    replyCategory: 'NONE',
    replySnippet: null,
    previewToken: null,
    previewViews: 0,
    dealValue: 2500,
    apifyCost: 0.042
  },
  {
    id: 'lead_02',
    businessName: 'Bella Tavola Trattoria',
    domain: 'bellatavolatrattoria.com',
    vertical: 'restaurant',
    phone: '+15125550144',
    contactEmail: 'manager@bellatavolatrattoria.com',
    mobileFlaw: '14MB PDF menu forces mobile customers to pinch, zoom and pan',
    status: 'SENT',
    sentAt: new Date(Date.now() - 4 * 86400000).toISOString(),
    followUpDueAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    replyCategory: 'NONE',
    replySnippet: null,
    previewToken: null,
    previewViews: 0,
    dealValue: 1800,
    apifyCost: 0.038
  },
  {
    id: 'lead_03',
    businessName: 'Lumiere Hair Studio & Spa',
    domain: 'lumierehairstudio.com',
    vertical: 'salon',
    phone: '+15125550188',
    contactEmail: 'info@lumierehairstudio.com',
    mobileFlaw: 'No appointment booking button above fold; requires 4 scrolls',
    status: 'REPLIED',
    sentAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    followUpDueAt: null,
    replyCategory: 'POSITIVE',
    replySnippet: 'Hi John, saw the comparison picture. Where is the link to test the new version?',
    previewToken: 'tok_lumiere_14d_demo',
    previewViews: 3,
    dealValue: 2200,
    apifyCost: 0.041
  }
];

async function queryLeadsFromDb() {
  if (!pgPool) return null;
  try {
    const { rows } = await pgPool.query(`
      SELECT
        o.id::text AS id,
        o.business_name AS "businessName",
        o.canonical_domain AS domain,
        o.category_vertical AS vertical,
        o.phone_e164 AS phone,
        o.contact_email AS "contactEmail",
        COALESCE(af.observed_friction_summary, 'Mobile layout optimization opportunity') AS "mobileFlaw",
        o.state AS status,
        om.sent_at AS "sentAt",
        om.follow_up_due_at AS "followUpDueAt",
        COALESCE(om.reply_category, 'NONE') AS "replyCategory",
        om.reply_snippet AS "replySnippet",
        pg.token AS "previewToken",
        COALESCE(pg.view_count, 0) AS "previewViews",
        o.deal_value_usd AS "dealValue",
        o.apify_cost_usd::float AS "apifyCost",
        ca.comparison_image_path AS "comparisonPath"
      FROM organizations o
      LEFT JOIN audit_findings af ON af.organization_id = o.id
      LEFT JOIN concept_artifacts ca ON ca.organization_id = o.id
      LEFT JOIN outreach_messages om ON om.organization_id = o.id
      LEFT JOIN preview_grants pg ON pg.organization_id = o.id AND pg.is_revoked = false
      ORDER BY o.updated_at DESC
      LIMIT 200
    `);
    return rows;
  } catch (err) {
    console.warn('[Outreach Service] DB query failed, using fallbackStore:', err.message);
    return null;
  }
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'studio-outreach-service', sendMode: SEND_MODE, dbConfigured: Boolean(pgPool) });
});

app.get('/dashboard', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/api/leads', async (req, res) => {
  const { filter, vertical } = req.query;
  const dbRows = await queryLeadsFromDb();
  let filtered = dbRows ? [...dbRows] : [...fallbackStore];

  if (vertical && vertical !== 'all') {
    filtered = filtered.filter(l => l.vertical === vertical);
  }

  const now = new Date();
  if (filter === 'who_to_send') {
    filtered = filtered.filter(l => l.status === 'READY_TO_SEND');
  } else if (filter === 'what_sent') {
    filtered = filtered.filter(l => l.status === 'SENT' || l.status === 'FOLLOW_UP_DUE');
  } else if (filter === 'who_responded') {
    filtered = filtered.filter(l => l.status === 'REPLIED');
  } else if (filter === 'who_to_follow_up') {
    filtered = filtered.filter(l => (l.status === 'SENT' && l.followUpDueAt && new Date(l.followUpDueAt) <= now) || l.status === 'FOLLOW_UP_DUE');
  }

  res.json({ leads: filtered, total: filtered.length, source: dbRows ? 'postgres' : 'fallback_memory' });
});

app.get('/api/stats', async (_req, res) => {
  const dbRows = await queryLeadsFromDb();
  const list = dbRows || fallbackStore;
  const now = new Date();

  let apifySpendUsd = list.reduce((acc, c) => acc + Number(c.apifyCost || 0), 0);
  if (pgPool) {
    try {
      const monthKey = now.toISOString().slice(0, 7);
      const bRes = await pgPool.query("SELECT COALESCE(SUM(amount_usd), 0)::float AS total FROM budget_ledger WHERE month_key = $1", [monthKey]);
      apifySpendUsd = bRes.rows[0]?.total ?? apifySpendUsd;
    } catch {}
  }

  res.json({
    totalScouted: list.length,
    readyToSend: list.filter(l => l.status === 'READY_TO_SEND').length,
    sentActive: list.filter(l => l.status === 'SENT').length,
    responded: list.filter(l => l.status === 'REPLIED').length,
    followUpDue: list.filter(l => (l.status === 'SENT' && l.followUpDueAt && new Date(l.followUpDueAt) <= now) || l.status === 'FOLLOW_UP_DUE').length,
    apifySpendUsd: Number(apifySpendUsd.toFixed(2)),
    apifyBudgetCapUsd: parseFloat(process.env.APIFY_MONTHLY_CAP_USD || '75.00'),
    pipelineValueUsd: list.reduce((acc, curr) => acc + (curr.dealValue || 0), 0)
  });
});

app.post('/api/leads/:id/dispatch', async (req, res) => {
  const id = req.params.id;
  const dbRows = await queryLeadsFromDb();
  const list = dbRows || fallbackStore;
  const lead = list.find(l => l.id === id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const now = new Date();
  const followUpDue = new Date(now.getTime() + 3 * 86400000);
  let mailResult = { mode: SEND_MODE, messageId: 'draft-simulated' };

  if (SEND_MODE === 'live' && lead.contactEmail) {
    const compPath = lead.comparisonPath || path.join(COMPARISONS_DIR, `${lead.domain.replace(/\./g, '_')}_comparison.jpg`);
    const attachments = fs.existsSync(compPath)
      ? [{ filename: 'mobile-comparison.jpg', path: compPath, cid: 'mobile-comparison-crop' }]
      : [];

    const info = await transporter.sendMail({
      from: `"${SENDER_NAME}" <hello@${MAIL_DOMAIN}>`,
      to: lead.contactEmail,
      subject: `Quick question about ${lead.businessName}'s mobile site`,
      text: `Hi there,\n\nI noticed on mobile that ${lead.mobileFlaw}. I mocked up a fast mobile concept comparing your current view with the fix.\n\nWould you like me to send over the working preview link?\n\nBest,\n${SENDER_NAME}\n${SENDER_ADDRESS}\nReply "no thanks" to opt out.`,
      html: `<p>Hi there,</p><p>I noticed on mobile that <strong>${lead.mobileFlaw}</strong>. I mocked up a fast mobile concept comparing your current view with the fix:</p>${attachments.length ? '<p><img src="cid:mobile-comparison-crop" alt="Mobile comparison preview" style="max-width:100%;border-radius:8px;border:1px solid #cbd5e1;" /></p>' : ''}<p>Would you like me to send over the working preview link?</p><p style="color:#64748b;font-size:12px;">Best,<br>${SENDER_NAME} &middot; ${SENDER_ADDRESS}<br><em>Reply "no thanks" if you prefer not to hear from me again.</em></p>`,
      attachments
    });
    mailResult = { mode: 'live', messageId: info.messageId };
  }

  if (dbRows && pgPool) {
    await pgPool.query("UPDATE organizations SET state = 'SENT', updated_at = NOW() WHERE id = $1", [id]);
    await pgPool.query(
      `INSERT INTO outreach_messages (organization_id, idempotency_key, recipient, subject_line, status, provider_message_id, sent_at, follow_up_due_at)
       VALUES ($1, $2, $3, $4, 'SENT', $5, NOW(), $6)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [id, `${id}-email1`, lead.contactEmail || '', `Mobile review for ${lead.businessName}`, mailResult.messageId, followUpDue.toISOString()]
    );
  } else {
    lead.status = 'SENT';
    lead.sentAt = now.toISOString();
    lead.followUpDueAt = followUpDue.toISOString();
  }

  res.json({ success: true, ...mailResult, lead });
});

app.post('/api/leads/:id/grant-preview', async (req, res) => {
  const id = req.params.id;
  const dbRows = await queryLeadsFromDb();
  const list = dbRows || fallbackStore;
  const lead = list.find(l => l.id === id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const slug = lead.domain.replace(/\./g, '_');
  const token = jwt.sign({ orgId: id, slug, domain: lead.domain }, JWT_SECRET, { expiresIn: '14d' });

  if (dbRows && pgPool) {
    await pgPool.query("UPDATE organizations SET state = 'REPLIED', updated_at = NOW() WHERE id = $1", [id]);
    await pgPool.query(
      `INSERT INTO preview_grants (organization_id, token, slug, release_path)
       VALUES ($1, $2, $3, $4)`,
      [id, token, slug, path.join(RELEASED_DIR, slug, 'dist', 'index.html')]
    );
  } else {
    lead.previewToken = token;
    lead.status = 'REPLIED';
  }

  res.json({ success: true, token, previewUrl: `/preview/${token}`, lead });
});

app.post('/api/leads/:id/suppress', async (req, res) => {
  const id = req.params.id;
  const dbRows = await queryLeadsFromDb();
  const list = dbRows || fallbackStore;
  const lead = list.find(l => l.id === id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  if (dbRows && pgPool) {
    await pgPool.query("UPDATE organizations SET state = 'SUPPRESSED', updated_at = NOW() WHERE id = $1", [id]);
    await pgPool.query(
      `INSERT INTO global_suppression (channel, normalized_value, reason) VALUES ('domain', $1, 'operator_suppressed') ON CONFLICT DO NOTHING`,
      [lead.domain]
    );
    if (lead.contactEmail) {
      await pgPool.query(
        `INSERT INTO global_suppression (channel, normalized_value, reason) VALUES ('email', $1, 'operator_suppressed') ON CONFLICT DO NOTHING`,
        [lead.contactEmail.toLowerCase()]
      );
    }
  } else {
    lead.status = 'SUPPRESSED';
    lead.replyCategory = 'NEGATIVE';
  }

  res.json({ success: true, lead });
});

app.get('/preview/:token', async (req, res) => {
  const { token } = req.params;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    if (pgPool) {
      const check = await pgPool.query(
        "UPDATE preview_grants SET view_count = view_count + 1 WHERE token = $1 AND is_revoked = false AND expires_at > NOW() RETURNING release_path",
        [token]
      );
      if (check.rows.length === 0) {
        return res.status(410).send('<h2>This Concept Preview Has Expired or Been Revoked</h2>');
      }
    }

    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    const sitePath = path.join(RELEASED_DIR, decoded.slug, 'dist', 'index.html');
    if (!fs.existsSync(sitePath)) {
      return res.send(`
        <div style="font-family:sans-serif;padding:40px;text-align:center;background:#0f172a;color:#fff;min-height:100vh;">
          <h2>🔒 Private Concept Preview</h2>
          <p>Prepared for <b>${decoded.domain}</b></p>
          <p style="color:#94a3b8;font-size:14px;">14-day tokenized preview active (build artifact pending).</p>
        </div>
      `);
    }
    res.sendFile(sitePath);
  } catch {
    res.status(410).send('<h2>Invalid or Expired Preview Token</h2>');
  }
});

app.listen(PORT, () => console.log(`[Outreach Service] Dashboard & Gateway listening on :${PORT} (SEND_MODE=${SEND_MODE})`));
