import express from 'express';
import nodemailer from 'nodemailer';
import jwt from 'jsonwebtoken';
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

// Nodemailer SMTP Transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'mail.privateemail.com',
  port: parseInt(process.env.SMTP_PORT || '465'),
  secure: true,
  auth: {
    user: process.env.SMTP_USER || 'john@customdomain.com',
    pass: process.env.SMTP_PASSWORD || ''
  }
});

// In-Memory Fallback Store (when DB not connected in local dev)
let leadsStore = [
  {
    id: "lead_01",
    businessName: "Lone Star Dental Arts",
    domain: "lonestardentalarts.com",
    vertical: "dentist",
    phone: "+15125550192",
    contactEmail: "office@lonestardentalarts.com",
    mobileFlaw: "Emergency dispatch phone number buried 1,800px below fold (no click-to-call)",
    flawDetected: "Emergency Phone Not Clickable",
    status: "READY_TO_SEND",
    sentAt: null,
    followUpDueAt: null,
    replyCategory: "NONE",
    replySnippet: null,
    previewToken: null,
    previewViews: 0,
    dealValue: 2500,
    apifyCost: 0.042
  },
  {
    id: "lead_02",
    businessName: "Bella Tavola Trattoria",
    domain: "bellatavolatrattoria.com",
    vertical: "restaurant",
    phone: "+15125550144",
    contactEmail: "manager@bellatavolatrattoria.com",
    mobileFlaw: "Multi-page 14MB PDF menu forces mobile customers to pinch, zoom and pan",
    flawDetected: "Unreadable PDF Menu on Mobile",
    status: "SENT",
    sentAt: new Date(Date.now() - 4 * 86400000).toISOString(),
    followUpDueAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    replyCategory: "NONE",
    replySnippet: null,
    previewToken: null,
    previewViews: 0,
    dealValue: 1800,
    apifyCost: 0.038
  },
  {
    id: "lead_03",
    businessName: "Lumiere Hair Studio & Spa",
    domain: "lumierehairstudio.com",
    vertical: "salon",
    phone: "+15125550188",
    contactEmail: "info@lumierehairstudio.com",
    mobileFlaw: "No appointment booking button above fold; requires 4 scrolls past Instagram embed",
    flawDetected: "Buried Mobile Appointment Booking",
    status: "REPLIED",
    sentAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    followUpDueAt: null,
    replyCategory: "POSITIVE",
    replySnippet: "Hi John, saw the comparison picture. Where is the link to test the new version on my phone?",
    previewToken: "tok_lumiere_14d_demo",
    previewViews: 3,
    dealValue: 2200,
    apifyCost: 0.041
  },
  {
    id: "lead_04",
    businessName: "Apex Plumbing & HVAC Pros",
    domain: "apexplumbinghvac.com",
    vertical: "contractor",
    phone: "+15125550110",
    contactEmail: "dispatch@apexplumbinghvac.com",
    mobileFlaw: "Missing instant 24/7 emergency dispatch bar; slow contact form only",
    flawDetected: "Missing 24/7 Dispatch Bar",
    status: "SENT",
    sentAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    followUpDueAt: new Date(Date.now() + 2 * 86400000).toISOString(),
    replyCategory: "NONE",
    replySnippet: null,
    previewToken: null,
    previewViews: 0,
    dealValue: 3200,
    apifyCost: 0.045
  },
  {
    id: "lead_05",
    businessName: "Austin Precision Smiles",
    domain: "austinprecisionsmiles.com",
    vertical: "dentist",
    phone: "+15125550133",
    contactEmail: "dr.miller@austinprecisionsmiles.com",
    mobileFlaw: "Missing mobile patient intake portal & emergency tap-to-call banner",
    flawDetected: "Buried Emergency Call Bar",
    status: "REPLIED",
    sentAt: new Date(Date.now() - 5 * 86400000).toISOString(),
    followUpDueAt: null,
    replyCategory: "QUESTION",
    replySnippet: "This looks much cleaner. What is the total cost to migrate our domain to this?",
    previewToken: "tok_austin_smiles_14d",
    previewViews: 6,
    dealValue: 2500,
    apifyCost: 0.040
  }
];

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'studio-outreach-service' });
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

/**
 * Metadata API: Get all leads with tab filters
 */
