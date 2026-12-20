const express = require('express');

const { requireAuth } = require('../middleware/auth');
const { createRepositories } = require('../repositories');
const { calculateRemindersForVehicle, createRemindersService } = require('../services/remindersService');

const router = express.Router();

router.get(['/', ''], requireAuth, async (req, res) => {
  try {
    const service = createRemindersService({ repos: createRepositories() });
    const all = await service.listForOwner(req.user.id);
    return res.status(200).json(all);
  } catch (e) {
    return res.status(500).json({ msg: 'Error calculating reminders', error: String(e && e.message ? e.message : e) });
  }
});

module.exports = router;
module.exports.calculateRemindersForVehicle = calculateRemindersForVehicle;
