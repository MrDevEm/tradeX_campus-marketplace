import { isApiConfigured } from '../../config/env.ts';
import type { CreateListingPayload, Listing } from '../../types/marketplace.ts';
import { apiRequest } from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';

export interface PublicSellerProfile {
  displayName: string;
  department: string | null;
  verifiedStudent: boolean;
  publicContact: string | null;
  otherListings: Listing[];
}
export const listingsService = {
  async fetchSavedListings(): Promise<Listing[] | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<Listing[]>('/saved-listings');
  },
  async fetchListing(id: string): Promise<Listing | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<Listing>(API_ENDPOINTS.listings.detail(id));
  },
  async fetchSeller(id: string): Promise<PublicSellerProfile | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<PublicSellerProfile>(`${API_ENDPOINTS.listings.detail(id)}/seller`);
  },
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

  async toggleSaveListing(listingId: string, saved: boolean): Promise<{ saved: boolean; listingId?: string; savedItemsCount?: number } | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<{ saved: boolean; listingId?: string; savedItemsCount?: number }>(API_ENDPOINTS.listings.toggleSave(listingId), {
      method: 'PATCH',
      body: { saved },
    });
  },

  async updateListing(
    listingId: string,
    payload: {
      images?: string[];
      quantity?: number;
      priceUnit?: 'ITEM' | 'BUNDLE';
      publicContact?: string;
      title?: string;
      category?: string;
      type?: string;
      price?: number;
      condition?: string;
      desc?: string;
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
