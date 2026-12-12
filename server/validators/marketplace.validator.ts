import { z } from 'zod';
import { ListingType } from '@prisma/client';
import { normalizeListingType, resolveListingTerms } from '../services/listingTerms.service.ts';
const listingType = z.string().transform((value, context) => {
  const type = normalizeListingType(value);
  if (!type) { context.addIssue({ code: 'custom', message: 'Choose Buy / Sell, Swap or Giveaway.' }); return z.NEVER; }
  return type;
});
const imageReference = z
  .string()
  .min(1)
  .refine(
    (value) => /^(https?:\/\/|\/(?!\/))/i.test(value) || value.startsWith('data:image/'),
    'Enter a valid image URL.'
  );
const listingImages = z
  .array(imageReference)
  .min(1, 'Keep at least one photo')
  .max(5, 'Choose up to five photos');
const inventoryFields = {
  quantity: z.number().int().min(0).max(9999).optional(),
  priceUnit: z.enum(['ITEM', 'BUNDLE']).optional(),
  publicContact: z.string().trim().max(120).optional(),
};

export const createListingSchema = z.object({
  ...inventoryFields,
  quantity: z.number().int().min(1).max(9999).optional(),
  publicSellerName: z.string().trim().min(1, "Enter a seller name").max(80, "Seller name must be at most 80 characters").optional(),
  title: z.string().min(3, 'Title must be at least 3 characters'),
  category: z.string().min(1, 'Category is required'),
  type: listingType.default(ListingType.SELL),
  price: z.union([z.number(), z.string()]).optional(),
  condition: z.string().optional().default('GOOD'),
  description: z.string().optional(),
  desc: z.string().optional(),
  images: listingImages.optional(),
  img: imageReference.optional(),
  imageDataUrl: z.string().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
}).superRefine((data, context) => {
  try { resolveListingTerms(data.type, data.price, data.description ?? data.desc ?? ''); }
  catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'Check the listing details.' }); }
}).transform(data => ({ ...data, price: resolveListingTerms(data.type, data.price, data.description ?? data.desc ?? '').price }));

export const updateListingSchema = z.object({
  ...inventoryFields,
  publicSellerName: z.string().trim().min(1, "Enter a seller name").max(80, "Seller name must be at most 80 characters").optional(),
  title: z.string().min(3).optional(),
  category: z.string().min(1).optional(),
  type: listingType.optional(),
  price: z.union([z.number(), z.string()]).optional(),
  condition: z.string().optional(),
  description: z.string().optional(),
  desc: z.string().optional(),
  images: listingImages.optional(),
  img: imageReference.optional(),
  imageDataUrl: z.string().optional(),
  status: z.enum(['ACTIVE', 'PENDING_SWAP', 'SOLD', 'SWAPPED', 'GIVEN_AWAY', 'REMOVED']).optional(),
});

export const closeListingSchema = z.object({
  reason: z.string().optional().default('SOLD'),
});

export const toggleSaveListingSchema = z.object({
  saved: z.boolean(),
});

export const saveListingBodySchema = z.object({
  listingId: z.string().min(1, 'Listing ID is required'),
});

export const queryListingsSchema = z.object({
  q: z.string().optional(),
  search: z.string().optional(),
  category: z.string().optional(),
  type: z.string().optional(),
  condition: z.string().optional(),
  status: z.string().optional().default('ACTIVE'),
  minPrice: z.string().optional(),
  maxPrice: z.string().optional(),
  sort: z.enum(['newest', 'price-low', 'price-high']).optional().default('newest'),
  limit: z.string().optional().default('20'),
  cursor: z.string().optional(),
});
