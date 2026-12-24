import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationBell from './NotificationBell';

const apiGetMock = vi.fn();
const apiPatchMock = vi.fn();

vi.mock('../../utils/api', () => ({
  apiGet: (...args) => apiGetMock(...args),
  apiPatch: (...args) => apiPatchMock(...args),
}));

vi.mock('../../context/authContextCore', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'driver@example.com' },
    role: 'USER',
  }),
}));

describe('NotificationBell', () => {
  beforeEach(() => {
    apiGetMock.mockImplementation((url) => {
      if (url === '/notifications/unread-count') {
        return Promise.resolve({ success: true, count: 1 });
      }
      return Promise.resolve([
        {
          id: 'n1',
          title: 'Service Completed',
          body: 'Your vehicle service is ready.',
          data: { type: 'SERVICE_COMPLETED', vehicleId: 'v1' },
          read: false,
          emailSent: true,
          emailRecipient: 'driver@example.com',
          createdAt: '2026-12-24T07:00:00.000Z',
        },
      ]);
    });
    apiPatchMock.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the signed-in user email and Emailed indicator in the notifications dropdown', async () => {
    render(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>
    );

    const button = await screen.findByRole('button', { name: /Notifications/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByText(/Also sent to/i)).toBeTruthy();
      expect(screen.getByText('driver@example.com')).toBeTruthy();
      expect(screen.getByText('Service Completed')).toBeTruthy();
      expect(screen.getByText(/Emailed/i)).toBeTruthy();
    });
  });
});
