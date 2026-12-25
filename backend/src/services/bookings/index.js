/**
 * Composition root for the booking module (routes/bookings.js). Wires repositories, the capacity
 * guard and the notification channels into the booking service. Tests pass fakes instead.
 */
const { notifyUser: defaultNotifyUser, recordEmailDelivery: defaultRecordEmailDelivery } = require('../notifications');
const defaultAvailability = require('../availabilityService');
const { createBookingService } = require('./bookingService');
const { createBookingNotifier } = require('./bookingNotifications');
const { createCapacityGuard } = require('./capacityGuard');

// Lazy: the email/SMS modules read provider config on load.
const defaultSendEmail = (...args) => require('../emailService').sendEmail(...args);
const defaultSendSms = (...args) => require('../smsService').sendSms(...args);

/**
 * @param {{ repos: ReturnType<import('../../repositories').createRepositories>, notifyUser?: Function,
 *           sendEmail?: Function, sendSms?: Function, now?: () => Date, capacity?: object, notifier?: object, availability?: object }} deps
 */
function createBookingServices({ repos, notifyUser = defaultNotifyUser, recordEmailDelivery = defaultRecordEmailDelivery, sendEmail = defaultSendEmail, sendSms = defaultSendSms, now, capacity, notifier, availability = defaultAvailability }) {
  return {
    bookings: createBookingService({
      repos,
      now,
      availability,
      capacity: capacity || createCapacityGuard({ repos, now }),
      notifier: notifier || createBookingNotifier({ repos, notifyUser, recordEmailDelivery, sendEmail, sendSms }),
    }),
  };
}

module.exports = { createBookingServices };
