import { apiGet, getErrorMessage } from './api';
import { getPhotoUrl } from './imageUrl';

/**
 * Fetches a short-lived signed access URL from an owner-only backend endpoint
 * and opens the document in a new tab without exposing permanent public links.
 */
export async function openProtectedDocument(endpoint, { fallbackUrl, onError } = {}) {
  try {
    const data = await apiGet(endpoint);
    const resolved = getPhotoUrl(data?.url) || data?.url;
    if (!resolved) throw new Error('Document link unavailable');
    window.open(resolved, '_blank', 'noopener,noreferrer');
    return true;
  } catch (err) {
    if (fallbackUrl && !err?.response?.status) {
      window.open(getPhotoUrl(fallbackUrl) || fallbackUrl, '_blank', 'noopener,noreferrer');
      return true;
    }
    onError?.(getErrorMessage(err, 'Unable to open document securely. Please try again.'));
    return false;
  }
}
