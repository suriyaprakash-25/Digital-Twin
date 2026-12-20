const express = require('express');

const { requireAuth } = require('../middleware/auth');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { calculateVehicleHealth, createVehicleHealthService } = require('../services/vehicleHealthService');

const router = express.Router();

router.get('/:vehicle_id', requireAuth, async (req, res) => {
  try {
    const service = createVehicleHealthService({ repos: createRepositories() });
    const healthData = await service.getForOwner(req.user.id, req.params.vehicle_id);
    return res.status(200).json(healthData);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error calculating vehicle health', error: String(err && err.message ? err.message : err) });
  }
});

module.exports = router;
module.exports.calculateVehicleHealth = calculateVehicleHealth;
