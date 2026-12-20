/**
 * Multi-entity financial risk cases service.
 */
const { NotFoundError } = require('../core/errors');
const { logFinancialAudit } = require('./auditService');
const { placeSettlementHold } = require('./settlementGovernanceService');

function createRiskCaseService({ repos, now = () => new Date() }) {
  async function listCases({ page = 1, limit = 20, status = 'ALL', level = 'ALL', search = '' } = {}) {
    const query = {};
    if (status !== 'ALL') query.status = status;
    if (level !== 'ALL') query.riskLevel = level;
    if (search) {
      query.$or = [
        { riskCaseNumber: { $regex: search, $options: 'i' } },
        { 'entities.garageId': { $regex: search, $options: 'i' } },
        { 'entities.userId': { $regex: search, $options: 'i' } },
        { 'entities.paymentId': { $regex: search, $options: 'i' } },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    const { items, total } = await repos.financialGovernance.listRiskCases(query, { skip, limit: limitNum });
    return {
      riskCases: items,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  async function getCase(id) {
    const riskCase = await repos.financialGovernance.findRiskCaseByRef(id);
    if (!riskCase) throw new NotFoundError('Risk case not found');
    return riskCase;
  }

  async function executeAction(id, { action, note, adminUser }) {
    const riskCase = await repos.financialGovernance.findRiskCaseByRef(id);
    if (!riskCase) throw new NotFoundError('Risk case not found');

    const timestamp = now();
    const actionRecord = {
      action,
      note: note || 'Action executed by risk admin',
      executedBy: String(adminUser.id),
      timestamp,
    };

    let updatedStatus = riskCase.status;
    if (action === 'ESCALATE') updatedStatus = 'ESCALATED';

    if (action === 'HOLD_SETTLEMENT' && riskCase.entities?.garageId) {
      await placeSettlementHold({
        settlementId: riskCase.entities?.settlementId,
        garageId: riskCase.entities?.garageId,
        reason: 'RISK_REVIEW',
        note: `Hold placed via Risk Case ${riskCase.riskCaseNumber}: ${note || 'High Risk Score'}`,
        adminId: adminUser.id,
        dbInstance: repos.financialGovernance.db,
      });
    }

    await repos.financialGovernance.pushRiskCaseAction(riskCase._id, updatedStatus, actionRecord, timestamp);

    await logFinancialAudit({
      actorId: String(adminUser.id),
      actorRole: 'ADMIN',
      garageId: riskCase.entities?.garageId,
      action: `RISK_ACTION_${action}`,
      resourceType: 'RISK_CASE',
      resourceId: riskCase.riskCaseNumber,
      afterState: { action, note, status: updatedStatus },
      dbInstance: repos.financialGovernance.db,
    });

    return { message: `Risk action ${action} executed successfully` };
  }

  async function assignCase(id, { adminId, currentAdminId }) {
    const riskCase = await repos.financialGovernance.findRiskCaseByRef(id);
    if (!riskCase) throw new NotFoundError('Risk case not found');

    await repos.financialGovernance.updateRiskCase(riskCase._id, {
      assignedAdmin: String(adminId || currentAdminId),
      status: 'UNDER_REVIEW',
      updatedAt: now(),
    });
    return { message: 'Risk case assigned' };
  }

  async function resolveCase(id, { resolutionStatus = 'CLEARED', resolutionNote = '', adminUser }) {
    const riskCase = await repos.financialGovernance.findRiskCaseByRef(id);
    if (!riskCase) throw new NotFoundError('Risk case not found');

    const timestamp = now();
    await repos.financialGovernance.updateRiskCase(riskCase._id, {
      status: resolutionStatus,
      resolutionNote,
      resolvedBy: String(adminUser.id),
      resolvedAt: timestamp,
      updatedAt: timestamp,
    });

    await logFinancialAudit({
      actorId: String(adminUser.id),
      actorRole: 'ADMIN',
      garageId: riskCase.entities?.garageId,
      action: 'RISK_CASE_RESOLVED',
      resourceType: 'RISK_CASE',
      resourceId: riskCase.riskCaseNumber,
      afterState: { resolutionStatus, resolutionNote },
      dbInstance: repos.financialGovernance.db,
    });

    return { message: `Risk case resolved as ${resolutionStatus}` };
  }

  return { listCases, getCase, executeAction, assignCase, resolveCase };
}

module.exports = { createRiskCaseService };
