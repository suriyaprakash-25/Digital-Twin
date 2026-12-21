import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PaymentButton from './PaymentButton';
import BetaBanner, { BetaFooterNote } from '../common/BetaBanner';
import { BETA_MESSAGES } from '../../config/features';

describe('PaymentButton restrictions & hidden Beta badges', () => {
  it('never renders a Pay Now button when online payments are disabled', () => {
    render(<PaymentButton service={{ id: 's1', totalCost: 1180, paymentStatus: 'DIRECT_AT_GARAGE' }} />);
    expect(screen.queryByRole('button', { name: /Pay/i })).toBeNull();
    expect(screen.getByText(BETA_MESSAGES.invoiceNotice)).toBeTruthy();
  });

  it('preserves read-only Paid badge for historical PAID records', () => {
    render(<PaymentButton service={{ id: 's2', totalCost: 500, paymentStatus: 'PAID' }} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Paid')).toBeTruthy();
  });

  it('renders no Beta banner or Beta footer badge text', () => {
    const { container } = render(
      <>
        <BetaBanner />
        <BetaFooterNote />
      </>
    );
    expect(container.textContent).toBe('');
  });
});
