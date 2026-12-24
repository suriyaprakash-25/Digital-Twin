/**
 * Vehicle domain service (registration, listing, garage lookup, detail, update, archival).
 */
const { ObjectId } = require('mongodb');
const { DateTime } = require('luxon');
const { parseAnyDate, isPastDateOnly } = require('../utils/dates');
const { removeUploadByUrl } = require('../utils/uploads');
const { createVehicleAccessPolicy, toVehicleView, toVehicleLookupView } = require('../security/vehicleAccess');
const { parsePagination } = require('../core/pagination');
const { asString } = require('../core/text');
const { ValidationError, ForbiddenError, NotFoundError } = require('../core/errors');

function cleanupUploadedFiles(rcBookFile, insuranceDocumentFile) {
  if (rcBookFile) removeUploadByUrl(`/uploads/${rcBookFile.filename}`);
  if (insuranceDocumentFile) removeUploadByUrl(`/uploads/${insuranceDocumentFile.filename}`);
}

function validateNewVehiclePayload(data, now = new Date()) {
  const { vehicleNumber, model, year, fuelType } = data || {};
  if (!vehicleNumber || !model || !year || !fuelType) {
    throw new ValidationError('Vehicle number, model, year, and fuel type are required');
  }

  const yearInt = parseInt(year, 10);
  const currentYear = now.getFullYear();
  if (Number.isNaN(yearInt) || yearInt < 1900 || yearInt > currentYear + 1) {
    throw new ValidationError('Manufacturing year must be a valid year');
  }

  const nowUtc = DateTime.fromJSDate(now, { zone: 'utc' });
  const toCheck = [
    { value: data.insuranceExpiry, name: 'Insurance Expiry' },
    { value: data.pucExpiry, name: 'PUC Expiry' },
    { value: data.rcExpiry, name: 'RC Expiry' },
    { value: data.roadTaxValidTill, name: 'Road Tax Valid Till' },
    { value: data.fitnessExpiry, name: 'Fitness Expiry' },
  ];
  for (const item of toCheck) {
    if (item.value) {
      const parsed = parseAnyDate(item.value);
      if (parsed && isPastDateOnly(parsed, nowUtc)) {
        throw new ValidationError(`${item.name} must be a future date`);
      }
    }
  }
  return yearInt;
}

function buildVehicleUpdateData(data, { vehicleId }) {
  if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) {
    throw new ValidationError('Invalid vehicle ID');
  }
  const updateData = {};
  const directKeys = [
    'vehicleNumber', 'brand', 'model', 'variant', 'vehicleType', 'fuelType', 'color',
    'registrationDate', 'registeredRTO', 'ownerName', 'phone', 'purchaseDate',
    'insuranceProvider', 'insuranceExpiry', 'pucExpiry', 'rcExpiry', 'roadTaxValidTill',
    'fitnessExpiry', 'chassisNumber', 'engineNumber',
  ];
  for (const key of directKeys) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      updateData[key] = data[key];
    }
  }
  if (data.year) updateData.manufacturingYear = parseInt(data.year, 10);
  if (data.ownershipCount) updateData.ownershipCount = parseInt(data.ownershipCount, 10);
  if (data.purchasePrice) updateData.purchasePrice = parseFloat(data.purchasePrice);
  if (data.currentOdometerKm) updateData.currentOdometerKm = parseInt(data.currentOdometerKm, 10);
  if (data.averageMonthlyKm) updateData.averageMonthlyKm = parseInt(data.averageMonthlyKm, 10);
  return { objectId: new ObjectId(vehicleId), updateData };
}

