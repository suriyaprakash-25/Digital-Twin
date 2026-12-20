/**
 * Admin payment reconciliation query, run and resolution service.
 */
const { safeSearchRegex } = require('../core/text');
const { NotFoundError, ValidationError } = require('../core/errors');
const { RECONCILIATION_STATUS } = require('../models/Reconciliation');
const {
  reconcilePayment,
  runBatchReconciliation,
} = require('./reconciliationService');

function createReconciliationAdminService({ repos, now = () => new Date() }) {
  async function getSummary() {
    const {
      total,
      matched,
      mismatched,
      missing,
      pending,
      resolved,
      totalMismatchAmount,
    } = await repos.financialGovernance.getReconciliationSummaryKpis(RECONCILIATION_STATUS);

    return {
      totalChecked: total,
      matched,
      mismatched,
      missing,
      pending,
      resolved,
      totalMismatchAmount,
    };
  }

  async function listRecords({ page = 1, limit = 20, status = 'ALL', mismatchType = 'ALL', search = '' } = {}) {
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;

    const query = {};
    if (status && status !== 'ALL') query.reconciliationStatus = status;
    if (mismatchType && mismatchType !== 'ALL') query.mismatchType = mismatchType;
    if (search && search.trim() !== '') {
      const regex = safeSearchRegex(search);
      query.$or = [
        { invoiceNumber: regex },
        { paymentId: regex },
        { razorpayPaymentId: regex },
        { garageName: regex },
        { vehicleNumber: regex },
      ];
    }

    const { items: rawList, total } = await repos.financialGovernance.listReconciliations(query, { skip, limit: limitNum });
    const formatted = rawList.map((r) => ({
      id: String(r._id),
      paymentId: r.paymentId,
      razorpayPaymentId: r.razorpayPaymentId,
      razorpayOrderId: r.razorpayOrderId,
      invoiceNumber: r.invoiceNumber,
      garageName: r.garageName,
      serviceType: r.serviceType,
      vehicleNumber: r.vehicleNumber,
      expectedAmount: r.expectedAmount,
      razorpayAmount: r.razorpayAmount,
      amountDifference: r.amountDifference,
      expectedPaymentStatus: r.expectedPaymentStatus,
      razorpayPaymentStatus: r.razorpayPaymentStatus,
      expectedRefundAmount: r.expectedRefundAmount,
      razorpayRefundAmount: r.razorpayRefundAmount,
      reconciliationStatus: r.reconciliationStatus,
      mismatchType: r.mismatchType,
      mismatchDetails: r.mismatchDetails || [],
      checkedAt: r.checkedAt,
      resolvedAt: r.resolvedAt,
      resolutionNote: r.resolutionNote,
    }));

    return {
      reconciliations: formatted,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  async function getById(id) {
    const doc = await repos.financialGovernance.findReconciliationByRef(id);
    if (!doc) throw new NotFoundError('Reconciliation record not found');
    return { id: String(doc._id), ...doc };
  }

  async function runManual({ paymentId, hours = 24, limit = 50, adminId }) {
    const db = repos.financialGovernance.db;
    if (paymentId) {
      const objId = repos.payments.toObjectId(paymentId);
      const paymentDoc = objId
        ? await repos.payments.findOne({ _id: objId })
        : await repos.payments.findByAnyGatewayOrId(paymentId);
      if (!paymentDoc) throw new NotFoundError('Payment record not found');

      const result = await reconcilePayment({ payment: paymentDoc, dbInstance: db });
      return {
        message: `Reconciliation completed: status ${result.reconciliationStatus}`,
        reconciliation: result,
      };
    }

    const batchResult = await runBatchReconciliation({
      hours: parseInt(hours, 10) || 24,
      limit: parseInt(limit, 10) || 50,
      dbInstance: db,
    });

    await repos.financialGovernance.insertAdminAuditLog({
      adminId: String(adminId),
      action: 'RECONCILIATION_RUN',
      metadata: {
        hours,
        totalChecked: batchResult.totalChecked,
        matched: batchResult.matched,
        mismatched: batchResult.mismatched,
        missing: batchResult.missing,
      },
      timestamp: now(),
    });

    return {
      message: `Batch reconciliation finished for ${batchResult.totalChecked} payments`,
      summary: batchResult,
    };
  }

  async function resolveRecord(id, { resolutionNote, resolutionAction = 'MARK_RESOLVED', adminId }) {
    if (!resolutionNote || resolutionNote.trim() === '') {
      throw new ValidationError('A resolution note is required');
    }

    const doc = await repos.financialGovernance.findReconciliationByRef(id);
    if (!doc) throw new NotFoundError('Reconciliation record not found');

    const timestamp = now();
    await repos.financialGovernance.updateReconciliation(doc._id, {
      reconciliationStatus: RECONCILIATION_STATUS.RESOLVED,
      resolvedAt: timestamp,
      resolvedBy: String(adminId),
      resolutionNote: String(resolutionNote).trim(),
      resolutionAction,
      updatedAt: timestamp,
    });

    await repos.financialGovernance.insertReconciliationAuditLog({
      reconciliationId: String(doc._id),
      paymentId: doc.paymentId,
      adminId: String(adminId),
      action: 'RECONCILIATION_RESOLVED',
      previousStatus: doc.reconciliationStatus,
      newStatus: RECONCILIATION_STATUS.RESOLVED,
      resolutionNote: String(resolutionNote).trim(),
      resolutionAction,
      createdAt: timestamp,
    });

    return { message: 'Reconciliation marked as resolved successfully' };
  }

  return { getSummary, listRecords, getById, runManual, resolveRecord };
}

module.exports = { createReconciliationAdminService };
