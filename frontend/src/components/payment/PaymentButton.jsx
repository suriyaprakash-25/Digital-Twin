import { CheckCircle } from 'lucide-react';
import { BETA_CONFIG, BETA_MESSAGES } from '../../config/features';

/**
 * Payment collection is disabled during DrivePortz Free Beta.
 * Historical PAID records retain their read-only Paid badge; unpaid/beta records show
 * a direct-at-garage payment note without any online checkout button.
 */
const PaymentButton = ({ service, className = '' }) => {
  const isPaid = service?.paymentStatus === 'PAID';

  if (isPaid) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 shadow-2xs ${className}`}
      >
        <CheckCircle className="h-4 w-4 text-emerald-600" aria-hidden="true" />
        Paid
      </span>
    );
  }

  if (!BETA_CONFIG.onlinePaymentsEnabled) {
    return (
      <span
        className={`inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 ${className}`}
      >
        {BETA_MESSAGES.invoiceNotice}
      </span>
    );
  }

  return null;
};

export default PaymentButton;
