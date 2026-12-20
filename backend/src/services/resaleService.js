/**
 * Vehicle Resale Readiness & valuation estimate service.
 */
const { DateTime } = require('luxon');
const { NotFoundError } = require('../core/errors');
const { calculateVehicleHealth } = require('./vehicleHealthService');

function calculateResaleReport(vehicle, services) {
  const purchasePrice = Number.isNaN(parseFloat(vehicle.purchasePrice)) ? 0 : parseFloat(vehicle.purchasePrice);
  const now = DateTime.utc().startOf('day');

  let ageYears = 0;
  if (vehicle.manufacturingYear) {
    const y = parseInt(vehicle.manufacturingYear, 10);
    if (!Number.isNaN(y)) ageYears = now.year - y;
  }

  let depreciationFactor = 1.0;
  if (ageYears > 0) {
    depreciationFactor *= 0.85;
    if (ageYears > 1) depreciationFactor *= Math.pow(0.9, ageYears - 1);
  }

  let baseValue = purchasePrice * depreciationFactor;
  let trustScore = 80;
  const trustFactors = [];

  try {
    const owners = parseInt(vehicle.ownershipCount || 1, 10);
    if (owners > 1) {
      trustScore -= (owners - 1) * 5;
      trustFactors.push({ type: 'negative', reason: `Multiple owners (${owners})` });
    }
  } catch {
    // ignore
  }

  let verifiedServicesCount = 0;
  let majorAccidentsCount = 0;
  for (const s of services || []) {
    if (s.verifiedService) verifiedServicesCount += 1;
    const notes = String(s.mechanicNotes || '').toLowerCase();
    const cat = String(s.serviceCategory || '').toLowerCase();
    if (notes.includes('accident') || notes.includes('crash') || cat.includes('major') || cat === 'accidental repair') {
      majorAccidentsCount += 1;
    }
  }

  if (verifiedServicesCount > 0) {
    trustScore += Math.min(verifiedServicesCount * 5, 15);
    trustFactors.push({ type: 'positive', reason: `Verified service history (${verifiedServicesCount} records)` });
  }

  if (majorAccidentsCount > 0) {
    trustScore -= majorAccidentsCount * 15;
    baseValue *= 0.8;
    trustFactors.push({ type: 'negative', reason: 'Major accident/repair history' });
  }

  if ((!services || services.length === 0) && ageYears > 0) {
    trustScore -= 30;
    trustFactors.push({ type: 'negative', reason: 'No service records available' });
  } else if (!services || services.length === 0) {
    trustScore -= 10;
    trustFactors.push({ type: 'negative', reason: 'No service records available' });
  }

  if (services && services.length > 0 && ageYears > 0 && services.length < ageYears) {
    trustScore -= 15;
    trustFactors.push({ type: 'negative', reason: 'Maintenance gaps detected (incomplete service history)' });
  }

  const healthData = calculateVehicleHealth(vehicle, services || []);
  const healthScore = healthData.healthScore ?? 100;

  if (healthScore >= 85) {
    baseValue *= 1.05;
    trustScore += 5;
    trustFactors.push({ type: 'positive', reason: 'Excellent vehicle condition' });
  } else if (healthScore >= 70) {
    trustFactors.push({ type: 'positive', reason: 'Good vehicle condition' });
  } else if (healthScore >= 50) {
    baseValue *= 0.9;
    trustScore -= 10;
    trustFactors.push({ type: 'negative', reason: 'Average vehicle condition' });
  } else {
    baseValue *= 0.8;
    trustScore -= 25;
    trustFactors.push({ type: 'negative', reason: 'Poor vehicle condition' });
  }

  let isInsuranceValid = false;
  if (vehicle && vehicle.insuranceExpiry) {
    const expDate = DateTime.fromISO(vehicle.insuranceExpiry).startOf('day');
    if (expDate.isValid && expDate >= now.startOf('day')) isInsuranceValid = true;
  }

  if (isInsuranceValid) {
    trustFactors.push({ type: 'positive', reason: 'Active insurance policy' });
  } else {
    trustScore -= 20;
    trustFactors.push({ type: 'negative', reason: 'Expired or missing insurance' });
  }

  trustScore = Math.max(0, Math.min(100, trustScore));

  let riskLevel = 'High';
  if (trustScore >= 85) riskLevel = 'Low';
  else if (trustScore >= 65) riskLevel = 'Medium';

  return {
    vehicleId: String(vehicle._id),
    originalPrice: purchasePrice,
    estimatedValueRange: {
      min: Math.trunc(baseValue * 0.95),
      max: Math.trunc(baseValue * 1.05),
      mean: Math.trunc(baseValue),
    },
    trustScore,
    trustFactors,
    maintenanceQuality: healthData.conditionLevel || 'Good',
    riskLevel,
    ageYears,
  };
}

function createResaleService({ repos }) {
  async function getReportForOwner(ownerUserId, vehicleId) {
    const vehicle = await repos.vehicles.findActiveForOwner(vehicleId, ownerUserId);
    if (!vehicle) throw new NotFoundError('Vehicle not found');
    const serviceList = await repos.serviceRecords.findHistoryForVehicle(vehicleId);
    return calculateResaleReport(vehicle, serviceList);
  }

  return { getReportForOwner };
}

module.exports = {
  calculateResaleReport,
  createResaleService,
};
