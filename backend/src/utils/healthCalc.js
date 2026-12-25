const { DateTime } = require('luxon');

const NEW_VEHICLE_IQ_BASE = 90;
const NEW_VEHICLE_GRACE_DAYS = 90; // ~3 months before gradual reduction begins
const NEW_VEHICLE_DECAY_POINTS_PER_30_DAYS = 10;
const NEW_VEHICLE_WINDOW_DAYS = 365;

function parseDateStart(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const dt = DateTime.fromJSDate(value, { zone: 'utc' }).startOf('day');
    return dt.isValid ? dt : null;
  }
  const iso = DateTime.fromISO(String(value), { zone: 'utc' }).startOf('day');
  if (iso.isValid) return iso;
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    const dt = DateTime.fromJSDate(parsed, { zone: 'utc' }).startOf('day');
    return dt.isValid ? dt : null;
  }
  return null;
}

function getNewVehicleReferenceDate(vehicle, now) {
  if (!vehicle) return null;
  const owners = parseInt(vehicle.ownershipCount || 1, 10);
  if (!Number.isNaN(owners) && owners > 1) return null;

  const rawYear = vehicle.manufacturingYear ?? vehicle.year;
  const mfgYear = rawYear ? parseInt(rawYear, 10) : NaN;
  const ageYears = !Number.isNaN(mfgYear) ? now.year - mfgYear : null;

  const purchaseDate = parseDateStart(vehicle.purchaseDate);
  if (purchaseDate && (ageYears === null || ageYears <= 1)) return purchaseDate;

  const registrationDate = parseDateStart(vehicle.registrationDate);
  if (registrationDate && (ageYears === null || ageYears <= 1)) return registrationDate;

  if (ageYears !== null && ageYears <= 0) {
    const createdAt = parseDateStart(vehicle.createdAt);
    if (createdAt) return createdAt;
  }
  return null;
}

/**
 * Calculates a vehicle's health score based on Phase 5 rules.
 *
 * Newly registered single-owner vehicles with no service history yet start at 90
 * for the first ~3 months (90 days), then gradually decrease over time if no
 * service records are logged.
 *
 * Rules:
 * 1. Insurance Valid = +20 (if insuranceExpiry exists and is >= today)
 * 2. Regular Services = +30 (if vehicle has 2 or more service records)
 * 3. Verified Records = +20 (if at least one service record is verified)
 * 4. Recent Service = +10 (if the latest service date is within the last 180 days)
 * 5. No Major Repairs = +20 (if there are no services with Accidental Repair category or major flags)
 * 
 * Total score: 100
 * 
 * Conditions:
 * - Excellent: >= 85
 * - Good: 70-84
 * - Average: 50-69
 * - Poor: < 50
 * 
 * @param {object} vehicle The vehicle document.
 * @param {Array} services The vehicle's service records.
 * @returns {object} { healthScore, conditionLevel, breakdown }
 */
function calculateHealthScore(vehicle, services) {
  let score = 0;
  const now = DateTime.utc().startOf('day');

  // 1. Insurance Valid = +20
  let isInsuranceValid = false;
  if (vehicle && vehicle.insuranceExpiry) {
    // Parse expiry date using Luxon
    const expDate = DateTime.fromISO(vehicle.insuranceExpiry).startOf('day');
    if (expDate.isValid && expDate >= now) {
      isInsuranceValid = true;
    }
  }
  if (isInsuranceValid) {
    score += 20;
  }

  // 2. Regular Services = +30
  const hasRegularServices = Array.isArray(services) && services.length >= 2;
  if (hasRegularServices) {
    score += 30;
  } else if (Array.isArray(services) && services.length === 1) {
    score += 15; // Grace score for single service
  }

  // 3. Verified Records = +20
  const hasVerifiedRecords = Array.isArray(services) && services.some(s => s.verifiedService === true);
  if (hasVerifiedRecords) {
    score += 20;
  }

  // 4. Recent Service = +10
  let isRecentService = false;
  if (Array.isArray(services) && services.length > 0) {
    const sorted = [...services].sort((a, b) => String(b.serviceDate || '').localeCompare(String(a.serviceDate || '')));
    const latestDateStr = sorted[0].serviceDate;
    if (latestDateStr) {
      const latestDate = DateTime.fromISO(latestDateStr).startOf('day');
      if (latestDate.isValid && now.diff(latestDate, 'days').days <= 180) {
        isRecentService = true;
      }
    }
  }
  if (isRecentService) {
    score += 10;
  }

  // 5. No Major Repairs = +20
  let hasMajorRepairs = false;
  if (Array.isArray(services)) {
    hasMajorRepairs = services.some(s => {
      const category = String(s.serviceCategory || '').toLowerCase();
      const type = String(s.serviceType || '').toLowerCase();
      const notes = String(s.mechanicNotes || '').toLowerCase();

      return (
        category === 'accidental repair' ||
        category.includes('accident') ||
        category.includes('crash') ||
        type.includes('accident') ||
        type.includes('crash') ||
        notes.includes('accident') ||
        notes.includes('crash') ||
        notes.includes('major repair') ||
        category.includes('major')
      );
    });
  }
  if (!hasMajorRepairs) {
    score += 20;
  }

  let newVehicleStatus = null;
  const hasNoServices = !Array.isArray(services) || services.length === 0;
  if (hasNoServices) {
    const refDate = getNewVehicleReferenceDate(vehicle, now);
    if (refDate) {
      const daysSincePurchase = Math.max(0, Math.floor(now.diff(refDate, 'days').days));
      if (daysSincePurchase <= NEW_VEHICLE_GRACE_DAYS) {
        score = Math.max(score, NEW_VEHICLE_IQ_BASE);
        newVehicleStatus = 'grace';
      } else if (daysSincePurchase <= NEW_VEHICLE_WINDOW_DAYS) {
        const overdueDays = daysSincePurchase - NEW_VEHICLE_GRACE_DAYS;
        const decay = Math.floor((overdueDays / 30) * NEW_VEHICLE_DECAY_POINTS_PER_30_DAYS);
        score = Math.max(score, NEW_VEHICLE_IQ_BASE - decay);
        newVehicleStatus = 'overdue';
      }
    }
  }

  // Final score cap
  score = Math.max(0, Math.min(100, score));

  // Determine condition label
  let conditionLevel = 'Excellent';
  if (score < 50) conditionLevel = 'Poor';
  else if (score < 70) conditionLevel = 'Average';
  else if (score < 85) conditionLevel = 'Good';

  return {
    healthScore: score,
    conditionLevel,
    ...(newVehicleStatus ? { newVehicleStatus } : {}),
    breakdown: {
      insuranceValid: isInsuranceValid,
      regularServices: hasRegularServices,
      verifiedRecords: hasVerifiedRecords,
      recentService: isRecentService,
      noMajorRepairs: !hasMajorRepairs
    }
  };
}

module.exports = calculateHealthScore;
