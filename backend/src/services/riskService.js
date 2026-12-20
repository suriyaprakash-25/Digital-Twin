/**
 * Admin payment risk event service.
 */
const { safeSearchRegex } = require('../core/text');
const { NotFoundError } = require('../core/errors');
const { logFinancialAudit } = require('./auditService');

function createRiskService({ repos, now = () => new Date() }) {
  async function getSummary() {
    const { total, criticalCount, highCount, mediumCount, openCount } = await repos.financialGovernance.getRiskSummaryKpis();
    return {
      totalFlagged: total,
      criticalCount,
      highCount,
      mediumCount,
      openCount,
      reviewedCount: total - openCount,
    };
  }

  async function listEvents({ page = 1, limit = 20, level = 'ALL', status = 'ALL', search = '' } = {}) {
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;

    const query = {};
    if (level && level !== 'ALL') query.riskLevel = level;
    if (status && status !== 'ALL') query.status = status;

    if (search && search.trim() !== '') {
      const regex = safeSearchRegex(search);
      query.$or = [
        { paymentId: regex },
        { orderId: regex },
        { invoiceId: regex },
        { userId: regex },
        { garageId: regex },
      ];
    }

    const { items: rawList, total } = await repos.financialGovernance.listRiskEvents(query, { skip, limit: limitNum });
    const formatted = rawList.map((r) => ({
      id: String(r._id),
      paymentId: r.paymentId,
      userId: r.userId,
      garageId: r.garageId,
      invoiceId: r.invoiceId,
      operation: r.operation,
      amount: r.amount,
      riskScore: r.riskScore,
      riskLevel: r.riskLevel,
      riskFlags: r.riskFlags || [],
      status: r.status || 'OPEN',
      reviewedAt: r.reviewedAt,
      reviewedBy: r.reviewedBy,
      reviewNote: r.reviewNote,
      createdAt: r.createdAt,
    }));

    return {
      riskEvents: formatted,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  async function getEventDossier(id) {
    const event = await repos.financialGovernance.findRiskEventById(id);
    if (!event) throw new NotFoundError('Risk event not found');

    const paymentDetails = event.paymentId
      ? await repos.payments.findByAnyGatewayOrId(event.paymentId)
      : null;

    return {
      id: String(event._id),
      ...event,
      paymentDetails,
    };
  }

  async function handleAction(id, { action = 'MARK_REVIEWED', reviewNote, adminUser, req }) {
    const event = await repos.financialGovernance.findRiskEventById(id);
    if (!event) throw new NotFoundError('Risk event not found');

    let newStatus = 'REVIEWED';
    if (action === 'CLEAR_RISK') newStatus = 'CLEARED';
    else if (action === 'ESCALATE') newStatus = 'ESCALATED';

    const timestamp = now();
    await repos.financialGovernance.updateRiskEvent(event._id, {
      status: newStatus,
      reviewedAt: timestamp,
      reviewedBy: String(adminUser.id),
      reviewNote: String(reviewNote || '').trim(),
      updatedAt: timestamp,
    });

    await logFinancialAudit({
      actorId: adminUser.id,
      actorRole: 'ADMIN',
      action: `RISK_${action}`,
      resourceType: 'RISK_EVENT',
      resourceId: String(event._id),
      beforeState: { status: event.status },
      afterState: { status: newStatus, reviewNote },
      req,
      dbInstance: repos.financialGovernance.db,
    });

    return { message: `Risk event updated to ${newStatus}` };
  }

  return { getSummary, listEvents, getEventDossier, handleAction };
}

module.exports = { createRiskService };
