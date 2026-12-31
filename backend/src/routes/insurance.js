const express = require('express');

const { requireAuth } = require('../middleware/auth');
const { createUploader } = require('../utils/uploads');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const persistentFileStorage = require('../services/persistentFileStorage');
const { createInsuranceService } = require('../services/insuranceService');

const router = express.Router();
const insuranceUpload = createUploader(['application/pdf'], 10 * 1024 * 1024);
const getService = () => createInsuranceService({
  getRepos: () => createRepositories(),
  storage: persistentFileStorage,
});

router.post('/add', requireAuth, insuranceUpload.single('document'), async (req, res) => {
  try {
    const result = await getService().addPolicy(req.user.id, req.body || {}, req.file || null);
    return res.status(201).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Error logging insurance:', err);
    return res.status(500).json({ msg: 'Server error logging insurance' });
  }
});

router.get('/policy/:policyId/document/access', requireAuth, async (req, res) => {
  try {
    const access = await getService().getPolicyDocumentAccessUrl(req.user.id, req.params.policyId);
    return res.status(200).json(access);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Error generating insurance document link:', err);
    return res.status(500).json({ msg: 'Server error accessing document' });
  }
});

router.delete('/policy/:policyId/document', requireAuth, async (req, res) => {
  try {
    const result = await getService().deletePolicyDocument(req.user.id, req.params.policyId);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Error deleting insurance document:', err);
    return res.status(500).json({ msg: 'Server error deleting document' });
  }
});

router.get('/:vehicleId', requireAuth, async (req, res) => {
  try {
    const policies = await getService().listPolicies(req.user.id, req.params.vehicleId);
    return res.status(200).json(policies);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Error fetching insurance policies:', err);
    return res.status(500).json({ msg: 'Server error fetching policies' });
  }
});

module.exports = router;
