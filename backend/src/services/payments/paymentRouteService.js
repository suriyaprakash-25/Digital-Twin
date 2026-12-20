/**
 * Payment route service: orchestrates payment queries, webhook dispatch, and gated checkout/refunds.
 */
const crypto = require('crypto');
const { PAYMENT_STATUS } = require('../../models/Payment');
const { verifyCashfreeWebhook } = require('../cashfreeService');
const { logFinancialAudit } = require('../auditService');
const { beginWebhookEvent, markWebhookEventProcessed } = require('../../models/PaymentWebhookEvent');
const { isGarageUserAuthorizedForPayment } = require('../../security/paymentAuthorization');
const { ForbiddenError, NotFoundError, ValidationError } = require('../../core/errors');
const { parsePagination } = require('../../core/pagination');
const { safeSearchRegex } = require('../../core/text');
const { logger } = require('../logger');
const { createCheckoutOrder } = require('./paymentOrderService');
const { capturePayment, markPaymentFailed } = require('./paymentCaptureService');
const { initiateRefund, applyRefundStatusEvent } = require('./refundService');
const { getGateway } = require('./gateways');
const {
  PAID_STATUSES,
  OPEN_PAYMENT_STATUSES,
  findPaymentByOrderId,
  findPaymentByAnyId,
  canViewPayment,
  toObjectId,
} = require('./paymentRecords');

const HISTORY_DEFAULT_LIMIT = 100;
const RECENT_ACTIVITY_COUNT = 10;
const DEFAULT_GARAGE_NAME = 'Authorized Service Center';
const DEFAULT_SERVICE_TYPE = 'Automotive Service';
const HISTORY_STATUS_FILTERS = Object.freeze({
  PAID: PAYMENT_STATUS.CAPTURED,
  FAILED: PAYMENT_STATUS.FAILED,
  REFUNDED: { $in: [PAYMENT_STATUS.REFUNDED, PAYMENT_STATUS.PARTIALLY_REFUNDED] },
  PENDING: { $in: OPEN_PAYMENT_STATUSES },
});
const SUMMARY_PROJECTION = Object.freeze({
  status: 1, amount: 1, amountPaise: 1, totalRefundedAmount: 1, refundedPaise: 1, invoiceNumber: 1, serviceId: 1, invoiceId: 1,
  vehicleNumber: 1, createdAt: 1, paidAt: 1, cfOrderId: 1, cashfreePaymentId: 1, serviceType: 1, garageName: 1, refunds: 1, currency: 1, vehicleId: 1, paymentMethod: 1, supersededBy: 1,
});

function toPaymentListItem(p) {
  return {
    id: String(p._id),
    invoiceNumber: p.invoiceNumber || '—',
    cfOrderId: p.cfOrderId,
    cashfreePaymentId: p.cashfreePaymentId || '—',
    orderId: p.cfOrderId,
    paymentId: p.cashfreePaymentId || '—',
    amount: p.amount,
    currency: p.currency || 'INR',
    serviceType: p.serviceType || DEFAULT_SERVICE_TYPE,
    garageName: p.garageName || DEFAULT_GARAGE_NAME,
    vehicleNumber: p.vehicleNumber || 'N/A',
    vehicleId: p.vehicleId,
    serviceId: p.serviceId,
    status: p.status,
    paymentMethod: p.paymentMethod || 'Online / Cashfree',
    totalRefundedAmount: p.totalRefundedAmount || 0,
    refunds: p.refunds || [],
    date: p.paidAt || p.createdAt,
  };
}

function toCaptureView(payment, orderId) {
  return {
    id: String(payment._id),
    invoiceNumber: payment.invoiceNumber,
    cfOrderId: orderId || payment.cfOrderId,
    paymentId: payment.cashfreePaymentId || null,
    amount: payment.amount,
    currency: payment.currency || 'INR',
    serviceType: payment.serviceType,
    garageName: payment.garageName,
    vehicleNumber: payment.vehicleNumber,
    status: payment.status,
    paidAt: payment.paidAt,
  };
}

function withoutSupersededAttempts(payments) {
  const paidKeys = new Set();
  payments.forEach((p) => {
    if (PAID_STATUSES.includes(p.status)) {
      if (p.invoiceNumber && p.invoiceNumber !== '—') paidKeys.add(p.invoiceNumber);
      if (p.serviceId) paidKeys.add(String(p.serviceId));
      if (p.invoiceId) paidKeys.add(String(p.invoiceId));
    }
  });
  return payments.filter((p) => {
    if (p.supersededBy) return false;
    if (!OPEN_PAYMENT_STATUSES.includes(p.status)) return true;
    return !(paidKeys.has(p.invoiceNumber) || paidKeys.has(String(p.serviceId)) || paidKeys.has(String(p.invoiceId)));
  });
}

