/**
 * Financial Integrity route service.
 */
const {
  runFinancialIntegrityScan,
  resolveFinancialIntegrityIssue,
} = require('./financialIntegrityService');

function createFinancialIntegrityRouteService({ repos }) {
  function getSummary() {
    return repos.financialGovernance.getIntegritySummary();
  }

  async function listIssues({ status = 'OPEN', page = 1, limit = 20 } = {}) {
    const query = {};
    if (status && status !== 'ALL') query.status = status;

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    const { items, total } = await repos.financialGovernance.listIntegrityIssues(query, { skip, limit: limitNum });
    return {
      issues: items,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  function runScan() {
    return runFinancialIntegrityScan(repos.financialGovernance.db);
  }

  function resolveIssue(id, { adminId, resolutionNote }) {
    return resolveFinancialIntegrityIssue(id, {
      adminId,
      resolutionNote,
      dbInstance: repos.financialGovernance.db,
    });
  }

  return { getSummary, listIssues, runScan, resolveIssue };
}

module.exports = { createFinancialIntegrityRouteService };
