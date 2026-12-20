const express = require('express');

const { requireAuth, requireRole } = require('../middleware/auth');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const { createGarageServices } = require('../services/garages');

const router = express.Router();
const getService = () => createGarageServices({ repos: createRepositories() }).availability;

router.patch('/', requireAuth, requireRole('GARAGE'), async (req, res) => {
  try {
    const result = await getService().updateAvailability(req.user.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error updating availability', error: String(err && err.message ? err.message : err) });
  }
});

router.get('/:garageId', async (req, res) => {
  try {
    const result = await getService().getAvailability(req.params.garageId);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error fetching availability', error: String(err && err.message ? err.message : err) });
  }
});

module.exports = router;
