/**
 * Vehicle IQ Score / health calculation and owner lookup service.
 */
const calculateHealthScore = require('../utils/healthCalc');
const { NotFoundError } = require('../core/errors');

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

  if (result.newVehicleStatus === 'grace') {
    trustIndicators.unshift('New vehicle (within initial 3-month grace period)');
    behavior.unshift('Newly registered vehicle — within initial 2–3 month service grace period.');
  } else if (result.newVehicleStatus === 'overdue') {
    behavior.unshift('No service logged after initial 3-month grace period — Vehicle IQ Score reduced gradually.');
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

function createVehicleHealthService({ repos }) {
  async function getForOwner(ownerUserId, vehicleId) {
    const vehicle = await repos.vehicles.findActiveForOwner(vehicleId, ownerUserId);
    if (!vehicle) throw new NotFoundError('Vehicle not found');
    const serviceList = await repos.serviceRecords.findHistoryForVehicle(vehicleId);
    return calculateVehicleHealth(vehicle, serviceList);
  }

  return { getForOwner };
}

module.exports = {
  VEHICLE_IQ_DISCLAIMER,
  calculateVehicleHealth,
  createVehicleHealthService,
};
