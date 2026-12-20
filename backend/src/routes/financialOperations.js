const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissionMiddleware');
const { requireIdempotency } = require('../middleware/idempotency');
const { financialMutationLimiter } = require('../middleware/financialRateLimit');
const { requireSettlementsEnabled } = require('../config/betaConfig');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createSettlementGovernanceRouteService } = require('../services/settlementGovernanceRouteService');

const getService = () => createSettlementGovernanceRouteService({ repos: createRepositories() });

router.get('/summary', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const summary = await getService().getOperationsSummary();
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error fetching financial operations summary:', err);
    return res.status(500).json({ success: false, message: 'Server error loading summary' });
  }
});

router.get('/pending', requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_READ), async (req, res) => {
  try {
    const list = await getService().listPending();
    return res.status(200).json({ success: true, settlements: list });
  } catch {
    return res.status(500).json({ success: false, message: 'Error fetching pending settlements' });
  }
});

router.get('/high-value', requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_READ), async (req, res) => {
  try {
    const list = await getService().listHighValue();
    return res.status(200).json({ success: true, settlements: list });
  } catch {
    return res.status(500).json({ success: false, message: 'Error fetching high-value settlements' });
  }
});

router.post('/:id/approve', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_APPROVE), financialMutationLimiter, requireIdempotency, async (req, res) => {
  if ((req.body || {}).confirmation !== true) {
    return res.status(400).json({ success: false, message: 'Explicit confirmation payload required' });
  }
  try {
    const result = await getService().approve(req.params.id, { adminUser: req.user, req });
    return res.status(200).json({
      success: true,
      message: result.isFullyApproved
        ? 'Settlement fully approved and ready for processing'
        : 'First approval recorded. Second approval required for high-value settlement',
      result,
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/:id/second-approve', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_APPROVE), financialMutationLimiter, requireIdempotency, async (req, res) => {
  if ((req.body || {}).confirmation !== true) {
    return res.status(400).json({ success: false, message: 'Explicit confirmation payload required' });
  }
  try {
    const result = await getService().approve(req.params.id, { adminUser: req.user, req });
    return res.status(200).json({
      success: true,
      message: 'Dual-approval completed. Settlement approved for payout processing',
      result,
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/:id/reject', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_REJECT), financialMutationLimiter, requireIdempotency, async (req, res) => {
  const { reason, confirmation } = req.body || {};
  if (confirmation !== true) {
    return res.status(400).json({ success: false, message: 'Explicit confirmation payload required' });
  }
  try {
    const result = await getService().reject(req.params.id, { reason, adminUser: req.user, req });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    if (err instanceof AppError && err.expose) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
    if (err.code && err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
    return res.status(500).json({ success: false, message: 'Error rejecting settlement' });
  }
});

router.post('/:id/hold', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_HOLD), financialMutationLimiter, async (req, res) => {
  const { reason, note, confirmation } = req.body || {};
  if (confirmation !== true) {
    return res.status(400).json({ success: false, message: 'Explicit confirmation payload required' });
  }
  try {
    const result = await getService().placeHold(req.params.id, { reason, note, adminUser: req.user, req });
    return res.status(200).json({ success: true, message: 'Settlement hold placed successfully', result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/:id/release-hold', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_HOLD), financialMutationLimiter, async (req, res) => {
  const { holdId, releaseNote, confirmation } = req.body || {};
  if (confirmation !== true) {
    return res.status(400).json({ success: false, message: 'Explicit confirmation payload required' });
  }
  try {
    const result = await getService().releaseHold(req.params.id, { holdId, releaseNote, adminUser: req.user, req });
    return res.status(200).json({ success: true, message: 'Settlement hold released successfully', result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/:id/process', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_PROCESS), financialMutationLimiter, requireIdempotency, async (req, res) => {
  const { confirmation, simulationMode } = req.body || {};
  if (confirmation !== true) {
    return res.status(400).json({ success: false, message: 'Explicit confirmation payload required' });
  }
  try {
    const { statusCode, body } = await getService().processSettlement(req.params.id, { simulationMode, adminUser: req.user, req });
    return res.status(statusCode).json(body);
  } catch (err) {
    if (err.code && err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
    console.error('Error executing settlement payout:', err);
    return res.status(500).json({ success: false, message: 'Payout execution error' });
  }
});

router.post('/:id/retry', requireSettlementsEnabled(), requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_RETRY), financialMutationLimiter, async (req, res) => {
  try {
    const retryResult = await getService().retry(req.params.id);
    return res.status(200).json({ success: true, message: 'Settlement retry scheduled successfully', retryResult });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.get('/:id/audit', requireAuth, requirePermission(PERMISSIONS.SETTLEMENT_READ), async (req, res) => {
  try {
    const auditLogs = await getService().getSettlementAudit(req.params.id);
    return res.status(200).json({ success: true, auditLogs });
  } catch (err) {
    if (err instanceof AppError && err.expose) return res.status(err.status).json({ success: false, message: err.message });
    return res.status(500).json({ success: false, message: 'Error fetching settlement audit' });
  }
});

module.exports = router;
