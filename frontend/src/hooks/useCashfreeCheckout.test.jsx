import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCashfreeCheckout, CHECKOUT_STATUS } from './useCashfreeCheckout';
import { resolveCashfreeMode } from '../services/cashfreeCheckout';
import { loadCashfreeScript } from '../utils/loadCashfree';
import { BETA_MESSAGES } from '../config/features';

describe('Free Beta payment checkout guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blocks checkout without loading gateway SDK or calling payment APIs', async () => {
    const loadSdk = vi.fn();
    const { result } = renderHook(() => useCashfreeCheckout({ loadSdk }));

    let outcome;
    await act(async () => {
      outcome = await result.current.startCheckout({ id: 'svc-1', serviceId: 'svc-1' });
    });

    expect(outcome.status).toBe(CHECKOUT_STATUS.DISABLED_IN_BETA);
    expect(outcome.error).toBe(BETA_MESSAGES.invoiceNotice);
    expect(loadSdk).not.toHaveBeenCalled();
    expect(result.current.isBusy).toBe(false);
  });

  it('loadCashfreeScript resolves false during Free Beta without injecting external scripts', async () => {
    await expect(loadCashfreeScript()).resolves.toBe(false);
    expect(document.getElementById('cashfree-checkout-script')).toBeNull();
  });
});

describe('resolveCashfreeMode', () => {
  it('defaults to sandbox and recognizes production', () => {
    expect(resolveCashfreeMode({ cashfreeMode: 'production' })).toBe('production');
    expect(resolveCashfreeMode({}, { PROD: true })).toBe('production');
    expect(resolveCashfreeMode({ cashfreeMode: 'sandbox' })).toBe('sandbox');
    expect(resolveCashfreeMode({}, { PROD: false })).toBe('sandbox');
  });
});
