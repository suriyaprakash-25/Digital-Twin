/**
 * Tax compliance and GST transaction report service.
 */
const { getTaxReportSummary } = require('./creditNoteService');
const { setTaxConfiguration } = require('./taxService');
const { generateReportExport } = require('./reportExportService');
const { parseDateRange } = require('./financialReportService');

function buildInvoiceExportRows(invoiceDocs, { includeGarageId = false } = {}) {
  return invoiceDocs.map((inv) => {
    const row = {
      InvoiceNumber: inv.invoiceNumber || '—',
      ...(includeGarageId ? { GarageId: inv.garageId || '—' } : {}),
      Date: inv.createdAt ? new Date(inv.createdAt).toISOString().split('T')[0] : '—',
      TaxableValue: inv.taxSnapshot ? inv.taxSnapshot.taxableAmount : (parseFloat(inv.grandTotal || inv.amount || 0) / 1.18).toFixed(2),
      CGST: inv.taxSnapshot ? inv.taxSnapshot.cgstAmount : '—',
      SGST: inv.taxSnapshot ? inv.taxSnapshot.sgstAmount : '—',
      IGST: inv.taxSnapshot ? inv.taxSnapshot.igstAmount : '—',
      TotalTax: inv.taxSnapshot ? inv.taxSnapshot.totalTaxAmount : '—',
      GrandTotal: inv.grandTotal || inv.amount || 0,
      Status: inv.status,
    };
    return row;
  });
}

function createTaxReportService({ repos }) {
  function getSummary({ garageId = null, period = '30_DAYS', dateFrom, dateTo } = {}) {
    return getTaxReportSummary({
      garageId,
      period,
      dateFrom,
      dateTo,
      dbInstance: repos.invoices.db,
    });
  }

  async function listTransactions({ garageId = null, period = '30_DAYS', dateFrom, dateTo, page = 1, limit = 20 } = {}) {
    const { from, to } = parseDateRange(period, dateFrom, dateTo);
    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
    const skip = (pageNum - 1) * limitNum;

    const query = {
      status: { $in: ['PAID', 'FINALIZED', 'COMPLETED'] },
      createdAt: { $gte: from, $lte: to },
    };
    if (garageId) query.garageId = String(garageId);

    const { items, total } = await repos.invoices.listTaxTransactionsPage(query, { skip, limit: limitNum });
    return {
      transactions: items,
      totalCount: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    };
  }

  async function exportTransactions({ actorId, actorRole, reportType, garageId = null, includeGarageId = false, period = '30_DAYS', dateFrom, dateTo, format = 'csv' } = {}) {
    const { from, to } = parseDateRange(period, dateFrom, dateTo);
    const query = {
      status: { $in: ['PAID', 'FINALIZED', 'COMPLETED'] },
      createdAt: { $gte: from, $lte: to },
    };
    if (garageId) query.garageId = String(garageId);

    const invoiceDocs = await repos.invoices.listTaxTransactionsForExport(query);
    return generateReportExport({
      actorId: String(actorId),
      actorRole,
      reportType,
      format,
      data: buildInvoiceExportRows(invoiceDocs, { includeGarageId }),
      dbInstance: repos.invoices.db,
    });
  }

  function saveConfiguration(input) {
    return setTaxConfiguration({ ...input, dbInstance: repos.invoices.db });
  }

  return { getSummary, listTransactions, exportTransactions, saveConfiguration };
}

module.exports = { createTaxReportService };
