const express = require('express');

const { requireAuth, requireRole } = require('../middleware/auth');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createAnalyticsService } = require('../services/analyticsService');

const router = express.Router();
const getService = () => createAnalyticsService({ repos: createRepositories() });

router.get(['/', ''], requireAuth, async (req, res) => {
  try {
    const result = await getService().getOwnerAnalytics(req.user.id);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ msg: 'Error generating analytics', error: String(err && err.message ? err.message : err) });
  }
});

router.get('/garage', requireAuth, requireRole('GARAGE'), async (req, res) => {
  try {
    const result = await getService().getGarageAnalytics(req.user.id, req.query && req.query.days);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error generating garage analytics', error: String(err && err.message ? err.message : err) });
  }
});

module.exports = router;
