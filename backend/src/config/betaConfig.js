const { AppError } = require('../core/errors');

const isTrue = (value) => String(value || '').trim().toLowerCase() === 'true';
const isFalse = (value) => String(value || '').trim().toLowerCase() === 'false';

const DEFAULT_DISABLED_PAYMENT_MESSAGE =
  'Online payments are unavailable during the free beta. Please pay the garage directly.';

const BETA_MESSAGES = Object.freeze({
  banner: 'DrivePortz is now in Free Beta! Explore all features at no cost.',
  footer: 'Beta: All features free.',
  tagline: 'DrivePortz Beta – All Features Free. No Online Payments.',
  bookingCustomer: 'Booking is completely free during DrivePortz Beta. Pay the garage directly for services at the garage.',
  bookingGarage: 'DrivePortz Beta: No platform commission or online payment collection. Customers pay you directly at your garage.',
  invoiceNotice: DEFAULT_DISABLED_PAYMENT_MESSAGE,
});

/**
 * Central Free Beta configuration.
 * During Free Beta (default), all online payment collection, gateway checkouts,
 * QR payments, platform commissions, subscriptions, and online settlements remain
 * disabled on the backend regardless of gateway credentials in env.
 */
function getBetaConfig(env = process.env) {
  const betaMode = !isFalse(env.BETA_MODE);
  const paymentsEnabled = betaMode ? false : isTrue(env.PAYMENTS_ENABLED);

  return Object.freeze({
    betaMode,
    paymentsEnabled,
    onlinePaymentsEnabled: paymentsEnabled,
    qrPaymentsEnabled: false,
    subscriptionsEnabled: false,
    settlementsEnabled: paymentsEnabled,
    commissionsEnabled: paymentsEnabled,
    garageBookingsEnabled: true,
    resaleWaitlistEnabled: true,
    messages: BETA_MESSAGES,
  });
}

function publicBetaSnapshot(env = process.env) {
  const cfg = getBetaConfig(env);
  return {
    betaMode: cfg.betaMode,
    paymentsEnabled: cfg.paymentsEnabled,
    onlinePaymentsEnabled: cfg.onlinePaymentsEnabled,
    qrPaymentsEnabled: cfg.qrPaymentsEnabled,
    subscriptionsEnabled: cfg.subscriptionsEnabled,
    settlementsEnabled: cfg.settlementsEnabled,
    commissionsEnabled: cfg.commissionsEnabled,
    garageBookingsEnabled: cfg.garageBookingsEnabled,
    resaleWaitlistEnabled: cfg.resaleWaitlistEnabled,
    messages: cfg.messages,
  };
}

function assertPaymentsEnabled(message = DEFAULT_DISABLED_PAYMENT_MESSAGE, code = 'PAYMENTS_DISABLED_IN_BETA') {
  const cfg = getBetaConfig();
  if (!cfg.onlinePaymentsEnabled) {
    throw new AppError(message, { status: 403, code });
  }
}

function assertSettlementsEnabled(
  message = 'Online garage settlements and payout profiles are disabled during DrivePortz Free Beta.',
  code = 'SETTLEMENTS_DISABLED_IN_BETA'
) {
  const cfg = getBetaConfig();
  if (!cfg.settlementsEnabled) {
    throw new AppError(message, { status: 403, code });
  }
}

function requirePaymentsEnabled(message = DEFAULT_DISABLED_PAYMENT_MESSAGE, code = 'PAYMENTS_DISABLED_IN_BETA') {
  return (req, res, next) => {
    if (!getBetaConfig().onlinePaymentsEnabled) {
      return res.status(403).json({
        success: false,
        code,
        msg: message,
        message,
        betaMode: true,
      });
    }
    return next();
  };
}

function requireSettlementsEnabled(
  message = 'Online garage settlements and payout profiles are disabled during DrivePortz Free Beta.',
  code = 'SETTLEMENTS_DISABLED_IN_BETA'
) {
  return (req, res, next) => {
    if (!getBetaConfig().settlementsEnabled) {
      return res.status(403).json({
        success: false,
        code,
        msg: message,
        message,
        betaMode: true,
      });
    }
    return next();
  };
}

module.exports = {
  BETA_MESSAGES,
  DEFAULT_DISABLED_PAYMENT_MESSAGE,
  getBetaConfig,
  publicBetaSnapshot,
  assertPaymentsEnabled,
  assertSettlementsEnabled,
  requirePaymentsEnabled,
  requireSettlementsEnabled,
};
