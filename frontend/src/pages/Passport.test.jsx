import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Passport from './Passport';
import VehicleSelector from '../components/vehicle-doctor/VehicleSelector';

const apiGetMock = vi.fn();

vi.mock('../utils/api', () => ({
  API_ROOT_URL: 'http://localhost:5001/api',
  apiGet: (...args) => apiGetMock(...args),
}));

vi.mock('../components/MediaManager', () => ({
  default: () => <div data-testid="media-manager" />,
}));

describe('Newly registered vehicle IQ Score (90) UI rendering', () => {
  beforeEach(() => {
    apiGetMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('displays IQ score 90 and Excellent Condition on Passport page for a newly registered vehicle', async () => {
    apiGetMock.mockResolvedValue({
      vehicle: {
        id: 'veh-new-1',
        brand: 'Hyundai',
        model: 'Creta',
        vehicleNumber: 'TN37NEW9090',
        fuelType: 'Petrol',
        manufacturingYear: 2026,
      },
      owner: { name: 'Suriya' },
      healthScore: 90,
      vehicleIQ: {
        healthScore: 90,
        conditionLevel: 'Excellent',
        verifiedServiceCount: 0,
        totalServiceCount: 0,
        trustIndicators: ['New vehicle (within initial 3-month grace period)', 'No major accident/repair flags'],
        missingInfo: ['Active insurance policy'],
        disclaimer: 'Vehicle IQ Score reflects service history and documentation trust indicators only — it is not a mechanical diagnosis or independent vehicle inspection.',
      },
      services: [],
      ownershipHistory: [],
      partsReplaced: [],
      vehiclePhotos: [],
    });

    render(
      <MemoryRouter initialEntries={['/passport/veh-new-1']}>
        <Routes>
          <Route path="/passport/:vehicleId" element={<Passport />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Vehicle IQ Score')).toBeTruthy();
    });

    expect(screen.getByText('90')).toBeTruthy();
    expect(screen.getByText(/Excellent Condition/i)).toBeTruthy();
    expect(screen.getByText(/New vehicle \(within initial 3-month grace period\)/i)).toBeTruthy();
  });

  it('displays real IQ score 90 (not hardcoded 85) in VehicleSelector on Vehicle Doctor', () => {
    render(
      <VehicleSelector
        vehicles={[{ id: 'veh-new-1', brand: 'Hyundai', model: 'Creta', vehicleNumber: 'TN37NEW9090', year: 2026, healthScore: 90 }]}
        selectedVehicleId="veh-new-1"
        onChange={() => {}}
      />
    );

    expect(screen.getByText(/IQ Score/i)).toBeTruthy();
    const scoreBox = screen.getByText('/ 100').closest('div');
    expect(scoreBox?.textContent).toMatch(/90\s*\/\s*100/);
    expect(screen.queryByText(/85\s*\/\s*100/)).toBeNull();
  });
});
