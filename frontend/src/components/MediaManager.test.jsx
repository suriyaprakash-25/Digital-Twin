import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import MediaManager from './MediaManager';

const apiGetMock = vi.fn();
const apiUploadMock = vi.fn();

vi.mock('../utils/api', () => ({
  apiGet: (...args) => apiGetMock(...args),
  apiUpload: (...args) => apiUploadMock(...args),
  apiDelete: vi.fn(),
  getErrorMessage: (err, fallback) => err?.message || fallback,
}));

describe('MediaManager', () => {
  beforeEach(() => {
    apiGetMock.mockResolvedValue([]);
    apiUploadMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('displays the max upload size note and rejects oversized uncompressible images before upload', async () => {
    render(<MediaManager entityId="veh-1" entityType="VEHICLE" category="VEHICLE_PROFILE" label="Vehicle Photos" />);

    await waitFor(() => {
      expect(screen.getByText(/4\.5 MB/)).toBeTruthy();
    });

    const input = document.querySelector('input[type="file"]');
    const oversizedHeic = new File([new Uint8Array(6 * 1024 * 1024)], 'huge.heic', { type: 'image/heic' });
    fireEvent.change(input, { target: { files: [oversizedHeic] } });

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toMatch(/6\.0 MB/i);
      expect(alert.textContent).toMatch(/4\.5 MB/i);
      expect(alert.textContent).toMatch(/resize/i);
    });
    expect(apiUploadMock).not.toHaveBeenCalled();
  });
});
