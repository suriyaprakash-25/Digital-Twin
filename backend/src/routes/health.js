const express = require('express');
const { ObjectId } = require('mongodb');
const { DateTime } = require('luxon');

const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { parseAnyDate } = require('../utils/dates');

const router = express.Router();

const calculateHealthScore = require('../utils/healthCalc');

const VEHICLE_IQ_DISCLAIMER =
  'Vehicle IQ Score reflects service history and documentation trust indicators only — it is not a mechanical diagnosis or independent vehicle inspection.';

function calculateVehicleHealth(vehicle, services) {
  const list = Array.isArray(services) ? services : [];
  const result = calculateHealthScore(vehicle, list);
  const behavior = [];
  const trustIndicators = [];
  const missingInfo = [];
  const verifiedServiceCount = list.filter((s) => s.verifiedService === true).length;

  if (result.breakdown.insuranceValid) {
    behavior.push('Insurance policy is active.');
    trustIndicators.push('Active insurance policy');
  } else {
    behavior.push('Insurance policy is expired or not logged.');
    missingInfo.push('Active insurance policy');
  }

  if (result.breakdown.regularServices) {
    behavior.push('Regular maintenance schedule followed.');
    trustIndicators.push(`${list.length} documented service records`);
  } else {
    behavior.push('Fewer than 2 service records logged.');
    missingInfo.push('At least 2 service records');
  }

  if (result.breakdown.verifiedRecords) {
    behavior.push('Maintenance logged by verified workshops.');
    trustIndicators.push(`${verifiedServiceCount} garage-verified record${verifiedServiceCount === 1 ? '' : 's'}`);
  } else {
    missingInfo.push('Garage-verified service record');
  }

  if (result.breakdown.recentService) {
    behavior.push('Recent service record logged.');
    trustIndicators.push('Recent service within 180 days');
  } else {
    missingInfo.push('Recent service within 180 days');
  }

  if (result.breakdown.noMajorRepairs) {
    behavior.push('No major repairs or accidents flagged.');
    trustIndicators.push('No major accident/repair flags');
  } else {
    behavior.push('Major repairs or accidental damage detected.');
  }

  return {
    healthScore: result.healthScore,
    conditionLevel: result.conditionLevel,
    breakdown: result.breakdown,
    verifiedServiceCount,
    totalServiceCount: list.length,
    trustIndicators,
    missingInfo,
    maintenanceBehavior: behavior,
    disclaimer: VEHICLE_IQ_DISCLAIMER,
  };
}

router.get('/:vehicle_id', requireAuth, async (req, res) => {
  const vehicleId = req.params.vehicle_id;
  const db = getDb();
  const vehicles = db.collection('vehicles');
  const services = db.collection('services');

  try {
    const vehicle = await vehicles.findOne({
      _id: new ObjectId(vehicleId),
      ownerId: req.user.id,
      isArchived: { $ne: true }
    });

    if (!vehicle) {
      return res.status(404).json({ msg: 'Vehicle not found' });
    }

    const serviceList = await services
      .find({ vehicleId, isArchived: { $ne: true } })
      .toArray();

    const healthData = calculateVehicleHealth(vehicle, serviceList);
    return res.status(200).json(healthData);
  } catch (e) {
    return res.status(500).json({ msg: 'Error calculating vehicle health', error: String(e && e.message ? e.message : e) });
  }
});

module.exports = router;
module.exports.calculateVehicleHealth = calculateVehicleHealth;
