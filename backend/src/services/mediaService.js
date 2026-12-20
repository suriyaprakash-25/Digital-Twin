/**
 * Media upload, authorisation, retrieval and deletion service.
 */
const { ObjectId } = require('mongodb');
const { ValidationError, ForbiddenError, NotFoundError } = require('../core/errors');

function safeObjectId(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}

function createMediaService({ repos, getRepos, storage, now = () => new Date() }) {
  const resolveRepos = () => repos || getRepos();

  async function isAuthorizedForEntity(user, entityType, entityId) {
    if (user.role === 'ADMIN') return true;
    const objId = safeObjectId(entityId);
    if (!objId) return false;
    const r = resolveRepos();

    if (entityType === 'VEHICLE') {
      const vehicle = await r.vehicles.findOne({ _id: objId });
      return Boolean(vehicle && String(vehicle.ownerId) === String(user.id));
    }

    if (entityType === 'BOOKING') {
      const booking = await r.bookings.findOne({ _id: objId });
      if (!booking) return false;
      if (String(booking.userId) === String(user.id)) return true;
      if (user.role === 'GARAGE') {
        const garage = await r.garages.findOne({ _id: booking.garageId });
        return Boolean(garage && String(garage.ownerUserId) === String(user.id));
      }
      return false;
    }

    if (entityType === 'SERVICE') {
      const service = await r.serviceRecords.findOne({ _id: objId });
      if (!service) return false;
      if (String(service.ownerId) === String(user.id)) return true;
      if (user.role === 'GARAGE' && String(service.createdBy) === String(user.id)) return true;
      return false;
    }

    return false;
  }

  async function uploadMedia(user, { entityId, entityType, category } = {}, file = null) {
    if (!file) {
      throw new ValidationError('No file uploaded');
    }
    if (!entityId || !entityType || !category) {
      storage.removeTemporaryFile(file);
      throw new ValidationError('entityId, entityType, and category are required');
    }

    const normalizedEntityType = String(entityType).toUpperCase();
    const normalizedCategory = String(category).toUpperCase();
    const allowed = await isAuthorizedForEntity(user, normalizedEntityType, entityId);
    if (!allowed) {
      storage.removeTemporaryFile(file);
      throw new ForbiddenError('Forbidden: You do not have permission to attach media to this entity');
    }

    let persisted = null;
    try {
      persisted = await storage.persistUploadedFile(file, {
        folder: `driveportz/media/${normalizedEntityType.toLowerCase()}`,
        resourceType: 'image',
      });

      const newMedia = {
        entityId: String(entityId),
        entityType: normalizedEntityType,
        category: normalizedCategory,
        url: persisted.url,
        storageProvider: persisted.storageProvider,
        storageKey: persisted.storageKey,
        resourceType: persisted.resourceType || 'image',
        uploadedBy: user.id,
        role: user.role,
        createdAt: now(),
      };

      const result = await resolveRepos().media.createMedia(newMedia);
      return {
        msg: 'File uploaded successfully',
        media: { _id: result.insertedId, ...newMedia },
      };
    } catch (err) {
      if (!persisted) storage.removeTemporaryFile(file);
      if (persisted) await storage.deletePersistedFile(persisted);
      throw err;
    }
  }

  async function listForEntity(user, rawEntityType, entityId) {
    const entityType = String(rawEntityType).toUpperCase();
    const allowed = await isAuthorizedForEntity(user, entityType, entityId);
    if (!allowed) {
      throw new ForbiddenError('Forbidden: You do not have permission to view media for this entity');
    }
    return resolveRepos().media.findByEntity(entityType, entityId);
  }

  async function deleteMedia(user, mediaId) {
    const objId = safeObjectId(mediaId);
    if (!objId) throw new ValidationError('Invalid media ID');

    const r = resolveRepos();
    const mediaDoc = await r.media.findOne({ _id: objId });
    if (!mediaDoc) throw new NotFoundError('Media not found');

    const allowed = await isAuthorizedForEntity(user, mediaDoc.entityType, mediaDoc.entityId);
    if (!allowed && String(mediaDoc.uploadedBy) !== String(user.id)) {
      throw new ForbiddenError('Forbidden: You do not have permission to delete this media');
    }

    await storage.deletePersistedFile({
      url: mediaDoc.url,
      storageProvider: mediaDoc.storageProvider,
      storageKey: mediaDoc.storageKey,
      resourceType: mediaDoc.resourceType || 'image',
    });
    await r.media.deleteByObjectId(objId);
    return { msg: 'Media deleted successfully' };
  }

  return { uploadMedia, listForEntity, deleteMedia };
}

module.exports = { createMediaService };
