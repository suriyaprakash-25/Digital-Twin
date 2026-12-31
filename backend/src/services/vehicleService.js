/**
 * Vehicle domain service (registration, listing, garage lookup, detail, update, archival).
 */
const { ObjectId } = require('mongodb');
const { DateTime } = require('luxon');
const { parseAnyDate, isPastDateOnly } = require('../utils/dates');
const { removeUploadByUrl } = require('../utils/uploads');
const calculateHealthScore = require('../utils/healthCalc');
const persistentFileStorage = require('./persistentFileStorage');
const { createVehicleAccessPolicy, toVehicleView, toVehicleLookupView } = require('../security/vehicleAccess');
const { parsePagination } = require('../core/pagination');
const { asString } = require('../core/text');
const { ValidationError, ForbiddenError, NotFoundError } = require('../core/errors');

function cleanupUploadedFiles(rcBookFile, insuranceDocumentFile) {
  if (rcBookFile) removeUploadByUrl(`/uploads/${rcBookFile.filename}`);
  if (insuranceDocumentFile) removeUploadByUrl(`/uploads/${insuranceDocumentFile.filename}`);
}

const VEHICLE_DOC_FOLDER = 'driveportz/vehicles/documents';
const VEHICLE_DOC_KINDS = new Set(['rcBook', 'insuranceDocument']);

