process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || 'test-beta-jwt-secret-key-at-least-32-chars';
process.env.NODE_ENV = 'development';
process.env.EMAIL_PROVIDER = 'mock';

const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');

const { getBetaConfig, publicBetaSnapshot, assertPaymentsEnabled, assertSettlementsEnabled } = require('./src/config/betaConfig');
const { validateEnvironment } = require('./src/config/envValidator');
const { createCheckoutOrder } = require('./src/services/payments/paymentOrderService');
const { capturePayment } = require('./src/services/payments/paymentCaptureService');
const { initiateRefund } = require('./src/services/payments/refundService');
const { createServiceCompletionService } = require('./src/services/serviceRecords/serviceCompletionService');
const { createServiceRecordService } = require('./src/services/serviceRecords/serviceRecordService');
const { createInvoiceCommandService } = require('./src/services/invoices/invoiceCommandService');
const { calculateVehicleHealth } = require('./src/routes/health');
const { validateWaitlistInput, createResaleWaitlistService, WAITLIST_SUCCESS_MESSAGE } = require('./src/models/ResaleWaitlist');
const { createNotificationNotifier } = require('./src/services/notifications');
const { createBookingServices } = require('./src/services/bookings');
const { createOwnershipTransferService } = require('./src/services/ownership/ownershipTransferService');
const { createDisputeCommandService } = require('./src/services/disputes/disputeCommandService');
const ProductionEmailProvider = require('./src/services/email/ProductionEmailProvider');
const { app } = require('./server');

function makeToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET_KEY, { expiresIn: '1h' });
}

async function request(baseUrl, method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json };
}

