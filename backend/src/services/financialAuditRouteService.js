/**
 * Financial Audit Logs service.
 */
function createFinancialAuditRouteService({ repos }) {
  function getSummary() {
    return repos.financialGovernance.getAuditSummary();
  }

  async function listLogs(queryParams = {}) {
    const {
      page = 1, limit = 20, actorId, action, garageId, settlementId, dateFrom, dateTo, search,
    } = queryParams;

    const query = {};
    if (actorId) query.actorId = actorId;
    if (action && action !== 'ALL') query.action = action;
    if (garageId) query.garageId = garageId;
    if (settlementId) query.settlementId = settlementId;

    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    }

    if (search) {
      query.$or = [
        { action: { $regex: search, $options: 'i' } },
        { settlementId: { $regex: search, $options: 'i' } },
        { garageId: { $regex: search, $options: 'i' } },
        { actorId: { $regex: search, $options: 'i' } },
        { resourceId: { $regex: search, $options: 'i' } },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    const { items, total } = await repos.financialGovernance.listAuditLogs(query, { skip, limit: limitNum });
    return {
      auditLogs: items,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  return { getSummary, listLogs };
}

module.exports = { createFinancialAuditRouteService };
