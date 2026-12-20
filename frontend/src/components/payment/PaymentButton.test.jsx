import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PaymentButton from './PaymentButton';
import BetaBanner, { BetaFooterNote } from '../common/BetaBanner';
import { BETA_MESSAGES } from '../../config/features';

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
});
