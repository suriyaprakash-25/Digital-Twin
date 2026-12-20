/**
 * Public garage marketplace directory and detail service.
 */
const { ObjectId } = require('mongodb');
const { CACHE } = require('../core/constants');
const { parsePagination } = require('../core/pagination');
const { NotFoundError, ValidationError } = require('../core/errors');
const { CACHE_KEYS } = require('../infrastructure/cache/cache');

const MARKETPLACE_DEFAULT_LIMIT = 100;

function createMarketplaceService({ repos, cache, availability }) {
  async function loadListingSnapshot(page) {
    const key = `${CACHE_KEYS.GARAGE_LIST}${page.page}:${page.limit}`;
    return cache.wrap(key, CACHE.GARAGE_LIST_TTL_MS, async () => {
      const { items: garageDocs, total } = await repos.garages.findActiveMarketplacePage(page);
      const services = await repos.garageServices.listActiveForGarageIds(garageDocs.map((g) => g._id));
      return {
        garageDocs: garageDocs.map((g) => ({ ...g, _id: String(g._id) })),
        services: services.map((s) => ({ ...s, _id: String(s._id), garageId: String(s.garageId) })),
        total,
      };
    });
  }

  async function listGarages(query = {}) {
    const page = parsePagination(query, { defaultLimit: MARKETPLACE_DEFAULT_LIMIT });
    const { garageDocs: cachedGarages, services, total } = await loadListingSnapshot(page);
    const garageDocs = cachedGarages.map((g) => ({ ...g, _id: new ObjectId(g._id) }));
    const activeCountsMap = await repos.bookings.countActiveByGarageIds(garageDocs.map((g) => g._id));

    const servicesByGarage = new Map();
    for (const s of services) {
      const key = String(s.garageId);
      if (!servicesByGarage.has(key)) servicesByGarage.set(key, []);
      servicesByGarage.get(key).push({
        id: String(s._id),
        title: s.title,
        description: s.description,
        price: s.price,
        durationMins: s.durationMins,
        isActive: Boolean(s.isActive !== false),
      });
    }

    const payload = garageDocs.map((g) => ({
      id: String(g._id),
      name: g.name,
      phone: g.phone,
      address: g.address,
      city: g.city,
      description: g.description,
      ownerUserId: g.ownerUserId,
      isActive: Boolean(g.isActive !== false),
      verified: g.verified === true,
      photoUrl: g.photoUrl || null,
      galleryPhotos: Array.isArray(g.galleryPhotos) ? g.galleryPhotos : [],
      createdAt: g.createdAt,
      garageLocation: g.garageLocation || null,
      services: servicesByGarage.get(String(g._id)) || [],
      availabilityMode: g.availabilityMode || 'AUTO',
      manualStatus: g.manualStatus || 'CLOSED',
      currentStatus: availability.calculateCurrentStatus(g),
      businessHours: g.businessHours || null,
      maxCapacity: g.maxCapacity !== undefined ? g.maxCapacity : 20,
      activeBookingsCount: activeCountsMap.get(String(g._id)) || 0,
    }));

    return { payload, pagination: { total, page: page.page, limit: page.limit } };
  }

  async function getGarageDetails(garageId) {
    const objectId = repos.garages.toObjectId(garageId);
    if (!objectId) throw new ValidationError('Invalid garage ID');

    const garage = await repos.garages.findByObjectId(objectId, { activeOnly: true });
    if (!garage) throw new NotFoundError('Garage not found');

    const [services, activeBookingsCount] = await Promise.all([
      repos.garageServices.listActiveForGarageIds([garage._id]),
      repos.bookings.countActiveForGarage(garage._id),
    ]);

    return {
      id: String(garage._id),
      name: garage.name,
      phone: garage.phone,
      address: garage.address,
      city: garage.city,
      description: garage.description,
      services: services.map((s) => ({
        id: String(s._id),
        title: s.title,
        description: s.description,
        price: s.price,
        durationMins: s.durationMins,
      })),
      availabilityMode: garage.availabilityMode || 'AUTO',
      manualStatus: garage.manualStatus || 'CLOSED',
      currentStatus: availability.calculateCurrentStatus(garage),
      businessHours: garage.businessHours || null,
      maxCapacity: garage.maxCapacity !== undefined ? garage.maxCapacity : 20,
      activeBookingsCount,
    };
  }

  return { listGarages, getGarageDetails };
}

module.exports = { createMarketplaceService };
