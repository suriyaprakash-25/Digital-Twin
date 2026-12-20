const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissionMiddleware');
const { createRepositories } = require('../repositories');
const { createFinancialIntegrityRouteService } = require('../services/financialIntegrityRouteService');

const getService = () => createFinancialIntegrityRouteService({ repos: createRepositories() });

router.get('/summary', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const summary = await getService().getSummary();
    return res.status(200).json({ success: true, summary });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load integrity summary' });
  }
});

router.get('/issues', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const result = await getService().listIssues(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load integrity issues' });
  }
});

router.post('/run', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const result = await getService().runScan();
    return res.status(200).json({ success: true, scanResult: result });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Integrity scan failed', error: err.message });
  }
});

router.post('/:id/resolve', requireAuth, requirePermission(PERMISSIONS.RECONCILIATION_RESOLVE), async (req, res) => {
  const { resolutionNote } = req.body || {};
  try {
    const result = await getService().resolveIssue(req.params.id, {
      adminId: req.user.id,
      resolutionNote,
    });
    return res.status(200).json({ success: true, result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
