const { ObjectId } = require('mongodb');

const { getDb } = require('../db');
const { loadConfig } = require('../config');
const { initFirebase, sendToTokens } = require('../firebase');
const { idFilter } = require('../repositories/BaseRepository');

const config = loadConfig();

const HTML_ESCAPES = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });
const escapeHtml = (value) => String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

const defaultDefer = (fn) => setImmediate(() => {
  Promise.resolve(fn()).catch(() => {});
});

function stripLeadingEmoji(text) {
  return String(text || '')
    .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\s]+/gu, '')
    .trim();
}

function resolveActionUrl(data, frontendUrl) {
  const base = String(frontendUrl || 'https://www.driveportz.com').replace(/\/+$/, '');
  const rawUrl = data && typeof data.url === 'string' ? data.url.trim() : '';
  if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
    return `${base}${rawUrl}`;
  }
  if (data && data.vehicleId && (String(data.type || '').startsWith('SERVICE') || String(data.type || '').startsWith('INVOICE'))) {
    return `${base}/service-history/${encodeURIComponent(String(data.vehicleId))}`;
  }
  if (data && data.bookingId) {
    return `${base}/user-dashboard`;
  }
  if (data && data.vehicleId) {
    return `${base}/service-history/${encodeURIComponent(String(data.vehicleId))}`;
  }
  return base;
}

