import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ContextPanel from './ContextPanel';

const apiGetMock = vi.fn();

vi.mock('../../utils/api', () => ({
  apiGet: (...args) => apiGetMock(...args),
}));

describe('ContextPanel', () => {
  beforeEach(() => {
    apiGetMock.mockResolvedValue([
      { id: 'v1', brand: 'Suzuki', model: 'Vitara', vehicleNumber: 'TN35AD3313' },
      { id: 'v2', brand: 'Honda', model: 'City', vehicleNumber: 'TN01AB1234' },
    ]);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('loads vehicles from /vehicles/myvehicles and selects the active vehicle', async () => {
    const setActiveVehicleId = vi.fn();
    render(<ContextPanel activeVehicleId={null} setActiveVehicleId={setActiveVehicleId} />);

    await waitFor(() => {
      expect(apiGetMock).toHaveBeenCalledWith('/vehicles/myvehicles');
      expect(setActiveVehicleId).toHaveBeenCalledWith('v1');
      expect(screen.getByText('Suzuki Vitara')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Context:/i }));
    fireEvent.click(screen.getByRole('button', { name: /Honda City/i }));
    expect(setActiveVehicleId).toHaveBeenCalledWith('v2');
  });
});
