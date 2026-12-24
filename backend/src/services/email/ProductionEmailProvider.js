const nodemailer = require('nodemailer');
const EmailProvider = require('./EmailProvider');

/**
 * Production SMTP / Nodemailer Email Provider
 */
class ProductionEmailProvider extends EmailProvider {
  constructor(smtpConfig = {}) {
    super('ProductionEmailProvider');
    const host = String(smtpConfig.host || '').trim();
    const user = String(smtpConfig.user || '').trim();
    const pass = String(smtpConfig.pass || '').replace(/\s+/g, '');
    const fromEmail = String(smtpConfig.fromEmail || '').trim();

    this.fromEmail = fromEmail || user || 'driveportz3@gmail.com';
    this.transporter = null;

    if (host && user && pass && user !== 'your-email@gmail.com') {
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

  async sendMail({ to, subject, text, html }) {
    if (!this.transporter) {
      console.warn('⚠️ [ProductionEmailProvider] SMTP credentials unconfigured. Falling back to log output.');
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
