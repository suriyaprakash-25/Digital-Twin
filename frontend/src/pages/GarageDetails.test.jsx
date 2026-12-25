import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import GarageDetails from './GarageDetails';

const apiGetMock = vi.fn();

vi.mock('../utils/api', () => ({
  apiGet: (...args) => apiGetMock(...args),
  getErrorMessage: (err, fallback) => err?.message || fallback,
}));

vi.mock('../context/authContextCore', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 'u1', role: 'USER' } }),
}));

describe('GarageDetails closed garage booking prevention', () => {
  beforeEach(() => {
    apiGetMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('disables all service and custom issue requests when garage currentStatus is CLOSED', async () => {
    apiGetMock.mockImplementation((url) => {
      if (url === '/garages/details/g1') {
        return Promise.resolve({
          id: 'g1',
          name: 'Car24x',
          currentStatus: 'CLOSED',
          address: 'Ukkadam',
          city: 'Coimbatore',
          services: [
            { id: 's1', title: 'Car Oil Service', price: 2000, durationMins: 60, category: 'Maintenance' },
          ],
          businessHours: {},
        });
      }
      if (url === '/garages/g1/reviews') {
        return Promise.resolve({ reviews: [], ratingDistribution: {}, averageRating: 4.8, totalReviews: 0, userCanReview: false, completedBookings: [] });
      }
      if (url === '/vehicles/myvehicles') {
        return Promise.resolve([{ id: 'v1', vehicleNumber: 'TN35AD3313', brand: 'Suzuki', model: 'Vitara' }]);
      }
      return Promise.resolve([]);
    });

    render(
      <MemoryRouter initialEntries={['/garages/g1']}>
        <Routes>
          <Route path="/garages/:garageId" element={<GarageDetails />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Car Oil Service')).toBeTruthy();
    });

    expect(screen.getByText(/currently closed\. New service bookings/i)).toBeTruthy();

    const closedButtons = screen.getAllByRole('button', { name: /Garage Closed/i });
    expect(closedButtons.length).toBe(2);
    closedButtons.forEach((btn) => {
      expect(btn.disabled).toBe(true);
      fireEvent.click(btn);
    });

    const serviceClosedButton = screen.getByRole('button', { name: 'Closed' });
    expect(serviceClosedButton.disabled).toBe(true);
    fireEvent.click(serviceClosedButton);

    expect(screen.queryByText(/Request Service: Car Oil Service/i)).toBeNull();
    expect(screen.queryByLabelText(/What problem are you experiencing/i)).toBeNull();
  });
});
