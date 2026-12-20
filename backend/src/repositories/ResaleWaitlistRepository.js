/**
 * Premium Resale Report Waitlist repository (`resale_waitlist` collection).
 */
const { BaseRepository } = require('./BaseRepository');

const WAITLIST_COLLECTION = 'resale_waitlist';

class ResaleWaitlistRepository extends BaseRepository {
  constructor(db) {
    super(db, WAITLIST_COLLECTION);
  }

  findByEmailAndVehicle(email, vehicleId) {
    return this.collection.findOne({ email, vehicleId });
  }

  insertEntry(doc) {
    return this.collection.insertOne(doc);
  }

  listByUserId(userId, limit = 50) {
    return this.collection
      .find({ userId: String(userId) })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
  }

  async listPage(filter, { skip, limit }) {
    const [items, total] = await Promise.all([
      this.collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      this.collection.countDocuments(filter),
    ]);
    return { items, total };
  }
}

module.exports = { ResaleWaitlistRepository, WAITLIST_COLLECTION };