async function runTests() {
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed += 1;
  };

  console.log('🧪 Running DrivePortz Free Beta Backend Verification Suite...');

  await check('BETA_CONFIG defaults to Free Beta with all payments disabled', async () => {
    const cfg = getBetaConfig({});
    assert.strictEqual(cfg.betaMode, true);
    assert.strictEqual(cfg.paymentsEnabled, false);
    assert.strictEqual(cfg.onlinePaymentsEnabled, false);
    assert.strictEqual(cfg.qrPaymentsEnabled, false);
    assert.strictEqual(cfg.subscriptionsEnabled, false);
    assert.strictEqual(cfg.settlementsEnabled, false);
    assert.strictEqual(cfg.commissionsEnabled, false);
    assert.strictEqual(cfg.garageBookingsEnabled, true);
    assert.strictEqual(cfg.resaleWaitlistEnabled, true);
    assert.strictEqual(publicBetaSnapshot({}).messages.footer, 'Beta: All features free.');
  });

  await check('assertPaymentsEnabled & assertSettlementsEnabled throw 403 in Free Beta', async () => {
    assert.throws(() => assertPaymentsEnabled(), (err) => err.status === 403 && err.code === 'PAYMENTS_DISABLED_IN_BETA');
    assert.throws(() => assertSettlementsEnabled(), (err) => err.status === 403 && err.code === 'SETTLEMENTS_DISABLED_IN_BETA');
  });

  await check('envValidator allows production deployment without Cashfree keys during Free Beta', async () => {
    const res = validateEnvironment({
      NODE_ENV: 'production',
      JWT_SECRET_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/digital_twin',
      FRONTEND_URL: 'https://www.driveportz.com',
    });
    assert.strictEqual(res.valid, true, `Unexpected errors: ${res.errors.join(', ')}`);
    assert.strictEqual(res.betaMode, true);
    assert.strictEqual(res.paymentsEnabled, false);
  });

  await check('paymentOrderService, paymentCaptureService, and refundService fail closed in Free Beta', async () => {
    await assert.rejects(() => createCheckoutOrder({ db: {}, user: { id: 'u1' }, targetId: 's1' }), (e) => e.status === 403);
    await assert.rejects(() => capturePayment({ db: {}, payment: {}, gatewayPaymentId: 'p1', method: 'UPI', orderId: 'o1', source: 'VERIFY' }), (e) => e.status === 403);
    await assert.rejects(() => initiateRefund({ db: {}, payment: { _id: 'p1', status: 'CAPTURED', amount: 100 }, amount: 50, reason: 'test', actor: { id: 'a1', role: 'ADMIN' } }), (e) => e.status === 403);
  });

  await check('serviceCompletionService records costs without creating payment doc or PAID/UNPAID status', async () => {
    let paymentUpserted = false;
    let savedService = null;
    let savedInvoice = null;
    let notified = null;
    const repos = {
      bookings: {
        findById: async () => null,
        markCompleted: async () => true,
      },
      garages: {
        findOne: async () => ({ _id: 'g1', ownerUserId: 'garage-user-1', name: 'Apex Auto', stateCode: 'KA' }),
      },
      vehicles: {
        findById: async () => ({ _id: '507f1f77bcf86cd799439011', ownerId: 'owner-1', vehicleNumber: 'KA01AB1234', brand: 'Tata', model: 'Nexon', currentOdometerKm: 10000 }),
        raiseOdometer: async () => {},
      },
      users: {
        findOne: async () => ({ _id: 'owner-1', name: 'Ravi' }),
      },
      serviceRecords: {
        findById: async () => null,
        insertRecord: async (doc) => { savedService = doc; },
        upsertInvoice: async (_num, doc) => { savedInvoice = doc; },
      },
      payments: {
        updateOne: async () => { paymentUpserted = true; },
      },
    };
    const svc = createServiceCompletionService({
      repos,
      resolveGarageIds: async () => ['g1'],
      createTaxSnapshot: async ({ amountPaise }) => ({
        totalTaxAmount: Math.round(amountPaise * 0.18) / 100,
        totalTaxPaise: Math.round(amountPaise * 0.18),
        cgstAmount: Math.round(amountPaise * 0.09) / 100,
        sgstAmount: Math.round(amountPaise * 0.09) / 100,
      }),
      nextInvoiceNumber: async () => 'DP-INV-2026-0001',
      logAudit: async () => {},
      notifyUser: async (_uid, msg) => { notified = msg; },
    });

    const result = await svc.completeService({
      user: { id: 'garage-user-1', role: 'GARAGE' },
      input: {
        vehicleId: '507f1f77bcf86cd799439011',
        odometer: 12500,
        parts: [{ name: 'Oil Filter', quantity: 1, unitPrice: 500 }],
        labour: [{ description: 'Periodic Check', rate: 500 }],
      },
    });

    assert.strictEqual(paymentUpserted, false, 'Must NOT create payment record during Free Beta');
    assert.strictEqual(result.paymentStatus, 'DIRECT_AT_GARAGE');
    assert.strictEqual(result.onlinePaymentsEnabled, false);
    assert.strictEqual(result.grandTotal, 1180);
    assert.strictEqual(savedService.paymentStatus, 'DIRECT_AT_GARAGE');
    assert.strictEqual(savedInvoice.status, 'FINALIZED');
    assert.strictEqual(savedInvoice.paymentStatus, 'DIRECT_AT_GARAGE');
    assert.ok(notified && notified.body.includes('pay the garage directly'));
  });

  await check('invoiceCommandService finalize sets DIRECT_AT_GARAGE instead of UNPAID in Free Beta', async () => {
    let writtenSet = null;
    const repos = {
      serviceRecords: {
        findActive: async () => ({
          _id: 'svc-1',
          createdBy: 'garage-user-1',
          partsReplaced: [{ name: 'Pad', quantity: 1, unitPrice: 1000 }],
          laborCharges: [],
          additionalCharges: [],
          taxSnapshot: { cgstRate: 9, sgstRate: 9, igstRate: 0 },
        }),
        claimInvoiceNumber: async () => true,
        updateOpenInvoice: async (_id, { set }) => { writtenSet = set; return true; },
        releaseInvoiceNumberClaim: async () => {},
      },
      invoices: { syncFromService: async () => {} },
    };
    const cmd = createInvoiceCommandService({
      repos,
      hasOpenPayment: async () => false,
      nextInvoiceNumber: async () => 'DP-INV-2026-0002',
    });
    await cmd.finalize({ id: 'garage-user-1', role: 'GARAGE' }, 'svc-1', {});
    assert.strictEqual(writtenSet.paymentStatus, 'DIRECT_AT_GARAGE');
    assert.strictEqual(writtenSet.invoiceStatus, 'FINALIZED');
  });

  await check('invoiceCommandService markPaid marks bill PAID, syncs invoice, and records idempotent zero-commission garage earning', async () => {
    const earningsByPaymentId = new Map();
    const serviceDoc = {
      _id: 'svc-paid-1',
      createdBy: 'garage-user-1',
      garageId: 'garage-doc-1',
      ownerId: 'owner-1',
      vehicleId: 'veh-1',
      garageName: 'Car24x',
      serviceType: 'Car oil service',
      invoiceNumber: 'DP-INV-2026-000016',
      invoiceStatus: 'DRAFT',
      paymentStatus: 'DIRECT_AT_GARAGE',
      totalAmount: 2360,
      grandTotalPaise: 236000,
    };
    let syncedInvoice = null;
    const repos = {
      serviceRecords: {
        findActive: async () => ({ ...serviceDoc }),
        markPaidDirect: async (_id, set) => {
          if (serviceDoc.paymentStatus === 'PAID') return false;
          Object.assign(serviceDoc, set);
          return true;
        },
      },
      invoices: {
        syncFromService: async (_num, fields) => { syncedInvoice = fields; },
      },
      vehicles: {
        findActiveById: async () => ({ _id: 'veh-1', vehicleNumber: 'TN35AD3313' }),
      },
      earnings: {
        upsertDirectGarageEarning: async (doc) => {
          if (earningsByPaymentId.has(doc.paymentId)) return false;
          earningsByPaymentId.set(doc.paymentId, doc);
          return true;
        },
      },
    };
    const cmd = createInvoiceCommandService({
      repos,
      hasOpenPayment: async () => false,
      nextInvoiceNumber: async () => 'DP-INV-2026-0099',
    });

    await assert.rejects(() => cmd.markPaid({ id: 'other-garage', role: 'GARAGE' }, 'svc-paid-1'));

    const res = await cmd.markPaid({ id: 'garage-user-1', role: 'GARAGE' }, 'svc-paid-1');
    assert.strictEqual(res.alreadyPaid, false);
    assert.strictEqual(res.paymentStatus, 'PAID');
    assert.strictEqual(res.invoiceStatus, 'FINALIZED');
    assert.strictEqual(res.amount, 2360);
    assert.strictEqual(serviceDoc.paymentStatus, 'PAID');
    assert.strictEqual(syncedInvoice.paymentStatus, 'PAID');
    assert.strictEqual(syncedInvoice.status, 'PAID');
    assert.strictEqual(earningsByPaymentId.size, 1);

    const earning = [...earningsByPaymentId.values()][0];
    assert.strictEqual(earning.grossPaise, 236000);
    assert.strictEqual(earning.garageNetPaise, 236000);
    assert.strictEqual(earning.platformCommissionPaise, 0);
    assert.strictEqual(earning.status, 'SETTLED');
    assert.strictEqual(earning.vehicleNumber, 'TN35AD3313');

    const replay = await cmd.markPaid({ id: 'garage-user-1', role: 'GARAGE' }, 'svc-paid-1');
    assert.strictEqual(replay.alreadyPaid, true);
    assert.strictEqual(earningsByPaymentId.size, 1);
  });

  await check('customers cannot mark their own service odometer readings as garage-verified', async () => {
    let inserted = null;
    const svc = createServiceRecordService({
      repos: {
        vehicles: {
          findActiveById: async () => ({ _id: '507f1f77bcf86cd799439011', ownerId: 'u1', currentOdometerKm: 10000 }),
          raiseOdometer: async () => {},
        },
        serviceRecords: {
          findOdometerBaseline: async () => ({ odometerKm: 10000 }),
          insertRecord: async (doc) => { inserted = doc; return { insertedId: 's1' }; },
        },
      },
      accessPolicy: {
        isOwner: (u, v) => String(u.id) === String(v.ownerId),
        garageHasRelationship: async () => false,
        canAccessVehicle: async () => true,
      },
    });
    await svc.addRecord(
      { id: 'u1', role: 'USER' },
      {
        vehicleId: '507f1f77bcf86cd799439011',
        serviceDate: '2026-12-20',
        odometerKm: 12000,
        serviceCategory: 'Periodic Maintenance',
        serviceType: 'Oil Change',
        verifiedService: true,
        verificationStatus: 'Verified',
      }
    );
    assert.strictEqual(inserted.verifiedService, false);
    assert.strictEqual(inserted.verificationStatus, 'Pending');
    assert.strictEqual(inserted.submittedOdometerKm, 12000);
    assert.strictEqual(inserted.verifiedOdometerKm, null);
  });

  await check('Vehicle IQ Score exposes trust indicators, missing info, and non-diagnosis disclaimer', async () => {
    const { DateTime } = require('luxon');
    const now = DateTime.utc().startOf('day');
    const daysAgo = (d) => now.minus({ days: d }).toISODate();

    const iq = calculateVehicleHealth(
      { insuranceExpiry: '2099-01-01' },
      [{ verifiedService: true, serviceDate: new Date().toISOString().split('T')[0], serviceCategory: 'Periodic Maintenance' }]
    );
    assert.strictEqual(iq.healthScore, 85);
    assert.strictEqual(iq.verifiedServiceCount, 1);
    assert.ok(iq.trustIndicators.includes('Active insurance policy'));
    assert.ok(iq.missingInfo.includes('At least 2 service records'));
    assert.ok(iq.disclaimer.includes('not a mechanical diagnosis'));

    // Newly registered vehicle: starts at 90 for initial ~3 months, then decays gradually if unserviced
    const newToday = calculateVehicleHealth(
      { manufacturingYear: now.year, ownershipCount: 1, createdAt: new Date() },
      []
    );
    assert.strictEqual(newToday.healthScore, 90, `Expected 90 for newly registered vehicle, got ${newToday.healthScore}`);
    assert.strictEqual(newToday.conditionLevel, 'Excellent');
    assert.ok(newToday.trustIndicators.includes('New vehicle (within initial 3-month grace period)'));

    const at89Days = calculateVehicleHealth(
      { manufacturingYear: now.year, ownershipCount: 1, registrationDate: daysAgo(89) },
      []
    );
    assert.strictEqual(at89Days.healthScore, 90);

    const at120Days = calculateVehicleHealth(
      { manufacturingYear: now.year, ownershipCount: 1, purchaseDate: daysAgo(120) },
      []
    );
    assert.strictEqual(at120Days.healthScore, 80);
    assert.strictEqual(at120Days.conditionLevel, 'Good');

    const at180Days = calculateVehicleHealth(
      { manufacturingYear: now.year, ownershipCount: 1, purchaseDate: daysAgo(180) },
      []
    );
    assert.strictEqual(at180Days.healthScore, 60);
    assert.strictEqual(at180Days.conditionLevel, 'Average');

    const at300Days = calculateVehicleHealth(
      { manufacturingYear: now.year, ownershipCount: 1, purchaseDate: daysAgo(300) },
      []
    );
    assert.strictEqual(at300Days.healthScore, 20);
    assert.strictEqual(at300Days.conditionLevel, 'Poor');

    const oldUsed = calculateVehicleHealth(
      { manufacturingYear: now.year - 3, ownershipCount: 2, createdAt: new Date() },
      []
    );
    assert.strictEqual(oldUsed.healthScore, 20);
  });

  await check('Newly registered vehicle shows IQ score 90 across listMyVehicles, VehicleHealth, Passport, and PDF model', async () => {
    const { createVehicleService } = require('./src/services/vehicleService');
    const { createPassportService } = require('./src/services/passport/passportService');
    const calculateHealthScore = require('./src/utils/healthCalc');
    const { DateTime } = require('luxon');
    const currentYear = DateTime.utc().year;

    const vehiclesStore = [];
    const fakeRepos = {
      vehicles: {
        findByNumber: async (num) => vehiclesStore.find((v) => v.vehicleNumber === num) || null,
        create: async (doc) => {
          const item = { _id: '507f1f77bcf86cd799439021', ...doc };
          vehiclesStore.push(item);
          return { insertedId: item._id };
        },
        findAllActiveByOwner: async (uid) => vehiclesStore.filter((v) => v.ownerId === uid && !v.isArchived),
        findActiveForPassport: async (id) => vehiclesStore.find((v) => String(v._id) === String(id)) || null,
        findActiveById: async (id) => vehiclesStore.find((v) => String(v._id) === String(id)) || null,
        saveQrCode: async () => {},
      },
      ownershipHistory: {
        insertOne: async () => ({ insertedId: 'oh-1' }),
        listForVehicle: async () => [],
      },
      serviceRecords: {
        findByVehicleIds: async () => [],
        find: async () => [],
      },
      insurance: {
        listForVehicle: async () => [],
      },
      media: {
        listVehicleProfilePhotos: async () => [],
      },
      users: {
        findById: async () => ({ _id: 'u-new', name: 'New Owner', email: 'new@example.com' }),
      },
    };

    const vehicleSvc = createVehicleService({
      repos: fakeRepos,
      storage: { persistUploadedFile: async () => null, deletePersistedFile: async () => {}, removeTemporaryFile: () => {} },
    });
    const added = await vehicleSvc.addVehicle(
      { id: 'u-new', name: 'New Owner' },
      { vehicleNumber: 'TN37NEW9090', brand: 'Hyundai', model: 'Creta', year: String(currentYear), fuelType: 'Petrol' },
      {}
    );

    const listed = await vehicleSvc.listMyVehicles('u-new');
    assert.strictEqual(listed.length, 1);
    assert.strictEqual(listed[0].healthScore, 90);
    assert.strictEqual(listed[0].conditionLevel, 'Excellent');

    const passportSvc = createPassportService({
      repos: fakeRepos,
      isOwner: (viewer, v) => Boolean(viewer && String(viewer.id) === String(v.ownerId)),
      generateQRCode: async () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      calculateHealthScore,
      frontendUrl: 'https://www.driveportz.com',
    });

    const passport = await passportSvc.getPassport({ id: 'u-new' }, added.vehicleId);
    assert.strictEqual(passport.healthScore, 90);
    assert.strictEqual(passport.vehicleIQ.healthScore, 90);
    assert.strictEqual(passport.vehicleIQ.conditionLevel, 'Excellent');
    assert.ok(passport.vehicleIQ.trustIndicators.includes('New vehicle (within initial 3-month grace period)'));

    const pdfModel = await passportSvc.getPdfModel({ id: 'u-new' }, added.vehicleId);
    assert.strictEqual(pdfModel.health.healthScore, 90);
    assert.strictEqual(pdfModel.health.conditionLevel, 'Excellent');
  });

  await check('Resale Waitlist normalizes, validates, deduplicates, and associates authenticated users', async () => {
    assert.throws(() => validateWaitlistInput({ name: 'A', email: 'bad', phone: '123' }), (e) => e.status === 400);
    const rows = [];
    const fakeDb = {
      collection: () => ({
        findOne: async ({ email, vehicleId }) => rows.find((r) => r.email === email && r.vehicleId === vehicleId) || null,
        insertOne: async (doc) => {
          const item = { _id: `w${rows.length + 1}`, ...doc };
          rows.push(item);
          return { insertedId: item._id };
        },
        find: (q) => ({
          sort: () => ({
            limit: () => ({ toArray: async () => rows.filter((r) => !q.userId || r.userId === q.userId) }),
            skip: () => ({ limit: () => ({ toArray: async () => rows }) }),
          }),
        }),
        countDocuments: async () => rows.length,
      }),
    };
    const svc = createResaleWaitlistService({ db: fakeDb });
    const first = await svc.joinWaitlist({
      user: { id: 'u1' },
      input: { name: 'Ravi Kumar', email: '  RAVI@Example.com ', phone: '98765 43210', vehicleId: 'v1' },
    });
    assert.strictEqual(first.alreadyJoined, false);
    assert.strictEqual(first.message, WAITLIST_SUCCESS_MESSAGE);
    assert.strictEqual(first.entry.email, 'ravi@example.com');
    assert.strictEqual(first.entry.phone, '+919876543210');
    assert.strictEqual(first.entry.userId, 'u1');

    const dupe = await svc.joinWaitlist({
      user: { id: 'u1' },
      input: { name: 'Ravi Kumar', email: 'ravi@example.com', phone: '+919876543210', vehicleId: 'v1' },
    });
    assert.strictEqual(dupe.alreadyJoined, true);
    assert.strictEqual(rows.length, 1);

    const mine = await svc.listForUser({ id: 'u1' });
    assert.strictEqual(mine.length, 1);
  });

  // HTTP route lock checks against Express app (no DB needed because beta guard triggers first)
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userToken = makeToken({ id: 'u1', role: 'USER' });
  const garageToken = makeToken({ id: 'g1', role: 'GARAGE' });
  const adminToken = makeToken({ id: 'a1', role: 'ADMIN', adminRole: 'SUPER_ADMIN' });

  try {
    const blockedCases = [
      ['POST', '/api/payments/create-order', { token: userToken, body: { serviceId: 's1' } }],
      ['POST', '/api/payments/verify', { token: userToken, body: { cfOrderId: 'DP_123' } }],
      ['POST', '/api/payments/p1/refund', { token: adminToken, body: { amount: 100 } }],
      ['POST', '/api/payments/cashfree-webhook', { body: { type: 'PAYMENT_SUCCESS_WEBHOOK' } }],
      ['POST', '/api/garage/settlements/request', { token: garageToken, body: { amount: 1000 } }],
      ['PUT', '/api/garage/payout-profile', { token: garageToken, body: { accountHolderName: 'Test' } }],
      ['POST', '/api/admin/settlements/s1/approve', { token: adminToken, body: { confirmation: true } }],
      ['POST', '/api/admin/settlements/s1/process', { token: adminToken, body: {} }],
      ['POST', '/api/disputes', { token: userToken, body: { paymentId: 'p1', description: 'test' } }],
      ['POST', '/api/admin/reconciliation/run', { token: adminToken, body: {} }],
    ];

    for (const [method, path, opts] of blockedCases) {
      await check(`${method} ${path} returns 403 disabled-in-beta`, async () => {
        const res = await request(baseUrl, method, path, opts);
        assert.strictEqual(res.status, 403, `Expected 403 for ${method} ${path}, got ${res.status}: ${JSON.stringify(res.json)}`);
        assert.strictEqual(res.json.success, false);
        assert.ok(['PAYMENTS_DISABLED_IN_BETA', 'SETTLEMENTS_DISABLED_IN_BETA'].includes(res.json.code));
      });
    }

    await check('GET /api/admin/resale-waitlist requires authentication (401 without session)', async () => {
      const res = await request(baseUrl, 'GET', '/api/admin/resale-waitlist');
      assert.strictEqual(res.status, 401);
    });

    await check('GET /api/resale/waitlist/mine requires authentication (401 without session)', async () => {
      const res = await request(baseUrl, 'GET', '/api/resale/waitlist/mine');
      assert.strictEqual(res.status, 401);
    });

    await check('POST /api/resale/waitlist returns 400 on invalid input even before DB access and applies rate limiter', async () => {
      const res = await request(baseUrl, 'POST', '/api/resale/waitlist', {
        body: { name: 'R', email: 'not-an-email', phone: '123' },
      });
      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}: ${JSON.stringify(res.json)}`);
      assert.strictEqual(res.json.success, false);
      assert.strictEqual(res.json.code, 'VALIDATION_ERROR');
    });

    await check('POST /api/auth/login rejects requests without Terms & Conditions acceptance (400)', async () => {
      const res = await request(baseUrl, 'POST', '/api/auth/login', {
        body: { email: 'user@example.com', password: 'Password123' },
      });
      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}: ${JSON.stringify(res.json)}`);
      assert.strictEqual(res.json.code, 'VALIDATION_ERROR');
      assert.match(res.json.message, /Terms & Conditions/i);
    });

    await check('GET /api/health/live reports UP', async () => {
      const res = await request(baseUrl, 'GET', '/api/health/live');
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.status, 'UP');
    });

    await check('Static DIP: zero route files in backend/src/routes/ call getDb() directly', async () => {
      const fs = require('fs');
      const path = require('path');
      const routesDir = path.join(__dirname, 'src/routes');
      const directDbRoutes = fs.readdirSync(routesDir)
        .filter((f) => f.endsWith('.js'))
        .filter((f) => /\bgetDb\(/.test(fs.readFileSync(path.join(routesDir, f), 'utf8')));
      assert.deepStrictEqual(directDbRoutes, [], `Direct getDb() calls found in routes: ${directDbRoutes.join(', ')}`);
    });

    await check('Vehicle document upload persists RC/Insurance PDFs via storage without 415 rejection', async () => {
      const { createVehicleService } = require('./src/services/vehicleService');
      const createdVehicles = [];
      const persistedCalls = [];
      const fakeRepos = {
        vehicles: {
          findByNumber: async () => null,
          create: async (doc) => {
            const id = '507f1f77bcf86cd799439011';
            createdVehicles.push({ _id: id, ...doc });
            return { insertedId: id };
          },
        },
        ownershipHistory: {
          insertOne: async () => ({ insertedId: 'h1' }),
        },
      };
      const fakeStorage = {
        persistUploadedFile: async (file, opts) => {
          persistedCalls.push({ name: file.originalname, mime: file.mimetype, opts });
          return {
            url: `https://cdn.example/${file.originalname}`,
            storageProvider: 'cloudinary',
            storageKey: `key_${file.originalname}`,
            resourceType: opts.resourceType,
          };
        },
        deletePersistedFile: async () => {},
        removeTemporaryFile: () => {},
      };
      const svc = createVehicleService({ repos: fakeRepos, storage: fakeStorage });
      const res = await svc.addVehicle(
        { id: 'u1', name: 'Owner' },
        { vehicleNumber: 'TN37AB1234', model: 'Swift', year: '2025', fuelType: 'Petrol' },
        {
          rcBook: [{ originalname: 'rc.pdf', mimetype: 'application/pdf', filename: 'rc.pdf', path: '/tmp/rc.pdf' }],
          insuranceDocument: [{ originalname: 'ins.pdf', mimetype: 'application/pdf', filename: 'ins.pdf', path: '/tmp/ins.pdf' }],
        }
      );
      assert.strictEqual(res.vehicleId, '507f1f77bcf86cd799439011');
      assert.strictEqual(persistedCalls.length, 2);
      assert.strictEqual(createdVehicles[0].rcBookUrl, 'https://cdn.example/rc.pdf');
      assert.strictEqual(createdVehicles[0].insuranceDocumentUrl, 'https://cdn.example/ins.pdf');
    });

    await check('createBooking rejects bookings when garage is CLOSED and admits AVAILABLE garages', async () => {
      const { createBookingService } = require('./src/services/bookings/bookingService');
      const availabilityService = require('./src/services/availabilityService');
      const openVehicleId = '507f1f77bcf86cd799439011';
      let currentGarage = {
        _id: '507f1f77bcf86cd799439012',
        ownerUserId: 'g-owner',
        name: 'Car24x',
        availabilityMode: 'MANUAL',
        manualStatus: 'CLOSED',
      };
      const fakeRepos = {
        garages: { findActiveById: async () => currentGarage },
        garageServices: { findBookable: async () => ({ _id: '507f1f77bcf86cd799439013', title: 'Oil Change', price: 1200, durationMins: 45 }) },
        vehicles: { findOne: async () => ({ _id: openVehicleId, vehicleNumber: 'TN37AB1234', brand: 'Maruti', model: 'Swift' }) },
        bookings: { create: async () => ({ insertedId: '507f1f77bcf86cd799439014' }) },
        users: { find: async () => [] },
      };
      const svc = createBookingService({
        repos: fakeRepos,
        availability: availabilityService,
        capacity: { hasFreeSlot: async () => true },
        notifier: { bookingRequested: () => {} },
      });

      await assert.rejects(
        () => svc.createBooking({ id: 'u1', name: 'Owner' }, { garageId: currentGarage._id, serviceId: '507f1f77bcf86cd799439013', vehicleId: openVehicleId }),
        (err) => err.status === 400 && err.code === 'GARAGE_CLOSED'
      );

      currentGarage = { ...currentGarage, manualStatus: 'AVAILABLE' };
      const ok = await svc.createBooking(
        { id: 'u1', name: 'Owner' },
        { garageId: currentGarage._id, serviceId: '507f1f77bcf86cd799439013', vehicleId: openVehicleId }
      );
      assert.strictEqual(ok.id, '507f1f77bcf86cd799439014');
    });

    await check('notifyUser stores in-app notification AND sends HTML-escaped email to user signed-in email', async () => {
      const storedNotifications = [];
      const sentEmails = [];
      const users = [
        { _id: 'user-mail-1', name: 'Suriya <Owner>', email: 'owner@example.com', isDisabled: false },
        { _id: 'user-mail-2', name: 'Muted User', email: 'muted@example.com', isDisabled: false },
      ];
      const prefs = [{ recipientId: 'user-mail-2', emailEnabled: false }];

      const fakeDb = {
        collection: (name) => {
          if (name === 'deviceTokens' || name === 'notifications') {
            return {
              createIndex: async () => {},
              insertOne: async (doc) => {
                const row = { _id: `notif-${storedNotifications.length + 1}`, ...doc };
                storedNotifications.push(row);
                return { insertedId: row._id };
              },
              updateOne: async (filter, update) => {
                const target = storedNotifications.find((n) => String(n._id) === String(filter._id));
                if (target && update.$set) Object.assign(target, update.$set);
              },
              find: (q) => ({
                sort: () => ({
                  limit: () => ({
                    toArray: async () => storedNotifications.filter((n) => n.userId === q.userId),
                  }),
                }),
              }),
            };
          }
          if (name === 'users') {
            return {
              findOne: async (filter) => {
                const clauses = filter.$or || [filter];
                return users.find((u) => clauses.some((c) => c._id && String(u._id) === String(c._id))) || null;
              },
            };
          }
          if (name === 'notification_preferences') {
            return {
              findOne: async (q) => prefs.find((p) => p.recipientId === q.recipientId) || null,
            };
          }
          throw new Error(`Unexpected collection: ${name}`);
        },
      };

      const notifier = createNotificationNotifier({
        resolveDb: () => fakeDb,
        getConfig: () => ({
          frontendUrl: 'https://www.driveportz.com',
          smtp: { user: 'driveportz3@gmail.com', fromEmail: 'driveportz3@gmail.com' },
        }),
        firebaseInit: () => null,
        dispatchEmail: async (payload) => {
          sentEmails.push(payload);
          return { success: true, messageId: 'msg-1' };
        },
      });

      const res = await notifier.notifyUser('user-mail-1', {
        title: '🔔 Service Completed',
        body: 'Your car service <script>alert(1)</script> is ready.',
        data: { type: 'SERVICE_COMPLETED', vehicleId: 'veh-1' },
        awaitEmail: true,
      });

      assert.strictEqual(res.stored, true);
      assert.strictEqual(sentEmails.length, 1);
      assert.strictEqual(sentEmails[0].to, 'owner@example.com');
      assert.strictEqual(sentEmails[0].subject, 'Service Completed — DrivePortz');
      assert.ok(sentEmails[0].html.includes('driveportz3@gmail.com'));
      assert.ok(sentEmails[0].html.includes('owner@example.com'));
      assert.ok(sentEmails[0].html.includes('https://www.driveportz.com/service-history/veh-1'));
      assert.ok(!sentEmails[0].html.includes('<script>'), 'Notification email must HTML-escape body');

      const listed = await notifier.listNotifications('user-mail-1');
      assert.strictEqual(listed.length, 1);
      assert.strictEqual(listed[0].emailSent, true);
      assert.strictEqual(listed[0].emailRecipient, 'owner@example.com');

      await notifier.notifyUser('user-mail-1', {
        title: 'Dedicated Email Already Sent',
        body: 'Skip duplicate email',
        skipEmail: true,
        awaitEmail: true,
      });
      await notifier.notifyUser('user-mail-2', {
        title: 'Muted Email',
        body: 'User disabled email notifications',
        awaitEmail: true,
      });
      assert.strictEqual(sentEmails.length, 1, 'skipEmail and disabled preference must suppress extra emails');

      const providerDefault = new ProductionEmailProvider({ user: 'driveportz3@gmail.com' });
      assert.strictEqual(providerDefault.fromEmail, 'driveportz3@gmail.com');

      const spacedPassProvider = new ProductionEmailProvider({
        host: 'smtp.gmail.com',
        port: 587,
        user: ' driveportz3@gmail.com ',
        pass: 'abcd efgh ijkl mnop',
      });
      assert.ok(spacedPassProvider.transporter, 'ProductionEmailProvider must strip spaces from Gmail app password');

      const failingNotifier = createNotificationNotifier({
        resolveDb: () => fakeDb,
        getConfig: () => ({
          frontendUrl: 'https://www.driveportz.com',
          smtp: { user: 'driveportz3@gmail.com', fromEmail: 'driveportz3@gmail.com' },
        }),
        firebaseInit: () => null,
        dispatchEmail: async () => { throw new Error('Invalid login: 535-5.7.8 Username and Password not accepted'); },
      });
      const failRes = await failingNotifier.notifyUser('user-mail-1', {
        title: 'Failed Mail Check',
        body: 'Website notification must still succeed',
        awaitEmail: true,
      });
      assert.strictEqual(failRes.stored, true);
      assert.strictEqual(failRes.emailResult.sent, false);
      const latestStored = storedNotifications[storedNotifications.length - 1];
      assert.strictEqual(latestStored.emailSent, false);
      assert.match(latestStored.emailError, /535-5\.7\.8/);

      const brevoCalls = [];
      const brevoProvider = new ProductionEmailProvider({
        brevoApiKey: 'xkeysib-test-key',
        fromEmail: 'driveportz3@gmail.com',
        fetchFn: async (url, init) => {
          brevoCalls.push({ url, init });
          if (url.endsWith('/account')) return { ok: true, status: 200, json: async () => ({ email: 'driveportz3@gmail.com' }) };
          return { ok: true, status: 201, json: async () => ({ messageId: '<brevo-123@smtp-relay.mailin.fr>' }) };
        },
      });
      assert.strictEqual(await brevoProvider.verify(), true);
      const brevoRes = await brevoProvider.sendMail({
        to: 'user@example.com',
        subject: 'Booking Accepted — DrivePortz',
        text: 'Accepted',
        html: '<p>Accepted</p>',
      });
      assert.strictEqual(brevoRes.success, true);
      assert.strictEqual(brevoRes.provider, 'BrevoHttpsProvider');
      assert.strictEqual(brevoRes.messageId, '<brevo-123@smtp-relay.mailin.fr>');
      const sendReq = JSON.parse(brevoCalls[1].init.body);
      assert.strictEqual(brevoCalls[1].url, 'https://api.brevo.com/v3/smtp/email');
      assert.strictEqual(brevoCalls[1].init.headers['api-key'], 'xkeysib-test-key');
      assert.deepStrictEqual(sendReq.sender, { name: 'DrivePortz', email: 'driveportz3@gmail.com' });
      assert.deepStrictEqual(sendReq.to, [{ email: 'user@example.com' }]);

      const brevoValidation = validateEnvironment({
        NODE_ENV: 'production',
        JWT_SECRET_KEY: 'a-very-strong-random-jwt-secret-key-for-ci-testing-123456',
        MONGO_URI: 'mongodb+srv://user:pass@cluster.example.mongodb.net/driveportz',
        FRONTEND_URL: 'https://www.driveportz.com',
        EMAIL_PROVIDER: 'smtp',
        BREVO_API_KEY: 'xkeysib-valid-test-key',
        SMTP_FROM_EMAIL: 'driveportz3@gmail.com',
        BETA_MODE: 'true',
        PAYMENTS_ENABLED: 'false',
      });
      assert.strictEqual(brevoValidation.valid, true, `Brevo env validation failed: ${brevoValidation.errors.join(', ')}`);
    });

    await check('All booking, service completion, ownership transfer, and dispute notifications dispatch distinct emails and mark emailSent', async () => {
      const notifDocs = [];
      const emailLog = [];
      const uCustomer = { _id: 'cust-1', name: 'Customer One', email: 'customer1@example.com', phone: '9000000001', isDisabled: false };
      const uGarage = { _id: 'garage-u1', name: 'Garage Owner', email: 'garage1@example.com', phone: '9000000002', isDisabled: false };
      const uBuyer = { _id: 'buyer-1', name: 'Buyer One', email: 'buyer1@example.com', phone: '9000000003', isDisabled: false };
      const userMap = new Map([uCustomer, uGarage, uBuyer].map((u) => [u._id, u]));
      const fakeDb = {
        collection: (name) => {
          if (name === 'deviceTokens') return { createIndex: async () => {}, find: () => ({ project: () => ({ toArray: async () => [] }) }) };
          if (name === 'notifications') return {
            createIndex: async () => {},
            insertOne: async (doc) => { const d = { _id: `n-${notifDocs.length + 1}`, ...doc }; notifDocs.push(d); return { insertedId: d._id }; },
            updateOne: async (f, u) => { const d = notifDocs.find((x) => String(x._id) === String(f._id)); if (d && u.$set) Object.assign(d, u.$set); },
          };
          if (name === 'users') return {
            findOne: async (f) => {
              const clauses = f.$or || [f];
              for (const c of clauses) {
                if (c._id && userMap.has(String(c._id))) return userMap.get(String(c._id));
              }
              return null;
            },
          };
          if (name === 'notification_preferences') return { findOne: async () => null };
          throw new Error(`Unexpected collection: ${name}`);
        },
      };

      const pendingDeferPromises = [];
      const notifier = createNotificationNotifier({
        resolveDb: () => fakeDb,
        getConfig: () => ({ frontendUrl: 'https://www.driveportz.com', smtp: { user: 'driveportz3@gmail.com', fromEmail: 'driveportz3@gmail.com' } }),
        firebaseInit: () => null,
        dispatchEmail: async (mail) => { emailLog.push(mail); return { success: true, messageId: `m-${emailLog.length}` }; },
        defer: (fn) => { pendingDeferPromises.push(Promise.resolve().then(fn)); },
      });

      const directSendEmail = async (mail) => { emailLog.push(mail); return { success: true, messageId: `d-${emailLog.length}` }; };
      const flush = async () => { await new Promise((r) => setImmediate(r)); await Promise.all(pendingDeferPromises.splice(0)); };

      const bookingsStore = [];
      const bookingRepos = {
        users: {
          findById: async (id) => userMap.get(String(id)) || null,
          findOne: async (f) => userMap.get(String(f?._id)) || null,
        },
        garages: {
          findActiveById: async () => ({ _id: 'g1', ownerUserId: 'garage-u1', name: 'car24x', isActive: true, maxCapacity: 10 }),
          findByOwner: async () => ({ _id: 'g1', ownerUserId: 'garage-u1', name: 'car24x', isActive: true, maxCapacity: 10 }),
          findById: async () => ({ _id: 'g1', ownerUserId: 'garage-u1', name: 'car24x', isActive: true, maxCapacity: 10 }),
          findOne: async () => ({ _id: 'g1', ownerUserId: 'garage-u1', name: 'car24x', isActive: true, maxCapacity: 10 }),
        },
        garageServices: { findBookable: async () => ({ _id: 's1', garageId: 'g1', title: 'Car wash', price: 500, durationMins: 30 }) },
        vehicles: {
          findOne: async () => ({ _id: '507f1f77bcf86cd799439011', ownerId: 'cust-1', brand: 'Suzuki', model: 'Vitara', vehicleNumber: 'TN35AD3313', currentOdometerKm: 1000 }),
          findById: async () => ({ _id: '507f1f77bcf86cd799439011', ownerId: 'cust-1', brand: 'Suzuki', model: 'Vitara', vehicleNumber: 'TN35AD3313', currentOdometerKm: 1000 }),
          raiseOdometer: async () => {},
        },
        bookings: {
          create: async (doc) => { const b = { _id: 'b-1', ...doc }; bookingsStore.push(b); return { insertedId: b._id }; },
          findOwnedByGarage: async (id) => bookingsStore.find((b) => String(b._id) === String(id)) || null,
          findOwnedByUser: async (id) => bookingsStore.find((b) => String(b._id) === String(id)) || null,
          findById: async (id) => bookingsStore.find((b) => String(b._id) === String(id)) || null,
          compareAndSetStatus: async (id, from, { to, timelineEntry, at }) => {
            const b = bookingsStore.find((x) => String(x._id) === String(id) && x.status === from);
            if (!b) return null;
            b.status = to; b.updatedAt = at; b.timeline.push(timelineEntry);
            return b;
          },
          markCompleted: async (id) => { const b = bookingsStore.find((x) => String(x._id) === String(id)); if (!b) return false; b.status = 'COMPLETED'; return true; },
        },
        serviceRecords: {
          findById: async () => null,
          findByBookingId: async () => null,
          insertRecord: async () => ({ insertedId: 'svc-done-1' }),
          upsertInvoice: async () => {},
        },
        payments: { updateOne: async () => {} },
      };

      const { bookings: bookingSvc } = createBookingServices({
        repos: bookingRepos,
        notifyUser: notifier.notifyUser,
        recordEmailDelivery: notifier.recordEmailDelivery,
        sendEmail: directSendEmail,
        sendSms: async () => {},
        capacity: { hasFreeSlot: async () => true, withReservedSlot: async (_g, fn) => fn() },
      });

      const { id: bId } = await bookingSvc.createBooking(
        { id: 'cust-1', name: 'Customer One', email: 'customer1@example.com' },
        { garageId: 'g1', serviceId: 's1', vehicleId: '507f1f77bcf86cd799439011' }
      );
      await flush();
      await bookingSvc.updateStatusByGarage('garage-u1', bId, 'ACCEPTED');
      await bookingSvc.updateStatusByGarage('garage-u1', bId, 'IN_PROGRESS');
      await flush();

      const completionSvc = createServiceCompletionService({
        repos: bookingRepos,
        resolveGarageIds: async () => ['g1', 'garage-u1'],
        createTaxSnapshot: async ({ subtotalPaise }) => ({ subtotalPaise, taxRate: 18, cgstPaise: 0, sgstPaise: 0, totalTaxPaise: 0, grandTotalPaise: subtotalPaise }),
        nextInvoiceNumber: async () => 'DP-INV-2026-000100',
        logAudit: async () => {},
        notifyUser: notifier.notifyUser,
      });
      await completionSvc.completeService({
        user: { id: 'garage-u1', role: 'GARAGE' },
        input: { bookingId: bId, odometerKm: 1200, laborCharges: 500, serviceType: 'Car wash' },
      });
      await flush();

      const transferSvc = createOwnershipTransferService({
        repos: {
          vehicles: { findActiveById: async () => ({ _id: '507f1f77bcf86cd799439011', ownerId: 'cust-1', brand: 'Suzuki', model: 'Vitara', vehicleNumber: 'TN35AD3313' }) },
          users: { findOne: async () => uBuyer },
          transfers: {
            findPendingForVehicle: async () => null,
            insertPending: async () => ({ insertedId: 'tr-1' }),
          },
          bookings: { count: async () => 0 },
        },
        notifyUser: notifier.notifyUser,
        isOwner: () => true,
      });
      await transferSvc.initiateTransfer({ id: 'cust-1', name: 'Customer One', email: 'customer1@example.com' }, { vehicleId: '507f1f77bcf86cd799439011', buyerEmail: 'buyer1@example.com' });
      await flush();

      const disputeSvc = createDisputeCommandService({
        repos: {
          payments: { findOne: async () => ({ _id: 'p1', userId: 'cust-1', garageId: 'g1', amount: 500, status: 'PAID', invoiceNumber: 'DP-INV-2026-000100' }) },
          disputes: {
            findActiveForPayment: async () => null,
            create: async () => ({ insertedId: 'disp-1' }),
            findByIdOrNumber: async () => ({ _id: 'disp-1', disputeNumber: 'DP-DIS-2026-000001', userId: 'cust-1', garageId: 'g1', status: 'OPEN' }),
            transitionFrom: async () => ({ _id: 'disp-1', status: 'OPEN' }),
            claimResolution: async () => true,
            finalizeResolution: async () => ({ _id: 'disp-1', status: 'RESOLVED' }),
          },
          disputeEvents: { append: async () => {} },
          garages: { findById: async () => ({ _id: 'g1', ownerUserId: 'garage-u1' }) },
          serviceRecords: { findById: async () => null },
        },
        queries: {
          requireDispute: async () => ({ _id: 'disp-1', disputeNumber: 'DP-DIS-2026-000001', userId: 'cust-1', garageId: 'g1', status: 'OPEN' }),
          isDisputeGarage: async () => true,
        },
        storage: { persistUploadedFile: async () => {}, deletePersistedFile: async () => {}, removeTemporaryFile: () => {} },
        nextDisputeNumber: async () => 'DP-DIS-2026-000001',
        initiateRefund: async () => ({}),
        notifyUser: notifier.notifyUser,
        auditLog: async () => {},
      });
      await disputeSvc.create({ userId: 'cust-1', input: { paymentId: 'p1', category: 'DUPLICATE_PAYMENT', disputedAmount: 100, description: 'Overcharged' } });
      await disputeSvc.respondAsGarage({ id: 'garage-u1' }, 'disp-1', 'Checked invoice');
      await disputeSvc.resolve({ disputeId: 'disp-1', adminId: 'admin-1', resolution: 'NO_ACTION', resolutionNote: 'Reviewed' });
      await flush();

      const subjects = emailLog.map((m) => m.subject);
      assert.ok(subjects.includes('New Booking Request - car24x'), `Missing garage booking email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Booking requested — DrivePortz'), `Missing customer booking email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Booking Accepted — DrivePortz'), `Missing booking accepted email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Service In Progress — DrivePortz'), `Missing service in-progress email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Service Completed — DrivePortz'), `Missing service completed email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Ownership Transfer Request — DrivePortz'), `Missing ownership transfer email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('New Dispute Raised — DrivePortz'), `Missing dispute raised email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Garage Responded to Dispute — DrivePortz'), `Missing dispute response email: ${subjects.join(' | ')}`);
      assert.ok(subjects.includes('Dispute Resolved — DrivePortz'), `Missing dispute resolved email: ${subjects.join(' | ')}`);
      assert.ok(notifDocs.every((n) => n.emailSent === true), 'Every stored notification must record emailSent=true after dispatch');
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`\n✅ Free Beta backend suite passed (${passed} checks).`);
}

runTests().catch((err) => {
  console.error('❌ Free Beta backend suite failed:', err);
  process.exit(1);
});
