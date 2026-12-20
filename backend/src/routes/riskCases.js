const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissionMiddleware');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createRiskCaseService } = require('../services/riskCaseService');

const getService = () => createRiskCaseService({ repos: createRepositories() });

router.get('/', requireAuth, requirePermission(PERMISSIONS.RISK_MANAGE), async (req, res) => {
  try {
    const result = await getService().listCases(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('Error fetching risk cases:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch risk cases' });
  }
});

router.get('/:id', requireAuth, requirePermission(PERMISSIONS.RISK_MANAGE), async (req, res) => {
  try {
    const riskCase = await getService().getCase(req.params.id);
    return res.status(200).json({ success: true, riskCase });
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return res.status(500).json({ success: false, message: 'Error retrieving risk case' });
  }
});

router.post('/:id/action', requireAuth, requirePermission(PERMISSIONS.RISK_MANAGE), async (req, res) => {
  const { action, note } = req.body || {};
  try {
    const result = await getService().executeAction(req.params.id, { action, note, adminUser: req.user });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    const status = err instanceof AppError && err.expose ? err.status : 400;
    return res.status(status).json({ success: false, message: err.message });
  }
});

router.post('/:id/assign', requireAuth, requirePermission(PERMISSIONS.RISK_MANAGE), async (req, res) => {
  const { adminId } = req.body || {};
  try {
    const result = await getService().assignCase(req.params.id, { adminId, currentAdminId: req.user.id });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    const status = err instanceof AppError && err.expose ? err.status : 400;
    return res.status(status).json({ success: false, message: err.message });
  }
});

router.post('/:id/resolve', requireAuth, requirePermission(PERMISSIONS.RISK_MANAGE), async (req, res) => {
  const { resolutionStatus = 'CLEARED', resolutionNote = '' } = req.body || {};
  try {
    const result = await getService().resolveCase(req.params.id, { resolutionStatus, resolutionNote, adminUser: req.user });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    const status = err instanceof AppError && err.expose ? err.status : 400;
    return res.status(status).json({ success: false, message: err.message });
  }
});

module.exports = router;
