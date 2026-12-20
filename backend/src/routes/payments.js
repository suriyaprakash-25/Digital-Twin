/**
 * Payment HTTP routes — thin adapters (parse, authorise, delegate, format).
 * Business logic lives in services/payments/* (order creation, capture, refunds, gateways).
 */
const express = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { requirePaymentsEnabled } = require('../config/betaConfig');
const { idempotencyMiddleware } = require('../middleware/idempotency');
const { paymentCreationLimiter, refundLimiter } = require('../middleware/financialRateLimit');
const { limiters } = require('../infrastructure/rateLimit/rateLimiters');
const { asyncHandler } = require('../core/errors');
const { setPaginationHeaders } = require('../core/pagination');
const { createRepositories } = require('../repositories');
const { createPaymentRouteService, webhookHandlers } = require('../services/payments/paymentRouteService');

const router = express.Router();
const getService = () => createPaymentRouteService({ repos: createRepositories() });

router.post('/create-order', requirePaymentsEnabled(), requireAuth, paymentCreationLimiter, idempotencyMiddleware, asyncHandler(async (req, res) => {
  const { invoiceId, serviceId } = req.body || {};
  const body = await getService().createOrder({ user: req.user, serviceId, invoiceId, req });
  res.status(200).json(body);
}));

router.post('/verify', requirePaymentsEnabled(), limiters.paymentVerify, optionalAuth, asyncHandler(async (req, res) => {
  const { cfOrderId, orderId } = req.body || {};
  const resolvedOrderId = typeof (cfOrderId || orderId) === 'string' ? (cfOrderId || orderId) : null;
  const { statusCode, body } = await getService().verifyOrder({ user: req.user, orderId: resolvedOrderId });
  return res.status(statusCode).json(body);
}));

router.post('/:paymentId/refund', requirePaymentsEnabled('Online refunds are unavailable during DrivePortz Free Beta.'), requireAuth, refundLimiter, idempotencyMiddleware, asyncHandler(async (req, res) => {
  const { amount, reason = 'Customer requested refund' } = req.body || {};
  const body = await getService().refundPayment({ user: req.user, paymentId: req.params.paymentId, amount, reason, req });
  res.status(200).json(body);
}));

router.get('/:paymentId/refund-status', requireAuth, asyncHandler(async (req, res) => {
  const body = await getService().getRefundStatus(req.user, req.params.paymentId);
  res.status(200).json(body);
}));

router.get('/details/:id', requireAuth, asyncHandler(async (req, res) => {
  const body = await getService().getPaymentDetails(req.user, req.params.id);
  res.status(200).json(body);
}));

router.post('/cashfree-webhook', requirePaymentsEnabled('Payment webhooks are disabled during DrivePortz Free Beta.'), asyncHandler(async (req, res) => {
  const { statusCode, body } = await getService().handleWebhook({
    rawBody: req.rawBody || JSON.stringify(req.body),
    signature: req.headers['x-webhook-signature'],
    timestamp: req.headers['x-webhook-timestamp'],
    event: req.body || {},
    requestId: req.requestId,
  });
  return res.status(statusCode).json(body);
}));

router.get('/status/:orderId', requireAuth, asyncHandler(async (req, res) => {
  const body = await getService().getStatusByOrderId(req.user, req.params.orderId);
  res.status(200).json(body);
}));

router.get('/history', requireAuth, asyncHandler(async (req, res) => {
  const { pagination, body } = await getService().getHistory(req.user.id, req.query || {});
  setPaginationHeaders(res, pagination);
  res.status(200).json(body);
}));

router.get('/customer/financial-summary', requireAuth, asyncHandler(async (req, res) => {
  const body = await getService().getCustomerFinancialSummary(req.user.id);
  res.status(200).json(body);
}));

module.exports = router;
module.exports.webhookHandlers = webhookHandlers;
