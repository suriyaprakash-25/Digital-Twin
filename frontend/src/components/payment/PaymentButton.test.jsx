import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import PaymentButton from './PaymentButton';
import BetaBanner, { BetaFooterNote } from '../common/BetaBanner';
import { BETA_MESSAGES } from '../../config/features';

afterEach(() => {
  vi.useRealTimers();
});

describe('Free Beta UI & PaymentButton restrictions', () => {
  it('never renders a Pay Now button during Free Beta for non-paid services', () => {
    render(<PaymentButton service={{ id: 's1', totalCost: 1180, paymentStatus: 'DIRECT_AT_GARAGE' }} />);
    expect(screen.queryByRole('button', { name: /Pay/i })).toBeNull();
    expect(screen.getByText(BETA_MESSAGES.invoiceNotice)).toBeTruthy();
  });

  it('preserves read-only Paid badge for historical PAID records', () => {
    render(<PaymentButton service={{ id: 's2', totalCost: 500, paymentStatus: 'PAID' }} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Paid')).toBeTruthy();
  });

  it('renders global Free Beta banner and footer copy', () => {
    render(
      <>
        <BetaBanner />
        <BetaFooterNote />
      </>
    );
    expect(screen.getByText(BETA_MESSAGES.banner)).toBeTruthy();
    expect(screen.getByText(BETA_MESSAGES.footer)).toBeTruthy();
    expect(screen.getByText(BETA_MESSAGES.tagline)).toBeTruthy();
  });

  it('smoothly fades out BetaBanner after 5 seconds and unmounts after animation', () => {
    vi.useFakeTimers();
    render(<BetaBanner />);
    const banner = screen.getByRole('status', { name: /Free Beta announcement/i });
    expect(banner.className).toContain('opacity-100');

    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByRole('status', { name: /Free Beta announcement/i }).className).toContain('opacity-100');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    const closingBanner = screen.getByRole('status', { hidden: true });
    expect(closingBanner.className).toContain('opacity-0');
    expect(closingBanner.className).toContain('max-h-0');

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.queryByText(BETA_MESSAGES.banner)).toBeNull();
  });
});
