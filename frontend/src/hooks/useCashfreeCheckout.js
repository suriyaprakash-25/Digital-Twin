import { useCallback, useState } from 'react';
import { BETA_CONFIG, BETA_MESSAGES } from '../config/features';

export const CHECKOUT_STATUS = Object.freeze({
  IDLE: 'idle',
  LOADING_SDK: 'loading_sdk',
  CREATING_ORDER: 'creating_order',
  AWAITING_PAYMENT: 'awaiting_payment',
  VERIFYING: 'verifying',
  SUCCESS: 'success',
  PENDING: 'pending',
  CANCELLED: 'cancelled',
  FAILED: 'failed',
  DISABLED_IN_BETA: 'disabled_in_beta',
});

/**
 * Payment gateway checkout is disabled during DrivePortz Free Beta.
 * Preserves hook contract for legacy callers while preventing any SDK load or API order creation.
 */
export function useCashfreeCheckout() {
  const [state, setState] = useState({ status: CHECKOUT_STATUS.IDLE, error: null, activeId: null });

  const startCheckout = useCallback(async ({ id, serviceId } = {}) => {
    const itemId = id || serviceId || null;
    if (!BETA_CONFIG.onlinePaymentsEnabled) {
      setState({
        status: CHECKOUT_STATUS.DISABLED_IN_BETA,
        activeId: itemId,
        error: BETA_MESSAGES.invoiceNotice,
      });
      return {
        status: CHECKOUT_STATUS.DISABLED_IN_BETA,
        error: BETA_MESSAGES.invoiceNotice,
      };
    }
    return { status: CHECKOUT_STATUS.FAILED, error: BETA_MESSAGES.invoiceNotice };
  }, []);

  const reset = useCallback(() => setState({ status: CHECKOUT_STATUS.IDLE, activeId: null, error: null }), []);

  return {
    ...state,
    isBusy: false,
    isBusyFor: () => false,
    startCheckout,
    reset,
  };
}

export default useCashfreeCheckout;