function buildNotificationEmail({ recipientName, recipientEmail, senderEmail, title, body, data, frontendUrl }) {
  const cleanTitle = stripLeadingEmoji(title) || 'DrivePortz Notification';
  const subject = `${cleanTitle} — DrivePortz`;
  const actionUrl = resolveActionUrl(data, frontendUrl);
  const greetingName = recipientName ? ` ${escapeHtml(recipientName)}` : '';
  const safeSender = escapeHtml(senderEmail || 'driveportz3@gmail.com');
  const safeRecipient = escapeHtml(recipientEmail || '');
  const safeTitle = escapeHtml(cleanTitle);
  const safeBody = escapeHtml(body || '');
  const safeActionUrl = escapeHtml(actionUrl);

  const text = [
    `Hello${recipientName ? ` ${recipientName}` : ''},`,
    '',
    cleanTitle,
    body || '',
    '',
    `View in DrivePortz: ${actionUrl}`,
    '',
    `Sent to ${recipientEmail || 'your signed-in email'} from DrivePortz (${senderEmail || 'driveportz3@gmail.com'}).`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #0d9488 0%, #0f766e 100%); padding: 20px 28px;">
        <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">DrivePortz</h1>
      </div>
      <div style="padding: 28px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello${greetingName},</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #0d9488; border-radius: 8px; padding: 16px 20px; margin: 18px 0;">
          <h2 style="margin: 0 0 8px 0; color: #0f172a; font-size: 16px;">${safeTitle}</h2>
          <p style="margin: 0; color: #334155; font-size: 14px;">${safeBody}</p>
        </div>
        <p style="margin: 22px 0 0 0;">
          <a href="${safeActionUrl}" style="display: inline-block; background: #0d9488; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 10px 20px; border-radius: 8px;">View in DrivePortz</a>
        </p>
      </div>
      <div style="padding: 16px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
        Sent to <strong>${safeRecipient}</strong> from DrivePortz (${safeSender}).
      </div>
    </div>
  `;

  return { subject, text, html };
}

function createNotificationNotifier({
  resolveDb = () => getDb(),
  getConfig = () => loadConfig(),
  firebaseInit = initFirebase,
  firebaseSendToTokens = sendToTokens,
  dispatchEmail = (...args) => require('./emailService').sendEmail(...args),
  defer = defaultDefer,
  now = () => new Date(),
} = {}) {
  function getCollections() {
    const db = resolveDb();
    return {
      db,
      deviceTokens: db.collection('deviceTokens'),
      notifications: db.collection('notifications'),
      users: db.collection('users'),
      preferences: db.collection('notification_preferences'),
    };
  }

  async function ensureIndexes() {
    const { deviceTokens, notifications } = getCollections();
    await Promise.allSettled([
      deviceTokens.createIndex({ userId: 1, token: 1 }, { unique: true }),
      notifications.createIndex({ userId: 1, createdAt: -1 }),
      // TTL index: delete notifications automatically after 4 days (4 * 24 * 60 * 60 = 345600 seconds)
      notifications.createIndex({ createdAt: 1 }, { expireAfterSeconds: 345600 })
    ]);
  }

  async function upsertDeviceToken({ userId, role, token, platform }) {
    if (!userId || !token) {
      throw new Error('Missing userId or token');
    }

    await ensureIndexes();
    const { deviceTokens } = getCollections();

    await deviceTokens.updateOne(
      { userId: String(userId), token: String(token) },
      {
        $set: {
          userId: String(userId),
          role: String(role || ''),
          token: String(token),
          platform: platform ? String(platform) : 'web',
          updatedAt: now()
        },
        $setOnInsert: {
          createdAt: now()
        }
      },
      { upsert: true }
    );
  }

  async function createNotification({ userId, title, body, data, channel }) {
    if (!userId) throw new Error('Missing userId');

    await ensureIndexes();
    const { notifications } = getCollections();

    const cleanData = data && typeof data === 'object' ? { ...data } : {};
    delete cleanData.skipEmail;
    delete cleanData.awaitEmail;

    const doc = {
      userId: String(userId),
      title: String(title || ''),
      body: String(body || ''),
      data: cleanData,
      channel: channel ? String(channel) : 'push',
      read: false,
      createdAt: now()
    };

    const result = await notifications.insertOne(doc);
    return { id: String(result.insertedId), ...doc };
  }

  async function sendEmailForNotification(userId, notification, { title, body, data }) {
    let collections;
    try {
      collections = getCollections();
    } catch {
      return { sent: false, reason: 'db_unavailable' };
    }

    const { users, preferences, notifications } = collections;
    const recipient = await users.findOne(idFilter(userId), {
      projection: { email: 1, name: 1, isDisabled: 1 }
    });
    if (!recipient || !recipient.email || recipient.isDisabled === true) {
      return { sent: false, reason: 'no_recipient_email' };
    }

    if (typeof preferences?.findOne === 'function') {
      const pref = await preferences.findOne({ recipientId: String(userId) }).catch(() => null);
      if (pref && pref.emailEnabled === false && !(data && data.isCritical)) {
        return { sent: false, reason: 'email_disabled_by_preference' };
      }
    }

    const cfg = getConfig();
    const senderEmail = (cfg.smtp && (cfg.smtp.fromEmail || cfg.smtp.user)) || 'driveportz3@gmail.com';
    const mail = buildNotificationEmail({
      recipientName: recipient.name || '',
      recipientEmail: recipient.email,
      senderEmail,
      title,
      body,
      data,
      frontendUrl: cfg.frontendUrl,
    });

    let mailResult;
    try {
      mailResult = await dispatchEmail({
        to: recipient.email,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
    } catch (err) {
      const errorMessage = String(err && err.message ? err.message : err).slice(0, 240);
      console.error('Notification email delivery failed:', { userId: String(userId), to: recipient.email, error: errorMessage });
      if (notification?.id) {
        try {
          const filter = ObjectId.isValid(String(notification.id))
            ? { _id: new ObjectId(String(notification.id)) }
            : { _id: notification.id };
          await notifications.updateOne(filter, {
            $set: {
              emailSent: false,
              emailRecipient: String(recipient.email),
              emailError: errorMessage,
            }
          });
        } catch {
          // Non-fatal if DB closed during shutdown/tests
        }
      }
      throw err;
    }

    if (mailResult && mailResult.success !== false && notification?.id) {
      try {
        const filter = ObjectId.isValid(String(notification.id))
          ? { _id: new ObjectId(String(notification.id)) }
          : { _id: notification.id };
        await notifications.updateOne(filter, {
          $set: {
            emailSent: true,
            emailRecipient: String(recipient.email),
            emailSentAt: now(),
          }
        });
      } catch {
        // Non-fatal if DB closed during shutdown/tests
      }
    }

    return { sent: true, to: recipient.email, mailResult };
  }

  async function notifyUser(userId, { title, body, data, skipEmail = false, awaitEmail = false }) {
    const shouldSkipEmail = Boolean(skipEmail || (data && data.skipEmail));
    const shouldAwaitEmail = Boolean(awaitEmail || (data && data.awaitEmail));
    const notification = await createNotification({ userId, title, body, data, channel: 'push' });

    const dispatchEmailSafely = async () => {
      try {
        return await sendEmailForNotification(userId, notification, { title, body, data });
      } catch (err) {
        console.warn('Notification email dispatch warning:', err && err.message ? err.message : err);
        return { sent: false, error: err && err.message };
      }
    };

    let emailResult = null;
    if (!shouldSkipEmail) {
      if (shouldAwaitEmail) {
        emailResult = await dispatchEmailSafely();
      } else {
        defer(dispatchEmailSafely);
      }
    }

    // Attempt Firebase send if initialized
    const firebaseApp = firebaseInit(config);
    if (!firebaseApp) {
      return { ok: true, stored: true, pushed: false, reason: 'firebase_not_initialized', notification, emailResult };
    }

    const { deviceTokens } = getCollections();
    const tokens = await deviceTokens
      .find({ userId: String(userId) })
      .project({ token: 1, _id: 0 })
      .toArray();

    const tokenList = tokens.map((t) => t.token).filter(Boolean);

    const pushResult = await firebaseSendToTokens(tokenList, {
      notification: {
        title: String(title || 'Digital Twin'),
        body: String(body || '')
      },
      data: {
        ...(data && typeof data === 'object' ? Object.fromEntries(Object.entries(data).map(([k, v]) => [String(k), String(v)])) : {}),
        notificationId: String(notification.id)
      }
    });

    return { ok: true, stored: true, pushed: pushResult.ok, pushResult, notification, emailResult };
  }

  async function listNotifications(userId, limit = 50) {
    const { notifications } = getCollections();
    const docs = await notifications
      .find({ userId: String(userId) })
      .sort({ createdAt: -1 })
      .limit(Math.max(1, Math.min(Number(limit) || 50, 200)))
      .toArray();

    return docs.map((n) => ({
      id: String(n._id),
      title: n.title,
      body: n.body,
      data: n.data,
      channel: n.channel,
      read: Boolean(n.read),
      emailSent: Boolean(n.emailSent),
      emailRecipient: n.emailRecipient || null,
      createdAt: n.createdAt
    }));
  }

  async function markNotificationRead(userId, notificationId) {
    const { notifications } = getCollections();
    await notifications.updateOne(
      { _id: new ObjectId(String(notificationId)), userId: String(userId) },
      { $set: { read: true, readAt: now() } }
    );
  }

  async function markAllNotificationsRead(userId) {
    const { notifications } = getCollections();
    await notifications.updateMany(
      { userId: String(userId), read: { $ne: true } },
      { $set: { read: true, readAt: now() } }
    );
  }

  async function getUnreadCount(userId) {
    const { notifications } = getCollections();
    return await notifications.countDocuments({
      userId: String(userId),
      read: { $ne: true }
    });
  }

  return {
    upsertDeviceToken,
    createNotification,
    notifyUser,
    listNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    getUnreadCount
  };
}

const defaultNotifier = createNotificationNotifier();

module.exports = {
  ...defaultNotifier,
  createNotificationNotifier,
  buildNotificationEmail,
};
