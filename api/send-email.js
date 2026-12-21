// api/send-email.js — Vercel Serverless Function → Brevo
//
// POST { toEmail, toName?, subject, message?, html?, theme? }
//
// Env vars (server-side only, never in the bundle):
//   BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const API_KEY      = process.env.BREVO_API_KEY;
  const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
  const SENDER_NAME  = process.env.BREVO_SENDER_NAME || 'UniTrack';

  if (!API_KEY || !SENDER_EMAIL) {
    console.error('[brevo] missing env vars', {
      hasKey: !!API_KEY,
      hasSender: !!SENDER_EMAIL,
    });
    return res.status(500).json({
      error: 'Email service not configured',
      detail: 'BREVO_API_KEY or BREVO_SENDER_EMAIL missing on the server.',
    });
  }

  const {
    toEmail, toName,
    subject, message,
    html: customHtml,
    theme = 'info',
  } = req.body || {};

  if (!toEmail || !subject) {
    return res.status(400).json({ error: 'toEmail and subject are required' });
  }
  if (!/^\S+@\S+\.\S+$/.test(toEmail)) {
    return res.status(400).json({ error: 'Invalid recipient email' });
  }

  /* Use the caller's HTML if provided, else fall back to a branded shell */
  const htmlContent = customHtml || renderDefaultTemplate({ subject, message, theme });

  const textContent = `${subject}\n\n${message || ''}\n\n— UniTrack\n`;

  try {
    const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': API_KEY,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: SENDER_NAME, email: SENDER_EMAIL },
        to: [{ email: toEmail, ...(toName ? { name: toName } : {}) }],
        subject,
        htmlContent,
        textContent,
        tags: ['unitrack', theme],
      }),
    });

    const data = await brevoRes.json().catch(() => ({}));

    if (!brevoRes.ok) {
      console.error('[brevo] send failed', brevoRes.status, JSON.stringify(data));
      return res.status(brevoRes.status).json({
        error: 'Brevo rejected the request',
        status: brevoRes.status,
        detail: data,
      });
    }

    console.info('[brevo] ✓ sent →', toEmail, '· id:', data.messageId);
    return res.status(200).json({ ok: true, messageId: data.messageId });
  } catch (e) {
    console.error('[brevo] network error:', e);
    return res.status(502).json({
      error: 'Could not reach Brevo',
      detail: e.message,
    });
  }
}

/* ── Default HTML shell for plain-text messages ──────────────── */
function renderDefaultTemplate({ subject, message, theme }) {
  const palette = {
    success: { accent: '#16a34a', bg: '#dcfce7', icon: '✓' },
    warning: { accent: '#ea8a04', bg: '#fef3c7', icon: '!' },
    error:   { accent: '#dc2626', bg: '#fee2e2', icon: '✕' },
    info:    { accent: '#2563eb', bg: '#dbeafe', icon: 'i' },
  };
  const t = palette[theme] || palette.info;
  const safeMsg = escapeHtml(message || '').replace(/\n/g, '<br />');

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
<tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(15,37,71,.08);">
  <tr><td style="background:#0f2547;padding:20px 32px;">
    <div style="color:#fff;font-size:18px;font-weight:800;letter-spacing:-.02em;">UniTrack</div>
    <div style="color:rgba(255,255,255,.6);font-size:11px;text-transform:uppercase;letter-spacing:.08em;margin-top:2px;">Attendance verified</div>
  </td></tr>
  <tr><td style="padding:32px;">
    <div style="display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:12px;background:${t.bg};color:${t.accent};font-size:22px;font-weight:800;margin-bottom:16px;">${t.icon}</div>
    <h1 style="margin:0 0 8px;font-size:20px;color:#0f2547;">${escapeHtml(subject)}</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">${safeMsg}</p>
  </td></tr>
  <tr><td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
    <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.6;">
      Automated message from UniTrack · Do not reply.
    </p>
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}