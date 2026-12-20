const express = require('express');
const router = express.Router();
const { requireAdmin } = require('../middleware/adminMiddleware');
const { requirePaymentsEnabled } = require('../config/betaConfig');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createReconciliationAdminService } = require('../services/reconciliationAdminService');

const getService = () => createReconciliationAdminService({ repos: createRepositories() });

router.get('/summary', requireAdmin, async (req, res) => {
  try {
    const summary = await getService().getSummary();
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error fetching reconciliation summary:', err);
    return res.status(500).json({ success: false, message: 'Error loading reconciliation summary' });
  }
});

router.get('/', requireAdmin, async (req, res) => {
  try {
    const result = await getService().listRecords(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('Error fetching reconciliation list:', err);
    return res.status(500).json({ success: false, message: 'Error loading reconciliations' });
  }
});

router.get('/:id', requireAdmin, async (req, res) => {
  try {
    const reconciliation = await getService().getById(req.params.id);
    return res.status(200).json({ success: true, reconciliation });
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return res.status(500).json({ success: false, message: 'Error loading reconciliation record' });
  }
});

router.post(
  '/run',
  requirePaymentsEnabled('Payment reconciliation runs are disabled during DrivePortz Free Beta.'),
  requireAdmin,
  async (req, res) => {
    const { paymentId, hours = 24, limit = 50 } = req.body || {};
    try {
      const result = await getService().runManual({ paymentId, hours, limit, adminId: req.user.id });
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      if (err instanceof AppError && err.expose) {
        return res.status(err.status).json({ success: false, message: err.message });
      }
      console.error('Error running reconciliation:', err);
      return res.status(500).json({ success: false, message: 'Error running reconciliation' });
    }
  },
);

router.post('/:id/resolve', requireAdmin, async (req, res) => {
  const { resolutionNote, resolutionAction = 'MARK_RESOLVED' } = req.body || {};
  try {
    const result = await getService().resolveRecord(req.params.id, {
      resolutionNote,
      resolutionAction,
      adminId: req.user.id,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    console.error('Error resolving reconciliation:', err);
    return res.status(500).json({ success: false, message: 'Error resolving reconciliation' });
  }
});

module.exports = router;