const WEBHOOK_EVENT = Object.freeze({
  PAYMENT_SUCCESS: 'PAYMENT_SUCCESS_WEBHOOK',
  PAYMENT_FAILED: 'PAYMENT_FAILED_WEBHOOK',
  REFUND_STATUS: 'REFUND_STATUS_WEBHOOK',
});

const webhookHandlers = {
  async [WEBHOOK_EVENT.PAYMENT_SUCCESS]({ db, data, cfOrderId }) {
    const payment = await findPaymentByOrderId(db.collection('payments'), cfOrderId);
    if (!payment) return;
    await capturePayment({
      db,
      payment,
      gatewayPaymentId: data.payment && data.payment.cf_payment_id ? String(data.payment.cf_payment_id) : null,
      method: data.payment && data.payment.payment_method && data.payment.payment_method.type ? String(data.payment.payment_method.type).toUpperCase() : 'ONLINE',
      orderId: cfOrderId,
      gatewayAmountInRupees: Number.isFinite(Number(data.payment && data.payment.payment_amount)) ? Number(data.payment.payment_amount) : null,
      source: 'WEBHOOK',
    });
  },
  async [WEBHOOK_EVENT.PAYMENT_FAILED]({ db, data, cfOrderId }) {
    const payment = await findPaymentByOrderId(db.collection('payments'), cfOrderId);
    if (!payment) return;
    const reason = (data.payment && data.payment.error_details && data.payment.error_details.error_description) || 'Payment failed via webhook';
    await markPaymentFailed({ db, payment, reason });
  },
  async [WEBHOOK_EVENT.REFUND_STATUS]({ db, data, cfOrderId }) {
    const refund = data.refund || {};
    const payment = await findPaymentByOrderId(db.collection('payments'), cfOrderId || refund.order_id);
    if (!payment) return;
    await applyRefundStatusEvent({
      db,
      payment,
      refundId: refund.refund_id,
      gatewayRefundId: refund.cf_refund_id,
      status: refund.refund_status,
      amount: refund.refund_amount,
    });
  },
};

