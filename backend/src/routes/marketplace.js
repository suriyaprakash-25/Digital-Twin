const express = require('express');

const { getCache } = require('../infrastructure/cache/cache');
const { setPaginationHeaders } = require('../core/pagination');
const { AppError } = require('../core/errors');
const { createRepositories } = require('../repositories');
const availabilityService = require('../services/availabilityService');
const { createMarketplaceService } = require('../services/marketplaceService');

const router = express.Router();
const getService = () => createMarketplaceService({
  repos: createRepositories(),
  cache: getCache(),
  availability: availabilityService,
});

const PUBLIC_CACHE_HEADER = 'public, max-age=15, stale-while-revalidate=30';

router.get('/', async (req, res) => {
  try {
    const { payload, pagination } = await getService().listGarages(req.query || {});
    setPaginationHeaders(res, pagination);
    res.set('Cache-Control', PUBLIC_CACHE_HEADER);
    return res.status(200).json(payload);
  } catch (err) {
    return res.status(500).json({ msg: 'Error loading marketplace', error: String(err && err.message ? err.message : err) });
  }
});

router.get('/garages/:garageId', async (req, res) => {
  try {
    const result = await getService().getGarageDetails(req.params.garageId);
    res.set('Cache-Control', PUBLIC_CACHE_HEADER);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AppError && err.expose) {
      return res.status(err.status).json({ msg: err.message, code: err.code });
    }
    return res.status(500).json({ msg: 'Error loading garage', error: String(err && err.message ? err.message : err) });
  }
});

module.exports = router;
