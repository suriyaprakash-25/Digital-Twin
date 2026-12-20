/**
 * Garage availability management and public availability lookup service.
 */
const { ValidationError, NotFoundError } = require('../../core/errors');

function createGarageAvailabilityService({ repos, availability, now = () => new Date() }) {
  async function updateAvailability(ownerUserId, { availabilityMode, manualStatus, businessHours } = {}) {
    const update = { statusUpdatedAt: now() };
    if (availabilityMode) update.availabilityMode = availabilityMode;
    if (manualStatus) update.manualStatus = manualStatus;
    if (businessHours) update.businessHours = businessHours;

    const result = await repos.garages.updateAvailabilityByOwner(ownerUserId, update);
    const updatedGarage = result && result.value ? result.value : result;
    if (!updatedGarage || !updatedGarage._id) {
      throw new NotFoundError('Garage profile not found. Please create one first.');
    }

    return {
      msg: 'Availability updated successfully',
      availabilityMode: updatedGarage.availabilityMode,
      manualStatus: updatedGarage.manualStatus,
      currentStatus: availability.calculateCurrentStatus(updatedGarage),
      currentTime: availability.getCurrentTimeString(),
      businessHours: updatedGarage.businessHours,
      statusUpdatedAt: updatedGarage.statusUpdatedAt,
    };
  }

  async function getAvailability(garageId) {
    const garage = await repos.garages.findByIdAny(garageId);
    if (!garage) {
      // Preserve error behaviour when malformed ID was passed
      if (!repos.garages.toObjectId(garageId)) {
        throw new ValidationError('Invalid garage ID');
      }
      throw new NotFoundError('Garage not found');
    }

    return {
      availabilityMode: garage.availabilityMode || 'AUTO',
      manualStatus: garage.manualStatus || 'CLOSED',
      currentStatus: availability.calculateCurrentStatus(garage),
      currentTime: availability.getCurrentTimeString(),
      businessHours: garage.businessHours || null,
      statusUpdatedAt: garage.statusUpdatedAt || null,
    };
  }

  return { updateAvailability, getAvailability };
}

module.exports = { createGarageAvailabilityService };
