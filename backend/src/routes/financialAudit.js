const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissionMiddleware');
const { createRepositories } = require('../repositories');
const { createFinancialAuditRouteService } = require('../services/financialAuditRouteService');

const getService = () => createFinancialAuditRouteService({ repos: createRepositories() });

router.get('/summary', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const summary = await getService().getSummary();
    return res.status(200).json({ success: true, summary });
  } catch {
    return res.status(500).json({ success: false, message: 'Error fetching audit summary' });
  }
});

router.get('/', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const result = await getService().listLogs(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('Error fetching financial audit logs:', err);
    return res.status(500).json({ success: false, message: 'Error fetching audit logs' });
  }
});

module.exports = router;