async function persistVehicleDocument(storage, file) {
  if (!file) return null;
  return storage.persistUploadedFile(file, {
    folder: VEHICLE_DOC_FOLDER,
    resourceType: 'auto',
    deliveryType: 'authenticated',
  });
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

function createVehicleService({ repos, getRepos, accessPolicy, storage = persistentFileStorage, now = () => new Date() }) {
  const resolveRepos = () => repos || getRepos();
  const resolveAccess = (r) => accessPolicy || createVehicleAccessPolicy(r);

  async function addVehicle(user, data = {}, files = {}) {
    const rcBookFile = files && files.rcBook ? files.rcBook[0] : null;
    const insuranceDocumentFile = files && files.insuranceDocument ? files.insuranceDocument[0] : null;

    let yearInt;
    try {
      yearInt = validateNewVehiclePayload(data, now());
    } catch (err) {
      cleanupUploadedFiles(rcBookFile, insuranceDocumentFile);
      throw err;
    }
    const r = resolveRepos();

    const existing = await r.vehicles.findByNumber(data.vehicleNumber);
    if (existing) {
      cleanupUploadedFiles(rcBookFile, insuranceDocumentFile);
      throw new ValidationError('Vehicle with this number already exists');
    }

    let persistedRc = null;
    let persistedInsurance = null;
    let vehicleCreated = false;

    try {
      if (rcBookFile) {
        persistedRc = await persistVehicleDocument(storage, rcBookFile);
      }
      if (insuranceDocumentFile) {
        persistedInsurance = await persistVehicleDocument(storage, insuranceDocumentFile);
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
        rcBookUrl: persistedRc ? persistedRc.url : null,
        rcBookStorageProvider: persistedRc ? persistedRc.storageProvider : null,
        rcBookStorageKey: persistedRc ? persistedRc.storageKey : null,
        rcBookResourceType: persistedRc ? (persistedRc.resourceType || 'auto') : null,
        rcBookDeliveryType: persistedRc ? (persistedRc.deliveryType || 'authenticated') : null,
        rcBookFormat: persistedRc ? (persistedRc.format || null) : null,
        insuranceDocumentUrl: persistedInsurance ? persistedInsurance.url : null,
        insuranceDocumentStorageProvider: persistedInsurance ? persistedInsurance.storageProvider : null,
        insuranceDocumentStorageKey: persistedInsurance ? persistedInsurance.storageKey : null,
        insuranceDocumentResourceType: persistedInsurance ? (persistedInsurance.resourceType || 'auto') : null,
        insuranceDocumentDeliveryType: persistedInsurance ? (persistedInsurance.deliveryType || 'authenticated') : null,
        insuranceDocumentFormat: persistedInsurance ? (persistedInsurance.format || null) : null,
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
      vehicleCreated = true;
      const vehicleIdStr = String(result.insertedId || newVehicle._id);
      await r.ownershipHistory.insertOne({
        vehicleId: vehicleIdStr,
        ownerId,
        ownerName: data.ownerName || user.name || 'Original Owner',
        fromDate: now().toISOString(),
        toDate: null,
      });
      return { msg: 'Vehicle added successfully', vehicleId: vehicleIdStr };
    } catch (err) {
      if (!vehicleCreated) {
        if (persistedRc) await storage.deletePersistedFile(persistedRc);
        else storage.removeTemporaryFile(rcBookFile);
        if (persistedInsurance) await storage.deletePersistedFile(persistedInsurance);
        else storage.removeTemporaryFile(insuranceDocumentFile);
      }
      throw err;
    }
  }

  async function listMyVehicles(ownerUserId) {
    const r = resolveRepos();
    const rows = await r.vehicles.findAllActiveByOwner(ownerUserId);
    const vehicleIds = rows.map((v) => String(v._id));
    const allServices = r.serviceRecords?.findByVehicleIds
      ? await r.serviceRecords.findByVehicleIds(vehicleIds)
      : [];
    const servicesByVehicle = new Map();
    for (const s of Array.isArray(allServices) ? allServices : []) {
      if (s.requiresOwnerConfirmation === true) continue;
      const vid = String(s.vehicleId || '');
      if (!servicesByVehicle.has(vid)) servicesByVehicle.set(vid, []);
      servicesByVehicle.get(vid).push(s);
    }

    return rows.map((v) => {
      const vehicleServices = servicesByVehicle.get(String(v._id)) || [];
      const health = calculateHealthScore(v, vehicleServices);
      return {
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
        healthScore: health.healthScore,
        conditionLevel: health.conditionLevel,
        verificationStatus: v.verificationStatus || 'Pending',
        isArchived: v.isArchived || false,
        createdAt: v.createdAt ? new Date(v.createdAt).toISOString() : null,
      };
    });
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

    let persistedRc = null;
    let persistedInsurance = null;
    let updated = false;

    try {
      if (rcBookFile) {
        persistedRc = await persistVehicleDocument(storage, rcBookFile);
        updateData.rcBookUrl = persistedRc.url;
        updateData.rcBookStorageProvider = persistedRc.storageProvider;
        updateData.rcBookStorageKey = persistedRc.storageKey;
        updateData.rcBookResourceType = persistedRc.resourceType || 'auto';
        updateData.rcBookDeliveryType = persistedRc.deliveryType || 'authenticated';
        updateData.rcBookFormat = persistedRc.format || null;
      }
      if (insuranceDocumentFile) {
        persistedInsurance = await persistVehicleDocument(storage, insuranceDocumentFile);
        updateData.insuranceDocumentUrl = persistedInsurance.url;
        updateData.insuranceDocumentStorageProvider = persistedInsurance.storageProvider;
        updateData.insuranceDocumentStorageKey = persistedInsurance.storageKey;
        updateData.insuranceDocumentResourceType = persistedInsurance.resourceType || 'auto';
        updateData.insuranceDocumentDeliveryType = persistedInsurance.deliveryType || 'authenticated';
        updateData.insuranceDocumentFormat = persistedInsurance.format || null;
      }

      if (Object.keys(updateData).length > 0) {
        await r.vehicles.updateFieldsByObjectId(objectId, updateData);
      }
      updated = true;

      if (persistedRc && vehicle.rcBookUrl && vehicle.rcBookUrl !== persistedRc.url) {
        await storage.deletePersistedFile({
          url: vehicle.rcBookUrl,
          storageProvider: vehicle.rcBookStorageProvider,
          storageKey: vehicle.rcBookStorageKey,
          resourceType: vehicle.rcBookResourceType || 'auto',
          deliveryType: vehicle.rcBookDeliveryType || 'upload',
        });
      }
      if (persistedInsurance && vehicle.insuranceDocumentUrl && vehicle.insuranceDocumentUrl !== persistedInsurance.url) {
        await storage.deletePersistedFile({
          url: vehicle.insuranceDocumentUrl,
          storageProvider: vehicle.insuranceDocumentStorageProvider,
          storageKey: vehicle.insuranceDocumentStorageKey,
          resourceType: vehicle.insuranceDocumentResourceType || 'auto',
          deliveryType: vehicle.insuranceDocumentDeliveryType || 'upload',
        });
      }
    } catch (err) {
      if (!updated) {
        if (persistedRc) await storage.deletePersistedFile(persistedRc);
        else storage.removeTemporaryFile(rcBookFile);
        if (persistedInsurance) await storage.deletePersistedFile(persistedInsurance);
        else storage.removeTemporaryFile(insuranceDocumentFile);
      }
      throw err;
    }
    return { msg: 'Vehicle updated successfully' };
  }

  async function getVehicleDocumentAccessUrl(user, vehicleId, docKind) {
    if (!VEHICLE_DOC_KINDS.has(docKind)) throw new ValidationError('Invalid document type');
    if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) throw new ValidationError('Invalid vehicle ID');
    const r = resolveRepos();
    const vehicle = await r.vehicles.findActiveById(vehicleId);
    if (!vehicle) throw new NotFoundError('Vehicle not found');
    const isAdmin = user.role === 'ADMIN';
    const isVehicleOwner = String(vehicle.ownerId || vehicle.userId || '') === String(user.id);
    if (!isVehicleOwner && !isAdmin) throw new ForbiddenError('Unauthorized access to vehicle document');

    const url = vehicle[`${docKind}Url`];
    if (!url) throw new NotFoundError('Document not found');
    const access = storage.generateSignedAccessUrl({
      url,
      storageProvider: vehicle[`${docKind}StorageProvider`],
      storageKey: vehicle[`${docKind}StorageKey`],
      resourceType: vehicle[`${docKind}ResourceType`] || 'image',
      deliveryType: vehicle[`${docKind}DeliveryType`] || 'upload',
      format: vehicle[`${docKind}Format`] || null,
    });
    if (!access?.url) throw new NotFoundError('Document unavailable');
    return access;
  }

  async function deleteVehicleDocument(user, vehicleId, docKind) {
    if (!VEHICLE_DOC_KINDS.has(docKind)) throw new ValidationError('Invalid document type');
    if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) throw new ValidationError('Invalid vehicle ID');
    const r = resolveRepos();
    const vehicle = await r.vehicles.findActiveForOwner(vehicleId, user.id);
    if (!vehicle) throw new NotFoundError('Vehicle not found or unauthorized');

    if (vehicle[`${docKind}Url`] || vehicle[`${docKind}StorageKey`]) {
      await storage.deletePersistedFile({
        url: vehicle[`${docKind}Url`],
        storageProvider: vehicle[`${docKind}StorageProvider`],
        storageKey: vehicle[`${docKind}StorageKey`],
        resourceType: vehicle[`${docKind}ResourceType`] || 'image',
        deliveryType: vehicle[`${docKind}DeliveryType`] || 'upload',
      });
    }

    await r.vehicles.updateFieldsByObjectId(vehicle._id, {
      [`${docKind}Url`]: null,
      [`${docKind}StorageProvider`]: null,
      [`${docKind}StorageKey`]: null,
      [`${docKind}ResourceType`]: null,
      [`${docKind}DeliveryType`]: null,
      [`${docKind}Format`]: null,
    });
    return { msg: 'Document permanently deleted' };
  }

  async function archiveVehicle(user, vehicleId) {
    if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) {
      throw new Error('Invalid vehicle ID');
    }
    const r = resolveRepos();
    const vehicle = await r.vehicles.archiveForOwner(vehicleId, user.id);
    if (!vehicle) throw new NotFoundError('Vehicle not found or unauthorized');

    // DPDP storage limitation: purge uploaded vehicle/government documents on archive.
    for (const docKind of VEHICLE_DOC_KINDS) {
      if (vehicle[`${docKind}Url`] || vehicle[`${docKind}StorageKey`]) {
        await storage.deletePersistedFile({
          url: vehicle[`${docKind}Url`],
          storageProvider: vehicle[`${docKind}StorageProvider`],
          storageKey: vehicle[`${docKind}StorageKey`],
          resourceType: vehicle[`${docKind}ResourceType`] || 'image',
          deliveryType: vehicle[`${docKind}DeliveryType`] || 'upload',
        });
      }
    }

    await r.serviceRecords.archiveByVehicleId(vehicleId);
    await r.vehicles.updateFieldsByObjectId(new ObjectId(vehicleId), {
      isArchived: true,
      rcBookUrl: null,
      rcBookStorageProvider: null,
      rcBookStorageKey: null,
      rcBookResourceType: null,
      rcBookDeliveryType: null,
      rcBookFormat: null,
      insuranceDocumentUrl: null,
      insuranceDocumentStorageProvider: null,
      insuranceDocumentStorageKey: null,
      insuranceDocumentResourceType: null,
      insuranceDocumentDeliveryType: null,
      insuranceDocumentFormat: null,
    });
    return { msg: 'Vehicle archived successfully' };
  }

  return {
    addVehicle,
    listMyVehicles,
    listAllOrGarageVehicles,
    getVehicleDetails,
    updateVehicle,
    getVehicleDocumentAccessUrl,
    deleteVehicleDocument,
    archiveVehicle,
  };
}

module.exports = { createVehicleService };
