import { isApiConfigured } from '../../config/env.ts';
import type { CreateListingPayload, Listing } from '../../types/marketplace.ts';
import { apiRequest } from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';

export const listingsService = {
  async fetchListings(): Promise<Listing[] | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<Listing[]>(API_ENDPOINTS.listings.list);
  },

  async createListing(payload: CreateListingPayload): Promise<Listing | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<Listing>(API_ENDPOINTS.listings.create, {
      method: 'POST',
      headers: payload.idempotencyKey
        ? { 'Idempotency-Key': payload.idempotencyKey }
        : undefined,
      body: payload,
    });
  },

  async toggleSaveListing(listingId: string, saved: boolean): Promise<{ saved: boolean } | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<{ saved: boolean }>(API_ENDPOINTS.listings.toggleSave(listingId), {
      method: 'PATCH',
      body: { saved },
    });
  },

  async updateListing(
    listingId: string,
    payload: {
      title?: string;
      category?: string;
      type?: string;
      price?: number;
      condition?: string;
      desc?: string;
      spot?: string;
      img?: string;
      imageDataUrl?: string;
      status?: string;
      sold?: boolean;
    }
  ): Promise<Listing | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<Listing>(API_ENDPOINTS.listings.detail(listingId), {
      method: 'PATCH',
      body: payload,
    });
  },

  async deleteListing(listingId: string): Promise<{ id: string; status: string } | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<{ id: string; status: string }>(API_ENDPOINTS.listings.detail(listingId), {
      method: 'DELETE',
    });
  },
};
