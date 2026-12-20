/**
 * Financial operations & settlement governance route service.
 */
const { NotFoundError, ValidationError } = require('../core/errors');
const { SETTLEMENT_STATUS, transitionSettlement, normalizeSettlementStatus } = require('./settlementStateMachine');
const { approveSettlement, placeSettlementHold, releaseSettlementHold } = require('./settlementGovernanceService');
const { scheduleSettlementRetry } = require('./settlementRetryService');
const { getSettlementProvider } = require('./settlementProvider');
const { logFinancialAudit } = require('./auditService');

function createSettlementGovernanceRouteService({ repos, now = () => new Date() }) {
  async function getOperationsSummary() {
    const [kpi, activeHoldsCount, openReconciliationsCount] = await Promise.all([
      repos.settlements.getOperationsSummaryKpis(SETTLEMENT_STATUS),
      repos.financialGovernance.countActiveSettlementHolds(),
      repos.financialGovernance.countOpenSettlementReconciliations(),
    ]);
    return {
      pendingAmount: kpi.pendingAmount,
      pendingCount: kpi.pendingCount,
      underReviewAmount: kpi.underReviewAmount,
      underReviewCount: kpi.underReviewCount,
      highValuePendingAmount: kpi.highValuePendingAmount,
      highValuePendingCount: kpi.highValuePendingCount,
      processingAmount: kpi.processingAmount,
      processingCount: kpi.processingCount,
      settledAmount: kpi.settledAmount,
      settledCount: kpi.settledCount,
      failedCount: kpi.failedCount,
      retryQueueCount: kpi.retryQueueCount,
      activeHoldsCount,
      openReconciliationsCount,
    };
  }

  function listPending() {
    return repos.settlements.findOperationsPending([
      SETTLEMENT_STATUS.REQUESTED,
      SETTLEMENT_STATUS.UNDER_REVIEW,
      SETTLEMENT_STATUS.APPROVED,
    ]);
  }

  function listHighValue() {
    return repos.settlements.findOperationsHighValue([
      SETTLEMENT_STATUS.REQUESTED,
      SETTLEMENT_STATUS.UNDER_REVIEW,
      SETTLEMENT_STATUS.APPROVED,
    ]);
  }

  function approve(settlementId, { adminUser, req }) {
    return approveSettlement({
      settlementId,
      adminId: adminUser.id,
      role: adminUser.adminRole || adminUser.role || 'FINANCE_ADMIN',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      dbInstance: repos.settlements.db,
    });
  }

  async function reject(settlementId, { reason, adminUser, req }) {
    const settlement = await repos.settlements.findByReference(settlementId);
    if (!settlement) throw new NotFoundError('Settlement not found');
    if (normalizeSettlementStatus(settlement.status) === SETTLEMENT_STATUS.SETTLED) {
      throw new ValidationError('Cannot reject an already settled settlement');
    }

    const timestamp = now();
    await transitionSettlement({
      collection: repos.settlements.collection,
      settlement,
      to: SETTLEMENT_STATUS.REJECTED,
      set: {
        failureReason: reason || 'Rejected by finance admin',
        rejectedBy: String(adminUser.id),
        rejectedAt: timestamp,
      },
    });

    if (settlement.earningsIds && settlement.earningsIds.length > 0) {
      await repos.earnings.unlockForRejectedSettlement(settlement.earningsIds, timestamp);
    }

    await logFinancialAudit({
      actorId: String(adminUser.id),
      actorRole: adminUser.adminRole || adminUser.role || 'ADMIN',
      garageId: settlement.garageId,
      settlementId: settlement.settlementId,
      action: 'SETTLEMENT_REJECTED',
      resourceType: 'SETTLEMENT',
      resourceId: String(settlement._id),
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      afterState: { status: SETTLEMENT_STATUS.REJECTED, reason },
      dbInstance: repos.settlements.db,
    });

    return { message: `Settlement ${settlement.settlementId} rejected and earnings unlocked.` };
  }

  function placeHold(settlementId, { reason, note, adminUser, req }) {
    return placeSettlementHold({
      settlementId,
      reason,
      note,
      adminId: adminUser.id,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      dbInstance: repos.settlements.db,
    });
  }

  function releaseHold(settlementId, { holdId, releaseNote, adminUser, req }) {
    return releaseSettlementHold({
      settlementId,
      holdId,
      releaseNote,
      adminId: adminUser.id,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      dbInstance: repos.settlements.db,
    });
  }

  async function processSettlement(settlementId, { simulationMode, adminUser, req }) {
    const settlement = await repos.settlements.findByReference(settlementId);
    if (!settlement) return { statusCode: 404, body: { success: false, message: 'Settlement not found' } };

    if (normalizeSettlementStatus(settlement.status) === SETTLEMENT_STATUS.SETTLED) {
      return { statusCode: 400, body: { success: false, message: 'Settlement has already been settled' } };
    }

    const activeHold = await repos.financialGovernance.findActiveHoldForSettlementOrGarage(settlement.settlementId, settlement.garageId);
    if (activeHold) {
      return { statusCode: 400, body: { success: false, message: `Cannot process payout: Active settlement hold present (${activeHold.reason})` } };
    }

    const reqApprovals = settlement.requiredApprovalCount || 1;
    const currentApprovals = settlement.approvalCount || (settlement.approvals ? settlement.approvals.length : 0);
    if (currentApprovals < reqApprovals && settlement.status !== SETTLEMENT_STATUS.APPROVED) {
      return {
        statusCode: 400,
        body: { success: false, message: `Settlement requires ${reqApprovals} approval(s) prior to payout processing (Current: ${currentApprovals})` },
      };
    }

    const timestamp = now();
    const payoutProfile = await repos.financialGovernance.findPayoutProfileByGarageId(settlement.garageId);
    const provider = getSettlementProvider();
    const processing = await transitionSettlement({
      collection: repos.settlements.collection,
      settlement,
      to: SETTLEMENT_STATUS.PROCESSING,
      set: { processingStartedBy: String(adminUser.id), processingStartedAt: timestamp },
    });

    let result;
    try {
      result = await provider.processSettlement({ settlement: processing, payoutProfile, simulationMode });
    } catch (providerErr) {
      result = { success: false, failureReason: providerErr.message, failureCode: 'PROVIDER_EXCEPTION', isTemporary: true };
    }

    if (result.success) {
      await transitionSettlement({
        collection: repos.settlements.collection,
        settlement: processing,
        to: SETTLEMENT_STATUS.SETTLED,
        set: {
          transferId: result.transferId,
          providerTransactionId: result.providerTransactionId,
          providerReference: result.providerReference,
          provider: result.provider,
          providerMessage: result.message,
          processedBy: String(adminUser.id),
          processedAt: timestamp,
          settledAt: timestamp,
          completedAt: timestamp,
        },
      });

      if (settlement.earningsIds && settlement.earningsIds.length > 0) {
        await repos.earnings.markSettledByIds(settlement.earningsIds, timestamp);
      }

      await logFinancialAudit({
        actorId: String(adminUser.id),
        actorRole: adminUser.adminRole || adminUser.role || 'ADMIN',
        garageId: settlement.garageId,
        settlementId: settlement.settlementId,
        action: 'SETTLEMENT_SETTLED',
        resourceType: 'SETTLEMENT',
        resourceId: String(settlement._id),
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        afterState: { status: SETTLEMENT_STATUS.SETTLED, transferId: result.transferId },
        dbInstance: repos.settlements.db,
      });

      return {
        statusCode: 200,
        body: {
          success: true,
          message: 'Settlement payout processed successfully (MOCK_TEST_MODE).',
          settlement: { settlementId: settlement.settlementId, status: SETTLEMENT_STATUS.SETTLED, transferId: result.transferId },
        },
      };
    }

    const retryResult = await scheduleSettlementRetry({
      settlementId: settlement.settlementId,
      failureReason: result.failureReason,
      failureCode: result.failureCode,
      dbInstance: repos.settlements.db,
    });
    return {
      statusCode: 400,
      body: { success: false, message: result.failureReason || 'Settlement payout failed at gateway', retryResult },
    };
  }

  function retry(settlementId) {
    return scheduleSettlementRetry({
      settlementId,
      failureReason: 'Manual admin retry initiated',
      failureCode: 'MANUAL_RETRY',
      dbInstance: repos.settlements.db,
    });
  }

  async function getSettlementAudit(settlementId) {
    const settlement = await repos.settlements.findByReference(settlementId);
    if (!settlement) throw new NotFoundError('Settlement not found');
    return repos.financialGovernance.findAuditLogsForSettlement(settlement.settlementId, settlement._id);
  }

  return {
    getOperationsSummary,
    listPending,
    listHighValue,
    approve,
    reject,
    placeHold,
    releaseHold,
    processSettlement,
    retry,
    getSettlementAudit,
  };
}

module.exports = { createSettlementGovernanceRouteService };
