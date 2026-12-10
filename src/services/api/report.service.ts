import { isApiConfigured } from '../../config/env';
import { apiRequest } from './client';
export function submitListingReport(listingId: string, reason: string) {
  if (!isApiConfigured()) throw new Error('Connect to TradeX to submit a report.');
  return apiRequest<{ id: string; duplicate: boolean }>('/reports', {
    method: 'POST', body: { targetType: 'LISTING', targetId: listingId, reason },
  });
}