app.get('/api/leads', (req, res) => {
  const { filter, vertical } = req.query;
  let filtered = [...leadsStore];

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
    filtered = filtered.filter(l => {
      if (l.status === 'SENT' && l.followUpDueAt) {
        return new Date(l.followUpDueAt) <= now;
      }
      return l.status === 'FOLLOW_UP_DUE';
    });
  }

  res.json({ leads: filtered, total: filtered.length });
});

/**
 * Metadata API: Funnel Stats
 */
app.get('/api/stats', (req, res) => {
  const now = new Date();
  const stats = {
    totalScouted: leadsStore.length,
    readyToSend: leadsStore.filter(l => l.status === 'READY_TO_SEND').length,
    sentActive: leadsStore.filter(l => l.status === 'SENT').length,
    responded: leadsStore.filter(l => l.status === 'REPLIED').length,
    followUpDue: leadsStore.filter(l => (l.status === 'SENT' && l.followUpDueAt && new Date(l.followUpDueAt) <= now) || l.status === 'FOLLOW_UP_DUE').length,
    apifySpendUsd: 14.85,
    apifyBudgetCapUsd: 75.00,
    pipelineValueUsd: leadsStore.reduce((acc, curr) => acc + (curr.dealValue || 0), 0)
  };
  res.json(stats);
});

/**
 * 1-Click Action: Dispatch Screenshot Email 1
 */
app.post('/api/leads/:id/dispatch', (req, res) => {
  const lead = leadsStore.find(l => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  lead.status = 'SENT';
  lead.sentAt = new Date().toISOString();
  lead.followUpDueAt = new Date(Date.now() + 3 * 86400000).toISOString();

  res.json({ success: true, lead });
});

/**
 * 1-Click Action: Mint 14-Day Preview Link & Send in Thread
 */
app.post('/api/leads/:id/grant-preview', (req, res) => {
  const lead = leadsStore.find(l => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const token = jwt.sign({ slug: lead.domain.replace(/\./g, '_'), domain: lead.domain }, JWT_SECRET, { expiresIn: '14d' });
  lead.previewToken = token;
  lead.status = 'REPLIED';

  res.json({ success: true, token, previewUrl: `/preview/${token}`, lead });
});

/**
 * 1-Click Action: Global Opt-Out / Suppress
 */
app.post('/api/leads/:id/suppress', (req, res) => {
  const lead = leadsStore.find(l => l.id === req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  lead.status = 'SUPPRESSED';
  lead.replyCategory = 'NEGATIVE';

  res.json({ success: true, lead });
});

/**
 * 14-Day Tokenized Preview Gateway
 */
app.get('/preview/:token', (req, res) => {
  const { token } = req.params;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const sitePath = path.join(RELEASED_DIR, decoded.slug, 'dist', 'index.html');

    if (!fs.existsSync(sitePath)) {
      return res.send(`
        <div style="font-family: sans-serif; padding: 40px; text-align: center; background: #0f172a; color: white; min-height: 100vh;">
          <h2>🔒 Confidential Concept Preview</h2>
          <p>Prepared for <b>${decoded.domain}</b></p>
          <div style="margin: 20px auto; max-width: 400px; padding: 20px; background: #1e293b; border-radius: 8px; border: 1px solid #3b82f6;">
            <h3>Active 14-Day Preview Simulation</h3>
            <p style="color: #94a3b8; font-size: 14px;">This preview renders the Astro SSG 100% static mobile experience.</p>
          </div>
        </div>
      `);
    }

    let html = fs.readFileSync(sitePath, 'utf8');
    const banner = `
      <div style="position: sticky; top: 0; background: #0f172a; color: #f8fafc; padding: 12px 20px; font-family: sans-serif; font-size: 14px; display: flex; justify-content: space-between; align-items: center; z-index: 99999; border-bottom: 2px solid #3b82f6;">
        <span>🔒 <b>Confidential Mobile Preview</b> prepared for <u>${decoded.domain}</u></span>
        <span>Replies in thread to rollout live</span>
      </div>
    `;
    res.send(banner + html);
  } catch (err) {
    res.status(401).send('<h1>Preview link expired or invalid</h1>');
  }
});

app.listen(PORT, () => {
  console.log(`[Outreach Service] Mission Control & Mailer listening on port ${PORT}`);
  console.log(`[Outreach Service] Access Mission Control at: http://localhost:${PORT}/dashboard`);
});
