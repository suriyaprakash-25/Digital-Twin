const { getDb } = require('../db');
const { ValidationError } = require('../core/errors');
const { asString, safeSearchRegex } = require('../core/text');
const { parsePagination } = require('../core/pagination');
const { ResaleWaitlistRepository, WAITLIST_COLLECTION } = require('../repositories/ResaleWaitlistRepository');
const WAITLIST_SUCCESS_MESSAGE = "You're on the list! We'll notify you when the Premium Vehicle Report launches.";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_CONTACT_METHODS = new Set(['EMAIL', 'PHONE', 'WHATSAPP']);
const ALLOWED_INTEREST_TYPES = new Set([
  'PREMIUM_RESALE_REPORT',
  'BUYER_VERIFICATION',
  'VALUATION_INSIGHTS',
  'GENERAL',
]);

function normalizeEmail(raw) {
  const email = asString(raw, { maxLength: 160 }).toLowerCase();
  if (!email || !EMAIL_REGEX.test(email)) {
    throw new ValidationError('Please enter a valid email address');
  }
  return email;
}

function normalizePhone(raw) {
  const trimmed = asString(raw, { maxLength: 32 });
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    throw new ValidationError('Please enter a valid phone number (10 to 15 digits)');
  }
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
}

function validateWaitlistInput(input = {}) {
  const name = asString(input.name, { maxLength: 120 });
  if (!name || name.length < 2) {
    throw new ValidationError('Full name is required');
  }

  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const vehicleId = asString(input.vehicleId, { maxLength: 80 }) || null;

  const rawInterest = asString(input.interestType, { maxLength: 60 }).toUpperCase();
  const interestType = ALLOWED_INTEREST_TYPES.has(rawInterest) ? rawInterest : 'PREMIUM_RESALE_REPORT';

  const rawContact = asString(input.preferredContactMethod, { maxLength: 30 }).toUpperCase();
  const preferredContactMethod = ALLOWED_CONTACT_METHODS.has(rawContact) ? rawContact : 'WHATSAPP';

  const source = asString(input.source, { maxLength: 80 }) || 'resale_report';

  return {
    name,
    email,
    phone,
    vehicleId,
    interestType,
    preferredContactMethod,
    source,
  };
}

async function ensureResaleWaitlistIndexes(dbInstance) {
  const db = dbInstance || getDb();
  const collection = db.collection(WAITLIST_COLLECTION);
  await Promise.all([
    collection.createIndex({ email: 1, vehicleId: 1 }, { unique: true }),
    collection.createIndex({ userId: 1, createdAt: -1 }),
    collection.createIndex({ createdAt: -1 }),
  ]);
}

function toWaitlistPublicView(doc) {
  return {
    id: String(doc._id),
    userId: doc.userId || null,
    name: doc.name,
    email: doc.email,
    phone: doc.phone,
    vehicleId: doc.vehicleId || null,
    interestType: doc.interestType || 'PREMIUM_RESALE_REPORT',
    preferredContactMethod: doc.preferredContactMethod || 'WHATSAPP',
    source: doc.source || 'resale_report',
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

function createResaleWaitlistService({ waitlistRepo, repos, getRepos, db, now = () => new Date() } = {}) {
  const resolveRepo = () => {
    if (waitlistRepo) return waitlistRepo;
    if (repos && repos.resaleWaitlist) return repos.resaleWaitlist;
    if (getRepos) return getRepos().resaleWaitlist;
    return new ResaleWaitlistRepository(db || getDb());
  };

  async function joinWaitlist({ user = null, input = {} } = {}) {
    // Always validate input before acquiring a DB/repository handle so invalid payloads fail 400 cleanly.
    const clean = validateWaitlistInput(input);
    const repo = resolveRepo();
    const userId = user && user.id ? String(user.id) : null;

    const existing = await repo.findByEmailAndVehicle(clean.email, clean.vehicleId);
    if (existing) {
      return {
        success: true,
        alreadyJoined: true,
        message: WAITLIST_SUCCESS_MESSAGE,
        entry: toWaitlistPublicView(existing),
      };
    }

    const timestamp = now();
    const doc = {
      userId,
      ...clean,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    try {
      const result = await repo.insertEntry(doc);
      return {
        success: true,
        alreadyJoined: false,
        message: WAITLIST_SUCCESS_MESSAGE,
        entry: toWaitlistPublicView({ _id: result.insertedId, ...doc }),
      };
    } catch (err) {
      if (err && err.code === 11000) {
        const dupe = await repo.findByEmailAndVehicle(clean.email, clean.vehicleId);
        return {
          success: true,
          alreadyJoined: true,
          message: WAITLIST_SUCCESS_MESSAGE,
          entry: dupe ? toWaitlistPublicView(dupe) : null,
        };
      }
      throw err;
    }
  }

  async function listForUser(user) {
    if (!user || !user.id) return [];
    const rows = await resolveRepo().listByUserId(user.id, 50);
    return rows.map(toWaitlistPublicView);
  }

  async function listForAdmin(query = {}) {
    const page = parsePagination(query, { defaultLimit: 25, maxLimit: 100 });
    const filter = {};
    const regex = safeSearchRegex(asString(query.search));
    if (regex) {
      filter.$or = [{ name: regex }, { email: regex }, { phone: regex }, { vehicleId: regex }];
    }
    const { items: rows, total } = await resolveRepo().listPage(filter, { skip: page.skip, limit: page.limit });
    return {
      entries: rows.map(toWaitlistPublicView),
      total,
      page: page.page,
      limit: page.limit,
      totalPages: Math.max(1, Math.ceil(total / page.limit)),
    };
  }

  return { joinWaitlist, listForUser, listForAdmin };
}

module.exports = {
  WAITLIST_COLLECTION,
  WAITLIST_SUCCESS_MESSAGE,
  normalizeEmail,
  normalizePhone,
  validateWaitlistInput,
  ensureResaleWaitlistIndexes,
  toWaitlistPublicView,
  createResaleWaitlistService,
};
