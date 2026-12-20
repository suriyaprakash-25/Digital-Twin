/**
 * Financial reports route service (garage & admin exports, transactions, commissions).
 */
const { safeSearchRegex } = require('../core/text');
const {
  getGarageFinancialSummary,
  getGarageTransactionsReport,
  getGarageStatement,
  getAdminPlatformFinancialSummary,
  parseDateRange,
} = require('./financialReportService');
const { generateReportExport } = require('./reportExportService');

function createReportsRouteService({ repos }) {
  async function exportGarageReport(userId, { reportType = 'TRANSACTIONS', format = 'csv', period = '30_DAYS', dateFrom, dateTo } = {}) {
    const { from, to } = parseDateRange(period, dateFrom, dateTo);
    const garageIds = await repos.garages.resolveAllIds(userId);
    const docs = await repos.earnings.listCreatedInRange({
      garageId: { $in: garageIds },
      createdAt: { $gte: from, $lte: to },
    });

    const sanitizedData = docs.map((d) => ({
      Invoice_Number: d.invoiceNumber || '—',
      Payment_ID: d.paymentId || '—',
      Vehicle_Number: d.vehicleNumber || '—',
      Service_Type: d.serviceType || '—',
      Gross_Amount_INR: d.grossAmount || 0,
      Platform_Fee_INR: d.platformCommission || 0,
      Garage_Net_INR: d.garageNetAmount || 0,
      Refund_Deduction_INR: d.refundAmount || 0,
      Final_Net_INR: d.netAfterRefund !== undefined ? d.netAfterRefund : d.garageNetAmount,
      Settlement_Status: d.status || 'AVAILABLE',
      Date: d.createdAt ? new Date(d.createdAt).toISOString() : '—',
    }));

    return generateReportExport({
      actorId: userId,
      actorRole: 'GARAGE',
      reportType: String(reportType).toUpperCase(),
      format,
      data: sanitizedData,
      filters: { period, dateFrom, dateTo },
    });
  }

  async function listAdminTransactions({ page = 1, limit = 20, search = '', dateFrom, dateTo, period = '30_DAYS', status = 'ALL' } = {}) {
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;
    const { from, to } = parseDateRange(period, dateFrom, dateTo);

    const query = { createdAt: { $gte: from, $lte: to } };
    if (status && status !== 'ALL') query.status = status;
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

    const { items: rawList, total } = await repos.earnings.listReportTransactionsPage(query, { skip, limit: limitNum });
    const formatted = rawList.map((e) => ({
      id: String(e._id),
      invoiceNumber: e.invoiceNumber,
      paymentId: e.paymentId,
      razorpayPaymentId: e.razorpayPaymentId,
      garageName: e.garageName || 'Authorized Garage',
      vehicleNumber: e.vehicleNumber,
      serviceType: e.serviceType,
      grossAmount: e.grossAmount,
      platformCommission: e.platformCommission,
      garageNetAmount: e.garageNetAmount,
      refundAmount: e.refundAmount || 0,
      finalNetAmount: e.netAfterRefund !== undefined ? e.netAfterRefund : e.garageNetAmount,
      status: e.status,
      date: e.createdAt,
    }));

    return {
      transactions: formatted,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  async function getAdminCommissions({ period = '30_DAYS', dateFrom, dateTo } = {}) {
    const { from, to } = parseDateRange(period, dateFrom, dateTo);
    const docs = await repos.earnings.listCreatedInRange({ createdAt: { $gte: from, $lte: to } });

    let totalGrossPaise = 0;
    let totalCommissionPaise = 0;
    let totalGarageNetPaise = 0;

    const commissions = docs.map((d) => {
      totalGrossPaise += d.grossPaise || Math.round(d.grossAmount * 100);
      totalCommissionPaise += d.platformCommissionPaise || Math.round(d.platformCommission * 100);
      totalGarageNetPaise += d.garageNetPaise || Math.round(d.garageNetAmount * 100);
      return {
        id: String(d._id),
        invoiceNumber: d.invoiceNumber,
        paymentId: d.paymentId,
        garageName: d.garageName,
        grossAmount: d.grossAmount,
        commissionRate: d.commissionSnapshot?.rate || d.commissionRate || 5,
        platformCommission: d.platformCommission,
        garageNetAmount: d.garageNetAmount,
        date: d.createdAt,
      };
    });

    return {
      summary: {
        totalGrossVolume: totalGrossPaise / 100,
        totalCommissionEarned: totalCommissionPaise / 100,
        totalGaragePayouts: totalGarageNetPaise / 100,
        transactionCount: docs.length,
      },
      commissions,
    };
  }

  async function exportAdminReport(userId, { reportType = 'TRANSACTIONS', format = 'csv', period = '30_DAYS', dateFrom, dateTo } = {}) {
    const { from, to } = parseDateRange(period, dateFrom, dateTo);
    const docs = await repos.earnings.listCreatedInRange({ createdAt: { $gte: from, $lte: to } });

    const sanitizedData = docs.map((d) => ({
      Invoice_Number: d.invoiceNumber || '—',
      Payment_ID: d.paymentId || '—',
      Garage_Name: d.garageName || 'Authorized Service Center',
      Vehicle_Number: d.vehicleNumber || '—',
      Service_Type: d.serviceType || '—',
      Gross_Amount_INR: d.grossAmount || 0,
      Commission_Rate_Percent: d.commissionSnapshot?.rate || d.commissionRate || 5,
      Platform_Commission_INR: d.platformCommission || 0,
      Garage_Net_Earnings_INR: d.garageNetAmount || 0,
      Refund_Deduction_INR: d.refundAmount || 0,
      Net_After_Refund_INR: d.netAfterRefund !== undefined ? d.netAfterRefund : d.garageNetAmount,
      Settlement_Status: d.status || 'AVAILABLE',
      Transaction_Date: d.createdAt ? new Date(d.createdAt).toISOString() : '—',
    }));

    return generateReportExport({
      actorId: userId,
      actorRole: 'ADMIN',
      reportType: String(reportType).toUpperCase(),
      format,
      data: sanitizedData,
      filters: { period, dateFrom, dateTo },
    });
  }

  return {
    getGarageFinancialSummary,
    getGarageTransactionsReport,
    getGarageStatement,
    getAdminPlatformFinancialSummary,
    exportGarageReport,
    listAdminTransactions,
    getAdminCommissions,
    exportAdminReport,
  };
}

module.exports = { createReportsRouteService };
