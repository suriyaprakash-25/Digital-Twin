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
        deliveryType: 'authenticated',
      });

      const uploadedAt = now();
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
        documentDeliveryType: persistedDocument.deliveryType || 'authenticated',
        documentFormat: persistedDocument.format || null,
        documentConsentAt: uploadedAt,
        createdAt: uploadedAt,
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
          insuranceDocumentDeliveryType: persistedDocument.deliveryType || 'authenticated',
          insuranceDocumentFormat: persistedDocument.format || null,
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

  async function getPolicyDocumentAccessUrl(ownerUserId, policyId) {
    if (!ObjectId.isValid(policyId) || String(policyId).length !== 24) {
      throw new ValidationError('Invalid policy ID');
    }
    const policy = await resolveRepos().insurance.findPolicyByIdForOwner(policyId, ownerUserId);
    if (!policy) throw new NotFoundError('Insurance policy not found or unauthorized access');
    if (!policy.documentUrl) throw new NotFoundError('Policy document not found');
    const access = storage.generateSignedAccessUrl({
      url: policy.documentUrl,
      storageProvider: policy.documentStorageProvider,
      storageKey: policy.documentStorageKey,
      resourceType: policy.documentResourceType || 'image',
      deliveryType: policy.documentDeliveryType || 'upload',
      format: policy.documentFormat || null,
    });
    if (!access?.url) throw new NotFoundError('Policy document unavailable');
    return access;
  }

  async function deletePolicyDocument(ownerUserId, policyId) {
    if (!ObjectId.isValid(policyId) || String(policyId).length !== 24) {
      throw new ValidationError('Invalid policy ID');
    }
    const r = resolveRepos();
    const policy = await r.insurance.findPolicyByIdForOwner(policyId, ownerUserId);
    if (!policy) throw new NotFoundError('Insurance policy not found or unauthorized access');
    if (policy.documentUrl || policy.documentStorageKey) {
      await storage.deletePersistedFile({
        url: policy.documentUrl,
        storageProvider: policy.documentStorageProvider,
        storageKey: policy.documentStorageKey,
        resourceType: policy.documentResourceType || 'image',
        deliveryType: policy.documentDeliveryType || 'upload',
      });
    }
    await r.insurance.updatePolicyById(policyId, {
      documentUrl: null,
      documentStorageProvider: null,
      documentStorageKey: null,
      documentResourceType: null,
      documentDeliveryType: null,
      documentFormat: null,
    });
    return { msg: 'Policy document permanently deleted' };
  }

  return { addPolicy, listPolicies, getPolicyDocumentAccessUrl, deletePolicyDocument };
}

module.exports = { createInsuranceService };