function createPaymentRouteService({ repos }) {
  async function createOrder({ user, serviceId, invoiceId, req }) {
    return createCheckoutOrder({ db: repos.payments.db, user, targetId: serviceId || invoiceId, invoiceId, req });
  }

  async function verifyOrder({ user, orderId }) {
    if (!orderId) throw new ValidationError('Payment verification failed: cfOrderId is required');
    const db = repos.payments.db;
    const payment = await findPaymentByOrderId(repos.payments.collection, orderId);
    if (!payment) throw new NotFoundError('Payment record not found for this order ID');
    if (user && String(payment.userId) !== String(user.id) && user.role !== 'ADMIN') {
      throw new ForbiddenError('Forbidden: Unauthorized payment verification attempt');
    }

    if (payment.status === PAYMENT_STATUS.CAPTURED) {
      return { statusCode: 200, body: { success: true, message: 'Payment is already verified and confirmed', payment: toCaptureView(payment, orderId) } };
    }

    const gateway = getGateway(payment.gateway || 'cashfree');
    const verification = await gateway.verifyOrderPayment(orderId);
    if (!verification.verified) {
      if (!['ACTIVE', 'PENDING'].includes(verification.status)) {
        await markPaymentFailed({ db, payment, reason: `Gateway order status: ${verification.status}` });
      }
      return {
        statusCode: 400,
        body: {
          success: false,
          status: verification.status,
          msg: `Payment not confirmed by the gateway. Status: ${verification.status}`,
          message: `Payment not confirmed by the gateway. Status: ${verification.status}`,
        },
      };
    }

    const result = await capturePayment({
      db,
      payment,
      gatewayPaymentId: verification.gatewayPaymentId,
      method: verification.method,
      orderId,
      gatewayAmountInRupees: verification.amountInRupees,
      source: 'VERIFY',
    });
    return {
      statusCode: 200,
      body: {
        success: true,
        message: result.alreadyCaptured ? 'Payment is already verified and confirmed' : 'Payment verified and captured successfully!',
        servicePaymentStatus: result.servicePaymentStatus,
        payment: toCaptureView(result.payment, orderId),
      },
    };
  }

  async function refundPayment({ user, paymentId, amount, reason = 'Customer requested refund', req }) {
    const db = repos.payments.db;
    const payment = await findPaymentByAnyId(repos.payments.collection, paymentId);
    if (!payment) throw new NotFoundError('Payment record not found');

    const authorized = await isGarageUserAuthorizedForPayment({ user, payment, db });
    if (!authorized) throw new ForbiddenError('Forbidden: You are not authorized to refund this payment');

    const before = { status: payment.status, totalRefundedAmount: payment.totalRefundedAmount || 0 };
    const result = await initiateRefund({ db, payment, amount, reason: String(reason), actor: user });

    await logFinancialAudit({
      actorId: user.id,
      actorRole: user.role || 'ADMIN',
      action: 'REFUND_COMPLETED',
      resourceType: 'PAYMENT',
      resourceId: String(payment._id),
      beforeState: before,
      afterState: { status: result.payment.status, totalRefundedAmount: result.payment.totalRefundedAmount, refundAmount: result.refund.amount },
      req,
      dbInstance: db,
    }).catch((err) => logger.warn('Refund audit log failed', { error: err.message }));

    return {
      success: true,
      message: `Refund of ₹${result.refund.amount} initiated successfully`,
      refund: result.refund,
      payment: {
        id: String(payment._id),
        status: result.payment.status,
        totalRefundedAmount: result.payment.totalRefundedAmount,
        remainingAmount: result.remainingAmount,
      },
    };
  }

  async function getRefundStatus(user, paymentId) {
    const payment = await findPaymentByAnyId(repos.payments.collection, paymentId);
    if (!payment) throw new NotFoundError('Payment record not found');
    if (!canViewPayment(user, payment)) throw new ForbiddenError();
    return {
      success: true,
      cfOrderId: payment.cfOrderId,
      cashfreePaymentId: payment.cashfreePaymentId,
      status: payment.status,
      originalAmount: payment.amount,
      totalRefundedAmount: payment.totalRefundedAmount || 0,
      refunds: payment.refunds || [],
    };
  }

  async function getPaymentDetails(user, id) {
    const payment = await findPaymentByAnyId(repos.payments.collection, id);
    if (!payment) throw new NotFoundError('Payment record not found');
    if (!canViewPayment(user, payment)) throw new ForbiddenError();

    const serviceObjectId = payment.serviceId ? toObjectId(payment.serviceId) : null;
    const service = serviceObjectId
      ? await repos.serviceRecords.findOne({ _id: serviceObjectId }, { projection: { invoiceNumber: 1, garageGstin: 1, gstin: 1 } })
      : null;

    return {
      success: true,
      payment: {
        ...toPaymentListItem(payment),
        invoiceNumber: payment.invoiceNumber || (service && service.invoiceNumber) || '—',
        garageGstin: (service && (service.garageGstin || service.gstin)) || null,
        userId: payment.userId,
        garageId: payment.garageId,
        failureReason: payment.failureReason,
        paidAt: payment.paidAt,
        refundedAt: payment.refundedAt,
        createdAt: payment.createdAt,
      },
    };
  }

  async function handleWebhook({ rawBody, signature, timestamp, event, requestId }) {
    if (!signature || !timestamp) return { statusCode: 400, body: { error: 'Missing Cashfree webhook headers' } };
    if (!verifyCashfreeWebhook({ rawBody, timestamp, signature })) {
      logger.security('Cashfree webhook rejected (bad signature or stale timestamp)', { requestId });
      return { statusCode: 400, body: { error: 'Invalid webhook signature' } };
    }

    const eventType = (event && event.type) || 'unknown';
    const data = (event && event.data) || {};
    const cfOrderId = (data.order && data.order.order_id) || (data.refund && data.refund.order_id) || null;
    const bodyHash = crypto.createHash('sha256').update(Buffer.isBuffer(rawBody) ? rawBody : String(rawBody)).digest('hex').slice(0, 16);
    const eventId = `${cfOrderId}_${eventType}_${(event && event.event_time) || bodyHash}`;
    const db = repos.payments.db;

    const claim = await beginWebhookEvent({
      eventId,
      eventType,
      cashfreePaymentId: data.payment && data.payment.cf_payment_id ? String(data.payment.cf_payment_id) : null,
      cfOrderId,
      dbInstance: db,
    });
    if (!claim.shouldProcess) {
      return { statusCode: 200, body: { status: 'ok', message: 'Webhook already processed or currently processing' } };
    }

    try {
      const handler = webhookHandlers[eventType];
      if (handler && cfOrderId) await handler({ db, data, cfOrderId });
      await markWebhookEventProcessed(eventId, { status: 'PROCESSED', dbInstance: db });
      return { statusCode: 200, body: { status: 'ok' } };
    } catch (err) {
      await markWebhookEventProcessed(eventId, { status: 'FAILED', failureReason: String((err && err.message) || err).slice(0, 500), dbInstance: db })
        .catch((markErr) => logger.error('Failed to mark webhook event as failed', { error: markErr.message }));
      logger.error('Error handling Cashfree webhook event', { eventType, error: err.message });
      return { statusCode: 500, body: { error: 'Internal server error processing webhook' } };
    }
  }

  async function getStatusByOrderId(user, orderId) {
    const payment = await findPaymentByOrderId(repos.payments.collection, orderId);
    if (!payment) throw new NotFoundError('Payment order not found');
    if (String(payment.userId) !== String(user.id) && user.role !== 'ADMIN') throw new ForbiddenError();
    const view = toPaymentListItem(payment);
    return { success: true, payment: { ...view, cashfreePaymentId: payment.cashfreePaymentId, paymentId: payment.cashfreePaymentId, paidAt: payment.paidAt } };
  }

  async function getHistory(userId, queryParams = {}) {
    const { status, search } = queryParams;
    const query = { userId: String(userId) };
    if (typeof status === 'string' && status !== 'ALL') {
      query.status = HISTORY_STATUS_FILTERS[status] || status;
    }
    const regex = safeSearchRegex(search);
    if (regex) {
      query.$or = ['invoiceNumber', 'vehicleNumber', 'garageName', 'serviceType', 'cashfreePaymentId', 'cfOrderId'].map((field) => ({ [field]: regex }));
    }

    const page = parsePagination(queryParams, { defaultLimit: HISTORY_DEFAULT_LIMIT });
    const { items: rows, total } = await repos.payments.listUserHistoryPage(query, page);
    return {
      pagination: { total, page: page.page, limit: page.limit },
      body: { success: true, payments: withoutSupersededAttempts(rows).map(toPaymentListItem) },
    };
  }

  async function getCustomerFinancialSummary(userId) {
    const uid = String(userId);
    const [userPayments, invoicesCount] = await Promise.all([
      repos.payments.listCustomerSummaryDocs(uid, SUMMARY_PROJECTION),
      repos.invoices.countByCustomerId(uid),
    ]);
    const active = withoutSupersededAttempts(userPayments);

    let totalPaidPaise = 0;
    let pendingPaise = 0;
    let refundPaise = 0;
    const statusDistribution = { PENDING: 0, AUTHORIZED: 0, CAPTURED: 0, FAILED: 0, PARTIALLY_REFUNDED: 0, REFUNDED: 0 };
    const vehicles = new Set();

    active.forEach((p) => {
      const amtPaise = Math.round(Number(p.amountPaise || p.amount * 100) || 0);
      const refPaise = Math.round(Number(p.refundedPaise || (p.totalRefundedAmount || 0) * 100) || 0);
      if (PAID_STATUSES.includes(p.status)) {
        totalPaidPaise += amtPaise - refPaise;
        statusDistribution.CAPTURED += 1;
      } else if (p.status === PAYMENT_STATUS.REFUNDED) {
        refundPaise += amtPaise;
        statusDistribution.REFUNDED += 1;
      } else if (p.status === PAYMENT_STATUS.PARTIALLY_REFUNDED) {
        totalPaidPaise += amtPaise - refPaise;
        refundPaise += refPaise;
        statusDistribution.PARTIALLY_REFUNDED += 1;
      } else if (OPEN_PAYMENT_STATUSES.includes(p.status)) {
        pendingPaise += amtPaise;
        statusDistribution.PENDING += 1;
      } else if (p.status === PAYMENT_STATUS.AUTHORIZED) {
        pendingPaise += amtPaise;
        statusDistribution.AUTHORIZED += 1;
      } else if (p.status === PAYMENT_STATUS.FAILED) {
        statusDistribution.FAILED += 1;
      }
      if (p.vehicleNumber) vehicles.add(p.vehicleNumber);
    });

    return {
      success: true,
      summary: {
        totalPaidAmount: totalPaidPaise / 100,
        totalPaidPaise,
        pendingAmount: pendingPaise / 100,
        pendingPaise,
        refundAmount: refundPaise / 100,
        refundPaise,
        transactionsCount: userPayments.length,
        invoicesCount: invoicesCount || userPayments.length,
        statusDistribution,
        vehicles: Array.from(vehicles),
        recentActivity: active.slice(0, RECENT_ACTIVITY_COUNT).map(toPaymentListItem),
      },
    };
  }

  return {
    createOrder,
    verifyOrder,
    refundPayment,
    getRefundStatus,
    getPaymentDetails,
    handleWebhook,
    getStatusByOrderId,
    getHistory,
    getCustomerFinancialSummary,
  };
}

module.exports = { createPaymentRouteService, webhookHandlers };
