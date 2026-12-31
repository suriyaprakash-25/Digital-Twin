/**
 * Vehicle insurance records. Owned by: ownership/passport refactor.
 * Add query methods here instead of calling db.collection('insurance') from routes or services.
 */
const { BaseRepository, idValues, toObjectId } = require('./BaseRepository');

class InsuranceRepository extends BaseRepository {
  constructor(db) {
    super(db, 'insurance');
  }

  /** Policies for a vehicle, latest expiry first (bounded: the passport shows at most a handful). */
  listForVehicle(vehicleId, { limit } = {}) {
    return this.find({ vehicleId: String(vehicleId) }, { sort: { expiryDate: -1 }, limit });
  }

  createPolicy(doc) {
    return this.insertOne(doc);
  }

  listForOwnerVehicle(vehicleId, ownerId) {
    return this.find({ vehicleId: String(vehicleId), ownerId: String(ownerId) }, { sort: { expiryDate: -1 } });
  }

  findPolicyByIdForOwner(policyId, ownerId) {
    const _id = toObjectId(policyId);
    if (!_id) return Promise.resolve(null);
    return this.findOne({ _id, ownerId: { $in: idValues(ownerId) } });
  }

  updatePolicyById(policyId, fields) {
    const _id = toObjectId(policyId);
    if (!_id) return Promise.resolve(null);
    return this.updateOne({ _id }, { $set: fields });
  }
}

module.exports = { InsuranceRepository };
