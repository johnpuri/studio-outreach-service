import express from 'express';
import nodemailer from 'nodemailer';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';

const app = express();
app.use(express.json());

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

@app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'studio-outreach-service' });
});

/**
 * Endpoint to mint 14-day signed preview token
 */
app.post('/api/mint-token', (req, res) => {
  const { slug, domain } = req.body;
  if (!slug || !domain) return res.status(400).json({ error: 'slug and domain required' });

  const token = jwt.sign({ slug, domain }, JWT_SECRET, { expiresIn: '14d' });
  res.json({ token, previewUrl: `/preview/${token}` });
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
      return res.status(404).send('<h1>Preview build expired or not found</h1>');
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

/**
 * Dispatch Screenshot-First Email 1 (MIME multipart/related with inline CID, ZERO external links)
 */
app.post('/api/dispatch-email-1', async (req, res) => {
  const { recipientEmail, businessName, comparisonImagePath, vertical } = req.body;

  if (!recipientEmail || !comparisonImagePath || !fs.existsSync(comparisonImagePath)) {
    return res.status(400).json({ error: 'Valid recipientEmail and comparisonImagePath required' });
  }

  const mailOptions = {
    from: '"John | Website Modernization" <john@customdomain.com>',
    to: recipientEmail,
    subject: `Quick mobile UX note regarding ${businessName}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; color: #1e293b; line-height: 1.6;">
        <p>Hi,</p>
        <p>I was browsing your website on my phone earlier and noticed customers have to pinch and zoom on mobile to view key details.</p>
        <p>I put together a quick side-by-side comparison below showing the current mobile view versus a clean, instant-loading redesign:</p>
        <div style="margin: 20px 0;">
          <img src="cid:comparison_crop@outreach.local" alt="${businessName} Mobile Comparison" style="max-width: 100%; height: auto; border-radius: 8px; border: 1px solid #e2e8f0;" />
        </div>
        <p>I already built out the working mobile prototype. Would you like me to send over the private preview link so you can tap through it?</p>
        <p>Best,<br><b>John</b><br><span style="font-size: 13px; color: #64748b;">Independent Web Architect</span></p>
      </div>
    `,
    attachments: [
      {
        filename: 'mobile-review.jpg',
        path: comparisonImagePath,
        cid: 'comparison_crop@outreach.local'
      }
    ]
  };

  try {
    if (process.env.SEND_MODE === 'draft') {
      console.log(`[Outreach Service] [DRY RUN] Email drafted for ${recipientEmail}`);
      return res.json({ status: 'drafted', to: recipientEmail });
    }
    const info = await transporter.sendMail(mailOptions);
    res.json({ status: 'sent', messageId: info.messageId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`[Outreach Service] Listening on port ${PORT}`);
});
