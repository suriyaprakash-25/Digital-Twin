const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissionMiddleware');
const { createRepositories } = require('../repositories');
const { createSystemHealthService } = require('../services/systemHealthService');

const getService = () => createSystemHealthService({ getRepos: () => createRepositories() });

router.get('/live', (req, res) => res.status(200).json({
  status: 'UP',
  timestamp: new Date().toISOString(),
  uptimeSeconds: Math.floor(process.uptime()),
}));

router.get('/ready', async (req, res) => {
  const { statusCode, body } = await getService().getReadiness();
  return res.status(statusCode).json(body);
});

router.get('/', async (req, res) => {
  const { statusCode, body } = await getService().getHealth();
  return res.status(statusCode).json(body);
});

router.get('/detailed', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  const body = await getService().getDetailedDiagnostics();
  return res.status(200).json(body);
});

module.exports = router;
