const express = require('express');

const { requireAuth, optionalAuth } = require('../middleware/auth');
const { AppError } = require('../core/errors');
const { limiters } = require('../infrastructure/rateLimit/rateLimiters');
const { createRepositories } = require('../repositories');
const { createResaleWaitlistService } = require('../models/ResaleWaitlist');
const { calculateResaleReport, createResaleService } = require('../services/resaleService');

const router = express.Router();

const getWaitlistService = () => createResaleWaitlistService({ getRepos: () => createRepositories() });

router.post('/waitlist', optionalAuth, limiters.resaleWaitlist, async (req, res) => {
  try {
    const result = await getWaitlistService().joinWaitlist({
      user: req.user || null,
      input: req.body || {},
    });
    return res.status(result.alreadyJoined ? 200 : 201).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ success: false, code: err.code, msg: err.message, message: err.message });
    }
    return res.status(500).json({ success: false, msg: 'Error joining waitlist', message: 'Error joining waitlist' });
  }
});

router.get('/waitlist/mine', requireAuth, async (req, res) => {
  try {
    const entries = await getWaitlistService().listForUser(req.user);
    return res.status(200).json({ success: true, entries });
  } catch {
    return res.status(500).json({ success: false, msg: 'Error loading waitlist entries', message: 'Error loading waitlist entries' });
  }
});

router.get('/:vehicle_id', requireAuth, async (req, res) => {
  try {
    const report = await createResaleService({ repos: createRepositories() }).getReportForOwner(
      req.user.id,
      req.params.vehicle_id,
    );
    return res.status(200).json(report);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error generating resale report', error: String(err && err.message ? err.message : err) });
  }
});

module.exports = router;
module.exports.calculateResaleReport = calculateResaleReport;
