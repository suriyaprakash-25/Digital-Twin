const nodemailer = require('nodemailer');
const EmailProvider = require('./EmailProvider');

const BREVO_SEND_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_ACCOUNT_URL = 'https://api.brevo.com/v3/account';
const BREVO_TIMEOUT_MS = 8000;

function parseSender(rawFrom, fallbackName = 'DrivePortz') {
  const value = String(rawFrom || '').trim();
  const match = value.match(/^(.*)<([^>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '') || fallbackName;
    const email = match[2].trim();
    return { name, email };
  }
  return { name: fallbackName, email: value || 'driveportz3@gmail.com' };
}

function parseRecipients(to) {
  const rawList = Array.isArray(to) ? to : String(to || '').split(',');
  return rawList
    .map((entry) => String(entry || '').trim())
    .filter(Boolean)
    .map((email) => ({ email }));
}

/**
 * Production Email Provider: prefers Brevo HTTPS API (port 443, works on Render Free Tier)
 * when `BREVO_API_KEY` is configured, and falls back to Nodemailer SMTP otherwise.
 */
class ProductionEmailProvider extends EmailProvider {
  constructor(smtpConfig = {}) {
    super('ProductionEmailProvider');
    const host = String(smtpConfig.host || '').trim();
    const user = String(smtpConfig.user || '').trim();
    const pass = String(smtpConfig.pass || '').replace(/\s+/g, '');
    const fromEmail = String(smtpConfig.fromEmail || '').trim();
    const brevoApiKey = String(smtpConfig.brevoApiKey || '').trim();

    this.fromEmail = fromEmail || user || 'driveportz3@gmail.com';
    this.brevoApiKey = brevoApiKey && !brevoApiKey.startsWith('placeholder_') ? brevoApiKey : '';
    this.fetchFn = typeof smtpConfig.fetchFn === 'function' ? smtpConfig.fetchFn : fetch;
    this.transporter = null;

    if (!this.brevoApiKey && host && user && pass && user !== 'your-email@gmail.com') {
      this.transporter = nodemailer.createTransport({
        host,
        port: Number(smtpConfig.port) || 587,
        secure: Number(smtpConfig.port) === 465,
        auth: {
          user,
          pass
        },
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000
      });
    }
  }

  async sendViaBrevo({ to, subject, text, html }) {
    const sender = parseSender(this.fromEmail);
    const recipients = parseRecipients(to);
    if (!recipients.length) {
      throw new Error('Email delivery failed: missing recipient address');
    }

    const payload = {
      sender,
      to: recipients,
      subject: String(subject || ''),
      ...(html ? { htmlContent: String(html) } : {}),
      ...(text ? { textContent: String(text) } : {}),
    };

    const res = await this.fetchFn(BREVO_SEND_URL, {
      method: 'POST',
      headers: {
        'api-key': this.brevoApiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data?.message || data?.code || `HTTP ${res.status}`;
      console.error('❌ [ProductionEmailProvider] Brevo HTTPS error:', res.status, detail);
      throw new Error(`Email delivery failed (Brevo): ${detail}`);
    }

    return {
      success: true,
      messageId: data?.messageId || `brevo_${Date.now()}`,
      provider: 'BrevoHttpsProvider',
    };
  }

  async sendMail({ to, subject, text, html }) {
    if (this.brevoApiKey) {
      return this.sendViaBrevo({ to, subject, text, html });
    }

    if (!this.transporter) {
      console.warn('⚠️ [ProductionEmailProvider] SMTP/Brevo credentials unconfigured. Falling back to log output.');
      return {
        success: true,
        messageId: `smtp_unconfigured_${Date.now()}`,
        provider: 'FallbackLogger'
      };
    }

    try {
      const formattedFrom = this.fromEmail.includes('<')
        ? this.fromEmail
        : `DrivePortz <${this.fromEmail}>`;
      const info = await this.transporter.sendMail({
        from: formattedFrom,
        to,
        subject,
        text,
        html
      });

      return {
        success: true,
        messageId: info.messageId,
        provider: this.name
      };
    } catch (error) {
      console.error('❌ [ProductionEmailProvider] Error dispatching mail:', error.message);
      throw new Error(`Email delivery failed: ${error.message}`);
    }
  }

  async verify() {
    if (this.brevoApiKey) {
      try {
        const res = await this.fetchFn(BREVO_ACCOUNT_URL, {
          method: 'GET',
          headers: { 'api-key': this.brevoApiKey, accept: 'application/json' },
          signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
        });
        return res.ok;
      } catch {
        return false;
      }
    }

    if (!this.transporter) return false;
    try {
      await this.transporter.verify();
      return true;
    } catch {
      return false;
    }
  }
}

module.exports = ProductionEmailProvider;
