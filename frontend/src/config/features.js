export const FEATURES = {
  AI_DOCTOR: false,
  FEEDBACK: true,
  BETA_MODE: true,
  PAYMENTS_ENABLED: false,
};

export const BETA_CONFIG = Object.freeze({
  betaMode: true,
  paymentsEnabled: false,
  onlinePaymentsEnabled: false,
  qrPaymentsEnabled: false,
  subscriptionsEnabled: false,
  settlementsEnabled: false,
  commissionsEnabled: false,
  garageBookingsEnabled: true,
  resaleWaitlistEnabled: true,
});

export const BETA_MESSAGES = Object.freeze({
  banner: '',
  footer: '',
  tagline: '',
  bookingCustomer:
    'Booking is completely free. Pay the garage directly for services at the garage.',
  bookingGarage:
    'No platform commission or online payment collection. Customers pay you directly at your garage.',
  invoiceNotice:
    'Online payments are unavailable. Please pay the garage directly.',
  plansComingSoonTitle: 'Garage and Fleet Plans – Coming Soon',
  plansComingSoonBody:
    'All current DrivePortz features are available at no cost. Future plans and features will be announced later.',
});
