import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPatch, getErrorMessage } from '../../../utils/api';
import { useToast } from '../../../context/toastContextCore';
import {
  dedupeInFlight,
  getQueryCacheVersion,
  readQueryCache,
  writeQueryCache,
} from '../../../utils/queryCache';

export const isActiveBooking = (b) => b.status === 'ACCEPTED' || b.status === 'IN_PROGRESS';
const DASHBOARD_CACHE_KEY = 'garage:dashboard';

/**
 * Data + actions for the garage dashboard during Free Beta.
 * Operational bookings, catalog services, and notifications are fetched without online payment/revenue feeds.
 */
export function useGarageDashboard() {
  const { showToast } = useToast();
  const initialCached = readQueryCache(DASHBOARD_CACHE_KEY)?.data || null;
  const [profile, setProfile] = useState(initialCached?.profile ?? null);
  const [services, setServices] = useState(initialCached?.services ?? []);
  const [bookings, setBookings] = useState(initialCached?.bookings ?? []);
  const [notifications, setNotifications] = useState(initialCached?.notifications ?? []);
  const [loading, setLoading] = useState(!initialCached);
  const [error, setError] = useState(null);
  const [pendingBookingId, setPendingBookingId] = useState(null);
  const [updatingCapacity, setUpdatingCapacity] = useState(false);
  const [sendingInfoRequest, setSendingInfoRequest] = useState(false);

  const loadAll = useCallback(async ({ respectFreshness = false } = {}) => {
    if (respectFreshness) {
      const cached = readQueryCache(DASHBOARD_CACHE_KEY);
      if (cached && !cached.isStale) {
        setProfile(cached.data.profile);
        setServices(cached.data.services);
        setBookings(cached.data.bookings);
        setNotifications(cached.data.notifications);
        setLoading(false);
        return;
      }
    }

    const version = getQueryCacheVersion();
    const [pRes, sRes, bRes, nRes] = await dedupeInFlight(DASHBOARD_CACHE_KEY, () => Promise.allSettled([
      apiGet('/garages/me'),
      apiGet('/garages/me/services'),
      apiGet('/bookings/garage'),
      apiGet('/notifications', { limit: 20 }),
    ]));
    const value = (r, fallback) => (r.status === 'fulfilled' ? r.value : fallback);

    const nextServices = value(sRes, []);
    const nextNotifications = value(nRes, []);
    const safeServices = Array.isArray(nextServices) ? nextServices : [];
    const safeNotifications = Array.isArray(nextNotifications) ? nextNotifications : [];

    const critical = [pRes, bRes].find((r) => r.status === 'rejected');
    if (critical) {
      setError(getErrorMessage(critical.reason, 'Failed to load dashboard'));
    } else {
      setError(null);
      const p = value(pRes, null);
      const nextProfile = p?.exists ? p : null;
      const b = value(bRes, []);
      const safeBookings = Array.isArray(b) ? b : [];
      setProfile(nextProfile);
      setBookings(safeBookings);
      writeQueryCache(DASHBOARD_CACHE_KEY, {
        profile: nextProfile,
        services: safeServices,
        bookings: safeBookings,
        notifications: safeNotifications,
      }, version);
    }
    setServices(safeServices);
    setNotifications(safeNotifications);
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) loadAll({ respectFreshness: true }); });
    return () => { cancelled = true; };
  }, [loadAll]);

  const retry = useCallback(() => {
    setLoading(true);
    return loadAll();
  }, [loadAll]);

  const updateBookingStatus = useCallback(async (bookingId, status) => {
    if (pendingBookingId) return;
    setPendingBookingId(bookingId);
    try {
      await apiPatch(`/bookings/${bookingId}/status`, { status });
      showToast('Booking updated successfully!', 'success');
      await loadAll();
    } catch (e) {
      showToast(getErrorMessage(e, 'Failed to update booking'), 'error');
    } finally {
      setPendingBookingId(null);
    }
  }, [pendingBookingId, loadAll, showToast]);

  const requestInfo = useCallback(async (bookingId, message) => {
    if (!message || message.trim() === '' || sendingInfoRequest) return false;
    setSendingInfoRequest(true);
    try {
      await apiPatch(`/bookings/${bookingId}/request-info`, { message });
      showToast('Request sent to customer', 'success');
      await loadAll();
      return true;
    } catch (e) {
      showToast(getErrorMessage(e, 'Failed to request info'), 'error');
      return false;
    } finally {
      setSendingInfoRequest(false);
    }
  }, [sendingInfoRequest, loadAll, showToast]);

  const updateCapacity = useCallback(async (maxCapacity) => {
    if (maxCapacity < 1) return;
    setUpdatingCapacity(true);
    try {
      const data = await apiPatch('/garages/me/capacity', { maxCapacity });
      setProfile((p) => ({ ...p, maxCapacity: data.maxCapacity }));
      showToast('Capacity limit updated successfully', 'success');
    } catch (e) {
      showToast(getErrorMessage(e, 'Failed to update capacity limit'), 'error');
    } finally {
      setUpdatingCapacity(false);
    }
  }, [showToast]);

  return {
    profile, services, bookings, notifications,
    loading, error, retry,
    pendingBookingId, updateBookingStatus,
    sendingInfoRequest, requestInfo,
    updatingCapacity, updateCapacity,
  };
}

export default useGarageDashboard;