function createVehicleService({ repos, getRepos, accessPolicy, now = () => new Date() }) {
  const resolveRepos = () => repos || getRepos();
  const resolveAccess = (r) => accessPolicy || createVehicleAccessPolicy(r);

  async function addVehicle(user, data = {}, files = {}) {
    const rcBookFile = files && files.rcBook ? files.rcBook[0] : null;
    const insuranceDocumentFile = files && files.insuranceDocument ? files.insuranceDocument[0] : null;

    const yearInt = validateNewVehiclePayload(data, now());
    const r = resolveRepos();

    const existing = await r.vehicles.findByNumber(data.vehicleNumber);
    if (existing) {
      cleanupUploadedFiles(rcBookFile, insuranceDocumentFile);
      throw new ValidationError('Vehicle with this number already exists');
    }

    const ownerId = user.id;
    const newVehicle = {
      vehicleNumber: data.vehicleNumber,
      brand: data.brand,
      model: data.model,
      variant: data.variant,
      vehicleType: data.vehicleType,
      fuelType: data.fuelType,
      color: data.color,
      manufacturingYear: yearInt,
      registrationDate: data.registrationDate,
      registeredRTO: data.registeredRTO,
      ownerName: data.ownerName,
      phone: data.phone,
      ownershipCount: data.ownershipCount ? parseInt(data.ownershipCount, 10) : 1,
      purchaseDate: data.purchaseDate,
      purchasePrice: data.purchasePrice ? parseFloat(data.purchasePrice) : null,
      insuranceProvider: data.insuranceProvider,
      insuranceExpiry: data.insuranceExpiry,
      pucExpiry: data.pucExpiry,
      rcExpiry: data.rcExpiry,
      roadTaxValidTill: data.roadTaxValidTill,
      fitnessExpiry: data.fitnessExpiry,
      chassisNumber: data.chassisNumber,
      engineNumber: data.engineNumber,
      rcBookUrl: rcBookFile ? `/uploads/${rcBookFile.filename}` : null,
      insuranceDocumentUrl: insuranceDocumentFile ? `/uploads/${insuranceDocumentFile.filename}` : null,
      currentOdometerKm: data.currentOdometerKm ? parseInt(data.currentOdometerKm, 10) : 0,
      averageMonthlyKm: data.averageMonthlyKm ? parseInt(data.averageMonthlyKm, 10) : 0,
      ownerId,
      createdBy: ownerId,
      role: user.role || 'Vehicle Owner',
      verificationStatus: 'Pending',
      isArchived: false,
      createdAt: now(),
    };

    const result = await r.vehicles.create(newVehicle);
    const vehicleIdStr = String(result.insertedId || newVehicle._id);
    await r.ownershipHistory.insertOne({
      vehicleId: vehicleIdStr,
      ownerId,
      ownerName: data.ownerName || user.name || 'Original Owner',
      fromDate: now().toISOString(),
      toDate: null,
    });
    return { msg: 'Vehicle added successfully', vehicleId: vehicleIdStr };
  }

  async function listMyVehicles(ownerUserId) {
    const rows = await resolveRepos().vehicles.findAllActiveByOwner(ownerUserId);
    return rows.map((v) => ({
      id: String(v._id),
      vehicleNumber: v.vehicleNumber,
      brand: v.brand,
      model: v.model,
      variant: v.variant,
      vehicleType: v.vehicleType,
      year: v.manufacturingYear || v.year,
      fuelType: v.fuelType,
      color: v.color,
      registrationDate: v.registrationDate,
      registeredRTO: v.registeredRTO,
      ownerName: v.ownerName,
      phone: v.phone,
      ownershipCount: v.ownershipCount,
      purchaseDate: v.purchaseDate,
      purchasePrice: v.purchasePrice,
      insuranceProvider: v.insuranceProvider,
      insuranceExpiry: v.insuranceExpiry,
      pucExpiry: v.pucExpiry,
      rcExpiry: v.rcExpiry,
      roadTaxValidTill: v.roadTaxValidTill,
      fitnessExpiry: v.fitnessExpiry,
      chassisNumber: v.chassisNumber,
      engineNumber: v.engineNumber,
      currentOdometerKm: v.currentOdometerKm,
      averageMonthlyKm: v.averageMonthlyKm,
      ownerId: v.ownerId,
      rcBookUrl: v.rcBookUrl,
      insuranceDocumentUrl: v.insuranceDocumentUrl,
      verificationStatus: v.verificationStatus || 'Pending',
      isArchived: v.isArchived || false,
      createdAt: v.createdAt ? new Date(v.createdAt).toISOString() : null,
    }));
  }

  async function listAllOrGarageVehicles(user, query = {}) {
    if (user.role !== 'GARAGE' && user.role !== 'ADMIN') {
      throw new ForbiddenError('Forbidden');
    }
    const r = resolveRepos();
    const lookupNumber = asString(query.vehicleNumber, { maxLength: 20 }).toUpperCase();
    if (user.role === 'GARAGE' && lookupNumber) {
      const match = await r.vehicles.findByNumber(lookupNumber, { activeOnly: true });
      return { rows: match ? [toVehicleLookupView(match)] : [], pagination: null };
    }

    const filter = { isArchived: { $ne: true } };
    if (user.role === 'GARAGE') {
      const ids = await resolveAccess(r).garageRelatedVehicleIds(user.id);
      filter._id = { $in: ids.filter((id) => ObjectId.isValid(id) && id.length === 24).map((id) => new ObjectId(id)) };
    }
    const page = parsePagination(query);
    const { items, total } = await r.vehicles.listPagedActive(filter, page);
    const audience = user.role === 'ADMIN' ? 'admin' : 'garage';
    return {
      rows: items.map((v) => toVehicleView(v, { audience })),
      pagination: { total, page: page.page, limit: page.limit },
    };
  }

  async function getVehicleDetails(user, vehicleId) {
    if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) {
      throw new ValidationError('Invalid vehicle ID');
    }
    const r = resolveRepos();
    const vehicle = await r.vehicles.findActiveById(vehicleId);
    if (!vehicle) throw new NotFoundError('Vehicle not found');
    if (!(await resolveAccess(r).canAccessVehicle(user, vehicle))) {
      throw new ForbiddenError('Unauthorized');
    }
    const audience = user.role === 'GARAGE' && String(vehicle.ownerId) !== String(user.id) ? 'garage' : 'owner';
    return toVehicleView(vehicle, { audience });
  }

  async function updateVehicle(user, vehicleId, data = {}, files = {}) {
    const rcBookFile = files && files.rcBook ? files.rcBook[0] : null;
    const insuranceDocumentFile = files && files.insuranceDocument ? files.insuranceDocument[0] : null;
    let objectId;
    let updateData;
    try {
      ({ objectId, updateData } = buildVehicleUpdateData(data, { vehicleId }));
    } catch (err) {
      cleanupUploadedFiles(rcBookFile, insuranceDocumentFile);
      throw err;
    }

    const r = resolveRepos();
    const vehicle = await r.vehicles.findActiveForOwner(vehicleId, user.id);
    if (!vehicle) {
      cleanupUploadedFiles(rcBookFile, insuranceDocumentFile);
      throw new NotFoundError('Vehicle not found or unauthorized');
    }

    if (updateData.vehicleNumber && updateData.vehicleNumber !== vehicle.vehicleNumber) {
      const conflict = await r.vehicles.findByNumber(updateData.vehicleNumber);
      if (conflict) {
        cleanupUploadedFiles(rcBookFile, insuranceDocumentFile);
        throw new ValidationError('Vehicle with this number already exists');
      }
    }

    if (rcBookFile) {
      if (vehicle.rcBookUrl) removeUploadByUrl(vehicle.rcBookUrl);
      updateData.rcBookUrl = `/uploads/${rcBookFile.filename}`;
    }
    if (insuranceDocumentFile) {
      if (vehicle.insuranceDocumentUrl) removeUploadByUrl(vehicle.insuranceDocumentUrl);
      updateData.insuranceDocumentUrl = `/uploads/${insuranceDocumentFile.filename}`;
    }

    if (Object.keys(updateData).length > 0) {
      await r.vehicles.updateFieldsByObjectId(objectId, updateData);
    }
    return { msg: 'Vehicle updated successfully' };
  }

  async function archiveVehicle(user, vehicleId) {
    if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) {
      throw new Error('Invalid vehicle ID');
    }
    const r = resolveRepos();
    const vehicle = await r.vehicles.archiveForOwner(vehicleId, user.id);
    if (!vehicle) throw new NotFoundError('Vehicle not found or unauthorized');

    await r.serviceRecords.archiveByVehicleId(vehicleId);
    await r.vehicles.archiveByObjectId(new ObjectId(vehicleId));
    return { msg: 'Vehicle archived successfully' };
  }

  return {
    addVehicle,
    listMyVehicles,
    listAllOrGarageVehicles,
    getVehicleDetails,
    updateVehicle,
    archiveVehicle,
  };
}

module.exports = { createVehicleService };
