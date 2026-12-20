/**
 * Settlements (read models + REQUESTED inserts; status changes go through transitionSettlement).
 * Owned by: invoices/earnings refactor (admin read models kept).
 * Add query methods here instead of calling db.collection('settlements') from routes or services.
 */
const { BaseRepository, toObjectId } = require('./BaseRepository');
const { num, countWhere, sumWhere, inList, aggregateKpis } = require('../core/aggregation');

const SETTLEMENT_STATUS_GROUPS = Object.freeze({
  PENDING: Object.freeze(['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'RETRY_PENDING']),
  // COMPLETED is the legacy alias of SETTLED.
  SETTLED: Object.freeze(['SETTLED', 'COMPLETED']),
});

/** One document per garage while a settlement request is being created (see acquireRequestLock). */
const REQUEST_LOCK_COLLECTION = 'settlement_request_locks';
const DUPLICATE_KEY = 11000;

/** Payout value of a settlement: the approved amount, falling back to the requested amount. */
const PAYOUT_AMOUNT = { $ifNull: ['$approvedAmount', '$requestedAmount'] };

class SettlementRepository extends BaseRepository {
  constructor(db) {
    super(db, 'settlements');
  }

  /** Pending/settled counts and volumes over all settlements, computed in MongoDB. */
  async getAdminKpis() {
    const isPending = inList('$status', SETTLEMENT_STATUS_GROUPS.PENDING);
    const isSettled = inList('$status', SETTLEMENT_STATUS_GROUPS.SETTLED);
    const kpis = await aggregateKpis(this.collection, {
      pendingCount: countWhere(isPending),
      completedCount: countWhere(isSettled),
      totalPendingVolume: sumWhere(isPending, PAYOUT_AMOUNT),
      totalSettledVolume: sumWhere(isSettled, PAYOUT_AMOUNT),
    });
    return { ...kpis, totalRequests: kpis.total };
  }

  /** Most recently requested first. */
  findPageForAdmin(filter, page) {
    return this.findPage(filter, page, { sort: { requestedAt: -1 } });
  }

  // ----- Garage-facing settlements (services/earnings) ------------------------------------------

  /** Most recently requested first, for one garage (all of its id aliases). */
  findPageForGarage(garageIds, { status } = {}, page) {
    const filter = { garageId: { $in: garageIds } };
    if (status) filter.status = String(status);
    return this.findPage(filter, page, { sort: { requestedAt: -1, _id: -1 } });
  }

  /** A settlement by _id or by its human-readable settlement number. */
  findByReference(ref) {
    const objectId = toObjectId(ref);
    const clauses = [{ settlementId: String(ref) }];
    if (objectId) clauses.unshift({ _id: objectId });
    return this.findOne({ $or: clauses });
  }

  /**
   * Inserts a new settlement. Only the initial REQUESTED state may be written here; every later
   * status change must go through settlementStateMachine.transitionSettlement.
   */
  insertRequested(doc) {
    if (doc.status !== 'REQUESTED') throw new Error('insertRequested only creates REQUESTED settlements');
    return this.insertOne(doc);
  }

  get requestLocks() {
    return this.db.collection(REQUEST_LOCK_COLLECTION);
  }

  get holdsCollection() {
    return this.db.collection('settlement_holds');
  }

  get schedulesCollection() {
    return this.db.collection('settlement_schedules');
  }

  /**
   * Find an active hold on a garage partner.
   */
  findActiveHold(garageIds) {
    const list = Array.isArray(garageIds) ? garageIds : [garageIds];
    return this.holdsCollection.findOne({ garageId: { $in: list }, active: true });
  }

  /**
   * All active holds currently placed across the platform.
   */
  findAllActiveHolds() {
    return this.holdsCollection.find({ active: true }).toArray();
  }

  /**
   * Find the payout schedule configuration for a garage partner.
   */
  findSchedule(garageIds) {
    const list = Array.isArray(garageIds) ? garageIds : [garageIds];
    return this.schedulesCollection.findOne({ garageId: { $in: list } });
  }

  /**
   * Find any active settlement in progress for a garage.
   */
  findActiveSettlement(garageIds, statuses = SETTLEMENT_STATUS_GROUPS.PENDING) {
    const list = Array.isArray(garageIds) ? garageIds : [garageIds];
    return this.findOne({
      garageId: { $in: list },
      status: { $in: statuses },
    });
  }

  /**
   * Find settlements matching pending status groups across the platform.
   */
  findPending(statuses = SETTLEMENT_STATUS_GROUPS.PENDING) {
    return this.find({ status: { $in: statuses } });
  }

  /**
   * Find pending settlements for a specific garage.
   */
  findPendingForGarage(garageIds, statuses = SETTLEMENT_STATUS_GROUPS.PENDING) {
    const list = Array.isArray(garageIds) ? garageIds : [garageIds];
    return this.find({
      garageId: { $in: list },
      status: { $in: statuses },
    });
  }

  /**
   * Find settled settlements completed since a given date.
   */
  findSettledSince(sinceDate, statuses = SETTLEMENT_STATUS_GROUPS.SETTLED) {
    return this.find({
      status: { $in: statuses },
      createdAt: { $gte: sinceDate },
    });
  }

  /**
   * Find past settled payouts for a garage, newest first.
   */
  findPastSettledForGarage(garageIds, limit = 10, statuses = SETTLEMENT_STATUS_GROUPS.SETTLED) {
    const list = Array.isArray(garageIds) ? garageIds : [garageIds];
    return this.find(
      { garageId: { $in: list }, status: { $in: statuses } },
      { sort: { createdAt: -1 }, limit },
    );
  }

  /**
   * Per-garage mutex for settlement requests, enforced by the unique _id of the lock document
   * (a unique constraint, not a read-then-write check). Expired locks are reclaimed first.
   * @returns {Promise<boolean>} true when this caller now holds the lock
   */
  async acquireRequestLock(key, token, { now, ttlMs }) {
    await this.requestLocks.deleteOne({ _id: key, expiresAt: { $lte: now } });
    try {
      await this.requestLocks.insertOne({ _id: key, token, createdAt: now, expiresAt: new Date(now.getTime() + ttlMs) });
      return true;
    } catch (err) {
      if (err && err.code === DUPLICATE_KEY) return false;
      throw err;
    }
  }

  releaseRequestLock(key, token) {
    return this.requestLocks.deleteOne({ _id: key, token });
  }

  getOperationsSummaryKpis(statusEnum) {
    const { equals } = require('../core/aggregation');
    const amount = { $ifNull: ['$approvedAmount', '$requestedAmount'] };
    const SETTLED_STATES = [statusEnum.SETTLED, 'COMPLETED'];
    const FAILED_STATES = [statusEnum.FAILED, statusEnum.FAILED_PERMANENTLY];
    const CLOSED_STATES = ['SETTLED', 'COMPLETED', 'REJECTED', 'CANCELLED'];
    const awaitingSecondApproval = {
      $and: [
        { $eq: ['$isHighValue', true] },
        { $lt: [{ $ifNull: ['$approvalCount', 0] }, { $ifNull: ['$requiredApprovalCount', 2] }] },
        { $not: [inList('$status', CLOSED_STATES)] },
      ],
    };
    return aggregateKpis(this.collection, {
      pendingAmount: sumWhere(equals('$status', statusEnum.REQUESTED), amount),
      pendingCount: countWhere(equals('$status', statusEnum.REQUESTED)),
      underReviewAmount: sumWhere(equals('$status', statusEnum.UNDER_REVIEW), amount),
      underReviewCount: countWhere(equals('$status', statusEnum.UNDER_REVIEW)),
      processingAmount: sumWhere(equals('$status', statusEnum.PROCESSING), amount),
      processingCount: countWhere(equals('$status', statusEnum.PROCESSING)),
      settledAmount: sumWhere(inList('$status', SETTLED_STATES), amount),
      settledCount: countWhere(inList('$status', SETTLED_STATES)),
      failedCount: countWhere(inList('$status', FAILED_STATES)),
      retryQueueCount: countWhere(equals('$status', statusEnum.RETRY_PENDING)),
      highValuePendingAmount: sumWhere(awaitingSecondApproval, amount),
      highValuePendingCount: countWhere(awaitingSecondApproval),
    });
  }

  findOperationsPending(statuses) {
    return this.find({ status: { $in: statuses } }, { sort: { createdAt: -1 } });
  }

  findOperationsHighValue(statuses) {
    return this.find({ isHighValue: true, status: { $in: statuses } }, { sort: { createdAt: -1 } });
  }
}

module.exports = { SettlementRepository, SETTLEMENT_STATUS_GROUPS };
