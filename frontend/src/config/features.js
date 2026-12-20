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
  banner: 'DrivePortz is now in Free Beta! Explore all features at no cost.',
  footer: 'Beta: All features free.',
  tagline: 'DrivePortz Beta – All Features Free. No Online Payments.',
  bookingCustomer:
    'Booking is completely free during DrivePortz Beta. Pay the garage directly for services at the garage.',
  bookingGarage:
    'DrivePortz Beta: No platform commission or online payment collection. Customers pay you directly at your garage.',
  invoiceNotice:
    'Online payments are unavailable during the free beta. Please pay the garage directly.',
  plansComingSoonTitle: 'Garage and Fleet Plans – Coming Soon',
  plansComingSoonBody:
    'We are currently offering DrivePortz free during beta. Future plans and features will be announced after the beta programme.',
});
