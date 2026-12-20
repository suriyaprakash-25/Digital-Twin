const express = require('express');

const { requireAuth } = require('../middleware/auth');
const { upload } = require('../utils/uploads');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const persistentFileStorage = require('../services/persistentFileStorage');
const { createMediaService } = require('../services/mediaService');

const router = express.Router();
const getService = () => createMediaService({
  getRepos: () => createRepositories(),
  storage: persistentFileStorage,
});

router.post('/upload', requireAuth, (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ msg: err.message || 'File upload failed' });
    }
    return next();
  });
}, async (req, res) => {
  try {
    const result = await getService().uploadMedia(req.user, req.body || {}, req.file || null);
    return res.status(201).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Upload Error:', err.message);
    return res.status(500).json({ msg: 'Server error during upload' });
  }
});

router.get('/:entityType/:entityId', requireAuth, async (req, res) => {
  try {
    const media = await getService().listForEntity(req.user, req.params.entityType, req.params.entityId);
    return res.status(200).json(media);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Fetch Media Error:', err.message);
    return res.status(500).json({ msg: 'Server error while fetching media' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const result = await getService().deleteMedia(req.user, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    console.error('Delete Media Error:', err.message);
    return res.status(500).json({ msg: 'Server error while deleting media' });
  }
});

module.exports = router;
