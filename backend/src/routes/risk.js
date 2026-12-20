const express = require('express');
const router = express.Router();
const { requireAdmin } = require('../middleware/adminMiddleware');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createRiskService } = require('../services/riskService');

const getService = () => createRiskService({ repos: createRepositories() });

router.get('/summary', requireAdmin, async (req, res) => {
  try {
    const summary = await getService().getSummary();
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error fetching risk summary:', err);
    return res.status(500).json({ success: false, message: 'Error loading risk summary' });
  }
});

router.get('/', requireAdmin, async (req, res) => {
  try {
    const result = await getService().listEvents(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('Error loading risk events:', err);
    return res.status(500).json({ success: false, message: 'Error loading risk events' });
  }
});

router.get('/:id', requireAdmin, async (req, res) => {
  try {
    const riskEvent = await getService().getEventDossier(req.params.id);
    return res.status(200).json({ success: true, riskEvent });
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return res.status(500).json({ success: false, message: 'Error loading risk event' });
  }
});

router.post('/:id/action', requireAdmin, async (req, res) => {
  const { action = 'MARK_REVIEWED', reviewNote } = req.body || {};
  try {
    const result = await getService().handleAction(req.params.id, {
      action,
      reviewNote,
      adminUser: req.user,
      req,
    });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    console.error('Error handling risk event action:', err);
    return res.status(500).json({ success: false, message: 'Error updating risk event' });
  }
});

module.exports = router;
