const express = require('express');

const { requireAuth } = require('../middleware/auth');
const { createUploader } = require('../utils/uploads');
const { setPaginationHeaders } = require('../core/pagination');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const persistentFileStorage = require('../services/persistentFileStorage');
const { createVehicleService } = require('../services/vehicleService');

const router = express.Router();
const documentUpload = createUploader([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
]).fields([{ name: 'rcBook', maxCount: 1 }, { name: 'insuranceDocument', maxCount: 1 }]);
const getService = () => createVehicleService({
  getRepos: () => createRepositories(),
  storage: persistentFileStorage,
});

router.post('/add', requireAuth, documentUpload, async (req, res) => {
  try {
    const result = await getService().addVehicle(req.user, req.body || {}, req.files || {});
    return res.status(201).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error adding vehicle', error: String(err && err.message ? err.message : err) });
  }
});

router.get('/myvehicles', requireAuth, async (req, res) => {
  try {
    const results = await getService().listMyVehicles(req.user.id);
    return res.status(200).json(results);
  } catch {
    return res.status(500).json({ msg: 'Error fetching vehicles' });
  }
});

router.get('/all', requireAuth, async (req, res) => {
  try {
    const { rows, pagination } = await getService().listAllOrGarageVehicles(req.user, req.query || {});
    if (pagination) setPaginationHeaders(res, pagination);
    return res.status(200).json(rows);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error listing vehicles' });
  }
});

router.get('/:vehicle_id', requireAuth, async (req, res) => {
  try {
    const view = await getService().getVehicleDetails(req.user, req.params.vehicle_id);
    return res.status(200).json(view);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error getting vehicle details' });
  }
});

router.put('/:vehicle_id', requireAuth, documentUpload, async (req, res) => {
  try {
    const result = await getService().updateVehicle(req.user, req.params.vehicle_id, req.body || {}, req.files || {});
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error updating vehicle', error: String(err && err.message ? err.message : err) });
  }
});

router.get('/:vehicle_id/documents/:docKind/access', requireAuth, async (req, res) => {
  try {
    const access = await getService().getVehicleDocumentAccessUrl(req.user, req.params.vehicle_id, req.params.docKind);
    return res.status(200).json(access);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error generating document access link' });
  }
});

router.delete('/:vehicle_id/documents/:docKind', requireAuth, async (req, res) => {
  try {
    const result = await getService().deleteVehicleDocument(req.user, req.params.vehicle_id, req.params.docKind);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error deleting vehicle document' });
  }
});

router.delete('/:vehicle_id', requireAuth, async (req, res) => {
  try {
    const result = await getService().archiveVehicle(req.user, req.params.vehicle_id);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error archiving vehicle', error: String(err && err.message ? err.message : err) });
  }
});

module.exports = router;
