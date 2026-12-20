/**
 * Repository for financial governance collections:
 * audit logs, integrity issues, risk events, risk cases, reconciliations, alerts, and DB health.
 */
const { ObjectId } = require('mongodb');
const { aggregateKpis, countWhere, sumWhere, equals } = require('../core/aggregation');

function safeObjectId(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}

class FinancialGovernanceRepository {
  constructor(db) {
    this.db = db;
    this.auditLogs = db.collection('financial_audit_logs');
    this.integrityIssues = db.collection('financial_integrity_issues');
    this.riskEvents = db.collection('payment_risk_events');
    this.riskCases = db.collection('risk_cases');
    this.reconciliations = db.collection('payment_reconciliations');
    this.alerts = db.collection('financial_alerts');
    this.settlementHolds = db.collection('settlement_holds');
    this.payoutProfiles = db.collection('garage_payout_profiles');
    this.adminAuditLogs = db.collection('admin_audit_logs');
    this.reconciliationAuditLogs = db.collection('reconciliation_audit_logs');
    this.settlementReconciliations = db.collection('settlement_reconciliation');
  }

  ping() {
    return this.db.command({ ping: 1 });
  }

  stats() {
    return this.db.stats();
  }

  countOpenAlerts() {
    return this.alerts.countDocuments({ status: 'OPEN' });
  }

  countOpenRiskCases() {
    return this.riskCases.countDocuments({ status: 'OPEN' });
  }

  // ---- Audit logs ----------------------------------------------------------------------------
  async getAuditSummary() {
    const [totalLogs, settlementActions, refundActions, paymentActions, disputeActions] = await Promise.all([
      this.auditLogs.countDocuments(),
      this.auditLogs.countDocuments({ action: { $regex: '^SETTLEMENT_' } }),
      this.auditLogs.countDocuments({ action: { $regex: '^REFUND_' } }),
      this.auditLogs.countDocuments({ action: { $regex: '^PAYMENT_' } }),
      this.auditLogs.countDocuments({ action: { $regex: '^DISPUTE_' } }),
    ]);
    return { totalLogs, settlementActions, refundActions, paymentActions, disputeActions };
  }

  async listAuditLogs(query, { skip, limit }) {
    const [items, total] = await Promise.all([
      this.auditLogs.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      this.auditLogs.countDocuments(query),
    ]);
    return { items, total };
  }

  findAuditLogsForSettlement(settlementId, settlementObjectId) {
    return this.auditLogs
      .find({ $or: [{ settlementId }, { resourceId: String(settlementObjectId) }] })
      .sort({ createdAt: -1 })
      .toArray();
  }

  insertAuditLog(doc) {
    return this.auditLogs.insertOne(doc);
  }

  // ---- Integrity issues ----------------------------------------------------------------------
  async getIntegritySummary() {
    const [totalIssues, openIssues, resolvedIssues] = await Promise.all([
      this.integrityIssues.countDocuments(),
      this.integrityIssues.countDocuments({ status: 'OPEN' }),
      this.integrityIssues.countDocuments({ status: 'RESOLVED' }),
    ]);
    return { totalIssues, openIssues, resolvedIssues };
  }

  async listIntegrityIssues(query, { skip, limit }) {
    const [items, total] = await Promise.all([
      this.integrityIssues.find(query).sort({ updatedAt: -1 }).skip(skip).limit(limit).toArray(),
      this.integrityIssues.countDocuments(query),
    ]);
    return { items, total };
  }

  // ---- Risk events ---------------------------------------------------------------------------
  getRiskSummaryKpis() {
    return aggregateKpis(this.riskEvents, {
      criticalCount: countWhere(equals('$riskLevel', 'CRITICAL')),
      highCount: countWhere(equals('$riskLevel', 'HIGH')),
      mediumCount: countWhere(equals('$riskLevel', 'MEDIUM')),
      openCount: countWhere(equals('$status', 'OPEN')),
    });
  }

  async listRiskEvents(query, { skip, limit }) {
    const [items, total] = await Promise.all([
      this.riskEvents.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      this.riskEvents.countDocuments(query),
    ]);
    return { items, total };
  }

  findRiskEventById(id) {
    const rId = safeObjectId(id);
    return rId ? this.riskEvents.findOne({ _id: rId }) : Promise.resolve(null);
  }

  updateRiskEvent(objectId, setFields) {
    return this.riskEvents.updateOne({ _id: objectId }, { $set: setFields });
  }

  // ---- Risk cases ----------------------------------------------------------------------------
  async listRiskCases(query, { skip, limit }) {
    const [items, total] = await Promise.all([
      this.riskCases.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      this.riskCases.countDocuments(query),
    ]);
    return { items, total };
  }

  findRiskCaseByRef(id) {
    const cId = safeObjectId(id);
    return cId ? this.riskCases.findOne({ _id: cId }) : this.riskCases.findOne({ riskCaseNumber: id });
  }

  pushRiskCaseAction(objectId, updatedStatus, actionRecord, updatedAt) {
    return this.riskCases.updateOne(
      { _id: objectId },
      { $set: { status: updatedStatus, updatedAt }, $push: { actionsTaken: actionRecord } },
    );
  }

  updateRiskCase(objectId, setFields) {
    return this.riskCases.updateOne({ _id: objectId }, { $set: setFields });
  }

  // ---- Reconciliations -----------------------------------------------------------------------
  getReconciliationSummaryKpis(statusEnum) {
    const isStatus = (status) => equals('$reconciliationStatus', status);
    return aggregateKpis(this.reconciliations, {
      matched: countWhere(isStatus(statusEnum.MATCHED)),
      mismatched: countWhere(isStatus(statusEnum.MISMATCH)),
      missing: countWhere(isStatus(statusEnum.MISSING)),
      pending: countWhere(isStatus(statusEnum.PENDING)),
      resolved: countWhere(isStatus(statusEnum.RESOLVED)),
      totalMismatchAmount: sumWhere(isStatus(statusEnum.MISMATCH), '$amountDifference'),
    });
  }

  async listReconciliations(query, { skip, limit }) {
    const [items, total] = await Promise.all([
      this.reconciliations.find(query).sort({ checkedAt: -1 }).skip(skip).limit(limit).toArray(),
      this.reconciliations.countDocuments(query),
    ]);
    return { items, total };
  }

  findReconciliationByRef(id) {
    const rId = safeObjectId(id);
    return rId ? this.reconciliations.findOne({ _id: rId }) : this.reconciliations.findOne({ paymentId: id });
  }

  updateReconciliation(objectId, setFields) {
    return this.reconciliations.updateOne({ _id: objectId }, { $set: setFields });
  }

  // ---- Holds & Payout Profiles ---------------------------------------------------------------
  findActiveHoldForSettlementOrGarage(settlementId, garageId) {
    return this.settlementHolds.findOne({
      $or: [{ settlementId }, { garageId }],
      active: true,
    });
  }

  findPayoutProfileByGarageId(garageId) {
    return this.payoutProfiles.findOne({ garageId: String(garageId) });
  }

  insertAdminAuditLog(doc) {
    return this.adminAuditLogs.insertOne(doc);
  }

  insertReconciliationAuditLog(doc) {
    return this.reconciliationAuditLogs.insertOne(doc);
  }

  countActiveSettlementHolds() {
    return this.settlementHolds.countDocuments({ active: true });
  }

  countOpenSettlementReconciliations() {
    return this.settlementReconciliations.countDocuments({ status: 'OPEN' });
  }
}

module.exports = { FinancialGovernanceRepository };
