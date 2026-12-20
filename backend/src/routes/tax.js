const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { requirePermission, PERMISSIONS } = require('../middleware/permissionMiddleware');
const { createRepositories } = require('../repositories');
const { createTaxReportService } = require('../services/taxReportService');

const getService = () => createTaxReportService({ repos: createRepositories() });

const garageTaxRouter = express.Router();

garageTaxRouter.get('/summary', requireAuth, requireRole('GARAGE'), async (req, res) => {
  const { period = '30_DAYS', dateFrom, dateTo } = req.query;
  try {
    const summary = await getService().getSummary({ garageId: req.user.id, period, dateFrom, dateTo });
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error loading garage tax summary:', err);
    return res.status(500).json({ success: false, message: 'Failed to load tax summary' });
  }
});

garageTaxRouter.get('/transactions', requireAuth, requireRole('GARAGE'), async (req, res) => {
  try {
    const result = await getService().listTransactions({ ...(req.query || {}), garageId: req.user.id });
    return res.status(200).json({ success: true, ...result });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load tax transactions' });
  }
});

garageTaxRouter.get('/export', requireAuth, requireRole('GARAGE'), async (req, res) => {
  try {
    const result = await getService().exportTransactions({
      ...(req.query || {}),
      actorId: req.user.id,
      actorRole: 'GARAGE',
      reportType: 'TAX_TRANSACTIONS',
      garageId: req.user.id,
    });
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return res.send(result.data);
  } catch {
    return res.status(500).json({ success: false, message: 'Tax export failed' });
  }
});

const adminTaxRouter = express.Router();

adminTaxRouter.get('/summary', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  const { period = '30_DAYS', dateFrom, dateTo } = req.query;
  try {
    const summary = await getService().getSummary({ garageId: null, period, dateFrom, dateTo });
    return res.status(200).json({ success: true, summary });
  } catch (err) {
    console.error('Error loading admin tax summary:', err);
    return res.status(500).json({ success: false, message: 'Failed to load tax summary' });
  }
});

adminTaxRouter.get('/transactions', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const result = await getService().listTransactions(req.query || {});
    return res.status(200).json({ success: true, ...result });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load admin tax transactions' });
  }
});

adminTaxRouter.get('/export', requireAuth, requirePermission(PERMISSIONS.FINANCIAL_REPORT_READ), async (req, res) => {
  try {
    const result = await getService().exportTransactions({
      ...(req.query || {}),
      actorId: req.user.id,
      actorRole: 'ADMIN',
      reportType: 'PLATFORM_TAX_REPORT',
      includeGarageId: true,
    });
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return res.send(result.data);
  } catch {
    return res.status(500).json({ success: false, message: 'Platform tax export failed' });
  }
});

adminTaxRouter.post('/configurations', requireAuth, requirePermission(PERMISSIONS.COMMISSION_MANAGE), async (req, res) => {
  const { taxType, rate, stateCode, serviceCategory, effectiveFrom, effectiveTo, active } = req.body || {};
  try {
    const result = await getService().saveConfiguration({ taxType, rate, stateCode, serviceCategory, effectiveFrom, effectiveTo, active });
    return res.status(200).json({ success: true, message: 'Tax configuration saved', result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = { garageTaxRouter, adminTaxRouter };
