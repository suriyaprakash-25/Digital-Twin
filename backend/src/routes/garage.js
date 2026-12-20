const express = require('express');

const { requireAuth, requireRole } = require('../middleware/auth');
const { createUploader } = require('../utils/uploads');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createGarageServices } = require('../services/garages');

const router = express.Router();
const billUpload = createUploader(['application/pdf', 'image/png', 'image/jpeg'], 10 * 1024 * 1024);

const getVerificationService = () => createGarageServices({ repos: createRepositories() }).verification;

async function requireVerifiedGarageProfile(req, res, next) {
  try {
    req.garageProfile = await getVerificationService().findVerifiedGarageProfile(req.user.id);
    return next();
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Garage verification authorization failed:', err.message);
    return res.status(500).json({ msg: 'Unable to verify garage authorization' });
  }
}

router.post(
  '/verify/:service_id',
  requireAuth,
  requireRole('GARAGE'),
  requireVerifiedGarageProfile,
  billUpload.single('billFile'),
  async (req, res) => {
    try {
      const result = await getVerificationService().verifyServiceRecord({
        garageProfile: req.garageProfile,
        verifier: req.user,
        serviceId: req.params.service_id,
        body: req.body || {},
        file: req.file || null,
      });
      return res.status(200).json(result);
    } catch (err) {
      if (err instanceof AppError && err.expose) {
        return res.status(err.status).json({ msg: err.message, code: err.code });
      }
      return res.status(500).json({ msg: 'Error verifying service', error: String(err && err.message ? err.message : err) });
    }
  },
);

router.get(
  '/pending',
  requireAuth,
  requireRole('GARAGE'),
  requireVerifiedGarageProfile,
  async (req, res) => {
    try {
      const results = await getVerificationService().listPendingVerifications(req.garageProfile, req.user.id);
      return res.status(200).json(results);
    } catch (err) {
      return res.status(500).json({ msg: 'Error fetching pending verifications', error: String(err && err.message ? err.message : err) });
    }
  },
);

module.exports = router;
