/**
 * Garage verification & pending odometer queue service.
 * Separated from routes/garage.js to enforce repository-based DIP and tamper immutability.
 */
const { ObjectId } = require('mongodb');
const { ValidationError, ForbiddenError, NotFoundError } = require('../../core/errors');

function serviceBelongsToGarage(service, garage) {
  if (!service || !garage) return false;
  const garageId = String(garage._id);
  if (service.garageId && String(service.garageId) === garageId) return true;
  if (service.garageOwnerUserId && String(service.garageOwnerUserId) === String(garage.ownerUserId)) return true;

  const serviceGarageName = String(service.garageName || '').trim().toLowerCase();
  const garageName = String(garage.name || '').trim().toLowerCase();
  return Boolean(serviceGarageName && garageName && serviceGarageName === garageName);
}

function createGarageVerificationService({ repos, storage, now = () => new Date() }) {
  async function findVerifiedGarageProfile(ownerUserId) {
    const garage = await repos.garages.findVerifiedActiveByOwner(ownerUserId);
    if (!garage) {
      throw new ForbiddenError('A verified and active garage profile is required');
    }
    return garage;
  }

  async function verifyServiceRecord({ garageProfile, verifier, serviceId, body = {}, file = null }) {
    let serviceObjectId;
    try {
      serviceObjectId = new ObjectId(serviceId);
    } catch {
      storage.removeTemporaryFile(file);
      throw new ValidationError('Invalid service ID');
    }

    let persistedBill = null;
    let billStoredOnService = false;

    try {
      const service = await repos.serviceRecords.findActiveByObjectId(serviceObjectId);
      if (!service) {
        storage.removeTemporaryFile(file);
        throw new NotFoundError('Service record not found');
      }

      if (!serviceBelongsToGarage(service, garageProfile)) {
        storage.removeTemporaryFile(file);
        throw new ForbiddenError('This service record is not assigned to your garage');
      }

      if (
        service.verifiedService === true &&
        service.verifiedGarageId &&
        String(service.verifiedGarageId) !== String(garageProfile._id)
      ) {
        storage.removeTemporaryFile(file);
        throw new ForbiddenError('Verified service record belongs to another garage and cannot be modified');
      }

      const garageReportedKm = body.garageReportedKm;
      const repairSeverity = body.repairSeverity || 'Normal';
      const garageNotes = body.garageNotes || '';

      let parsedGarageKm = null;
      if (garageReportedKm !== undefined && garageReportedKm !== null && String(garageReportedKm).trim() !== '') {
        parsedGarageKm = parseInt(garageReportedKm, 10);
        if (Number.isNaN(parsedGarageKm) || parsedGarageKm < 0) {
          storage.removeTemporaryFile(file);
          throw new ValidationError('Garage reported odometer reading must be a valid non-negative number');
        }
      }

      let tamperFlag = false;
      const tamperReasons = [];
      const submittedOdometerKm = parseInt(service.odometerKm || 0, 10) || 0;

      if (parsedGarageKm !== null && Math.abs(parsedGarageKm - submittedOdometerKm) > 50) {
        tamperFlag = true;
        tamperReasons.push(`Odometer Mismatch: Owner reported ${submittedOdometerKm}km, Garage reported ${parsedGarageKm}km`);
      }

      let billUrl = service.billUrl;
      if (file) {
        persistedBill = await storage.persistUploadedFile(file, {
          folder: 'driveportz/service-bills',
          resourceType: 'auto',
        });
        billUrl = persistedBill.url;
      }

      const verifiedAt = now();
      const verifiedGarageId = String(garageProfile._id);
      const verificationStatus = !tamperFlag ? 'Verified' : 'Flagged';
      const verifierId = verifier.id;
      const verifierRole = verifier.role || 'GARAGE';
      const historyEntry = {
        submittedOdometerKm,
        verifiedOdometerKm: parsedGarageKm,
        verificationStatus,
        verifiedGarageId,
        verifierId,
        verifierRole,
        tamperFlag,
        tamperReasons,
        verifiedAt,
      };

      const updateData = {
        verifiedService: true,
        verificationStatus,
        verifierId,
        verifierRole,
        verifiedGarageId,
        submittedOdometerKm,
        verifiedOdometerKm: parsedGarageKm,
        garageReportedKm: parsedGarageKm !== null ? parsedGarageKm : garageReportedKm,
        repairSeverity,
        garageVerificationNotes: garageNotes,
        tamperFlag,
        tamperReasons,
        billUrl,
        verifiedAt,
      };

      if (persistedBill) {
        updateData.billStorageProvider = persistedBill.storageProvider;
        updateData.billStorageKey = persistedBill.storageKey;
        updateData.billResourceType = persistedBill.resourceType || 'auto';
      }

      await repos.serviceRecords.recordGarageVerification(serviceObjectId, updateData, historyEntry);
      billStoredOnService = true;

      if (persistedBill && service.billUrl && service.billUrl !== persistedBill.url) {
        await storage.deletePersistedFile({
          url: service.billUrl,
          storageProvider: service.billStorageProvider,
          storageKey: service.billStorageKey,
          resourceType: service.billResourceType || 'image',
        });
      }

      if (tamperFlag) {
        try {
          await repos.vehicles.flagTamper(new ObjectId(String(service.vehicleId)));
        } catch {
          // Keep verification available if an older vehicle reference is malformed.
        }
      }

      return {
        msg: 'Service verified successfully',
        tamperDetected: tamperFlag,
        tamperReasons,
        submittedOdometerKm,
        verifiedOdometerKm: parsedGarageKm,
        verificationStatus,
        verifiedGarageId,
        verifiedAt,
      };
    } catch (err) {
      if (!billStoredOnService && persistedBill) {
        await storage.deletePersistedFile(persistedBill);
      } else if (!persistedBill) {
        storage.removeTemporaryFile(file);
      }
      throw err;
    }
  }

  async function listPendingVerifications(garageProfile, ownerUserId) {
    const garageId = String(garageProfile._id);
    const escapedName = String(garageProfile.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const garageNameRegex = new RegExp(`^${escapedName}$`, 'i');

    const pendingServices = await repos.serviceRecords.findPendingForGarage({
      garageId,
      garageObjectId: garageProfile._id,
      garageOwnerUserId: ownerUserId,
      garageNameRegex,
    });

    const vehicleDocs = await repos.vehicles.findManyByIds(
      pendingServices.map((s) => s.vehicleId).filter(Boolean),
      { brand: 1, model: 1, vehicleNumber: 1 },
    );
    const vehicleById = new Map(vehicleDocs.map((v) => [String(v._id), v]));

    return pendingServices.map((s) => {
      const v = vehicleById.get(String(s.vehicleId));
      const vehicleInfo = v
        ? `${v.brand || ''} ${v.model || ''} (${v.vehicleNumber || ''})`.trim()
        : 'Unknown Vehicle';
      return {
        id: String(s._id),
        vehicleId: s.vehicleId,
        vehicleInfo,
        serviceDate: s.serviceDate,
        odometerKm: s.odometerKm,
        serviceCategory: s.serviceCategory,
        garageName: s.garageName,
      };
    });
  }

  return {
    serviceBelongsToGarage,
    findVerifiedGarageProfile,
    verifyServiceRecord,
    listPendingVerifications,
  };
}

module.exports = { createGarageVerificationService, serviceBelongsToGarage };
