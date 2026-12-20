const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminMiddleware');
const { createRepositories } = require('../repositories');
const { createReportsRouteService } = require('../services/reportsRouteService');

const getService = () => createReportsRouteService({ repos: createRepositories() });

const garageReportsRouter = express.Router();

garageReportsRouter.get('/summary', requireAuth, requireRole('GARAGE'), async (req, res) => {
  const { period = '30_DAYS', dateFrom, dateTo } = req.query;
  try {
    const summary = await getService().getGarageFinancialSummary(req.user.id, { period, dateFrom, dateTo });
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error loading garage report summary:', err);
    return res.status(500).json({ success: false, message: 'Error loading financial summary' });
  }
});

garageReportsRouter.get('/transactions', requireAuth, requireRole('GARAGE'), async (req, res) => {
  const { page = 1, limit = 20, search = '', dateFrom, dateTo, period = 'ALL' } = req.query;
  try {
    const report = await getService().getGarageTransactionsReport(req.user.id, { page, limit, search, dateFrom, dateTo, period });
    return res.status(200).json({ success: true, ...report });
  } catch {
    return res.status(500).json({ success: false, message: 'Error loading transactions report' });
  }
});

garageReportsRouter.get('/statement', requireAuth, requireRole('GARAGE'), async (req, res) => {
  const { period = '30_DAYS', dateFrom, dateTo } = req.query;
  try {
    const statement = await getService().getGarageStatement(req.user.id, { period, dateFrom, dateTo });
    return res.status(200).json({ success: true, statement });
  } catch {
    return res.status(500).json({ success: false, message: 'Error generating earnings statement' });
  }
});

garageReportsRouter.get('/export', requireAuth, requireRole('GARAGE'), async (req, res) => {
  try {
    const result = await getService().exportGarageReport(req.user.id, req.query || {});
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return res.send(result.content);
  } catch (err) {
    console.error('Error exporting garage report:', err);
    return res.status(500).json({ success: false, message: 'Error exporting report' });
  }
});

const adminReportsRouter = express.Router();

adminReportsRouter.get('/summary', requireAdmin, async (req, res) => {
  const { period = '30_DAYS', dateFrom, dateTo } = req.query;
  try {
    const summary = await getService().getAdminPlatformFinancialSummary({ period, dateFrom, dateTo });
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error loading admin platform financial summary:', err);
    return res.status(500).json({ success: false, message: 'Error loading financial summary' });
  }
});

adminReportsRouter.get('/transactions', requireAdmin, async (req, res) => {
  try {
    const result = await getService().listAdminTransactions(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch {
    return res.status(500).json({ success: false, message: 'Error loading admin transactions' });
  }
});

adminReportsRouter.get('/commissions', requireAdmin, async (req, res) => {
  try {
    const result = await getService().getAdminCommissions(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch {
    return res.status(500).json({ success: false, message: 'Error loading commission report' });
  }
});

adminReportsRouter.get('/export', requireAdmin, async (req, res) => {
  try {
    const result = await getService().exportAdminReport(req.user.id, req.query || {});
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return res.send(result.content);
  } catch (err) {
    console.error('Error exporting admin report:', err);
    return res.status(500).json({ success: false, message: 'Error exporting platform report' });
  }
});

module.exports = { garageReportsRouter, adminReportsRouter };
