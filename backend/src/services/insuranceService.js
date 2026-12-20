/**
 * Vehicle insurance document upload and history service.
 */
const { ObjectId } = require('mongodb');
const { ValidationError, NotFoundError } = require('../core/errors');

function createInsuranceService({ repos, getRepos, storage, now = () => new Date() }) {
  const resolveRepos = () => repos || getRepos();

  async function addPolicy(ownerUserId, body = {}, file = null) {
    const { vehicleId, provider, policyNumber, startDate, expiryDate } = body;
    if (!vehicleId || !provider || !policyNumber || !startDate || !expiryDate) {
      storage.removeTemporaryFile(file);
      throw new ValidationError('All text fields are required');
    }
    if (!file) {
      throw new ValidationError('Insurance PDF document is required');
    }

    let vehicleObjectId;
    try {
      vehicleObjectId = new ObjectId(vehicleId);
    } catch {
      storage.removeTemporaryFile(file);
      throw new ValidationError('Invalid vehicle ID');
    }

    let persistedDocument = null;
    let policyStored = false;
    const r = resolveRepos();

    try {
      const vehicle = await r.vehicles.findActiveForOwner(vehicleId, ownerUserId);
      if (!vehicle) {
        storage.removeTemporaryFile(file);
        throw new NotFoundError('Vehicle not found or unauthorized access');
      }

      persistedDocument = await storage.persistUploadedFile(file, {
        folder: 'driveportz/insurance',
        resourceType: 'auto',
      });

      const newInsurance = {
        vehicleId: String(vehicleId),
        ownerId: String(ownerUserId),
        provider: String(provider).trim(),
        policyNumber: String(policyNumber).trim(),
        startDate,
        expiryDate,
        documentUrl: persistedDocument.url,
        documentStorageProvider: persistedDocument.storageProvider,
        documentStorageKey: persistedDocument.storageKey,
        documentResourceType: persistedDocument.resourceType || 'auto',
        createdAt: now(),
      };

      const insertResult = await r.insurance.createPolicy(newInsurance);
      newInsurance._id = insertResult.insertedId;
      policyStored = true;

      const latestPolicy = await r.insurance.listForVehicle(vehicleId, { limit: 1 });
      if (latestPolicy.length > 0 && String(latestPolicy[0]._id) === String(insertResult.insertedId)) {
        await r.vehicles.updateInsuranceSummary(vehicleObjectId, ownerUserId, {
          insuranceProvider: newInsurance.provider,
          insuranceExpiry: expiryDate,
          insuranceDocumentUrl: persistedDocument.url,
          insuranceDocumentStorageProvider: persistedDocument.storageProvider,
          insuranceDocumentStorageKey: persistedDocument.storageKey,
          insuranceDocumentResourceType: persistedDocument.resourceType || 'auto',
        });
      }

      return {
        msg: 'Insurance policy logged successfully',
        insurance: newInsurance,
      };
    } catch (err) {
      if (!policyStored && persistedDocument) {
        await storage.deletePersistedFile(persistedDocument);
      } else if (!persistedDocument) {
        storage.removeTemporaryFile(file);
      }
      throw err;
    }
  }

  async function listPolicies(ownerUserId, vehicleId) {
    if (!ObjectId.isValid(vehicleId) || String(vehicleId).length !== 24) {
      throw new ValidationError('Invalid vehicle ID');
    }
    const r = resolveRepos();
    const vehicle = await r.vehicles.findActiveForOwner(vehicleId, ownerUserId);
    if (!vehicle) {
      throw new NotFoundError('Vehicle not found or unauthorized access');
    }
    return r.insurance.listForOwnerVehicle(vehicleId, ownerUserId);
  }

  return { addPolicy, listPolicies };
}

module.exports = { createInsuranceService };
