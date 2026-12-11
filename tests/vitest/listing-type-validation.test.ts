import { describe, expect, it } from 'vitest';
import { createListingSchema } from '../../server/validators/marketplace.validator';
import { formatListing } from '../../server/controllers/listing.controller';
import { Prisma, type Listing } from '@prisma/client';
const listing: Listing = { id: 'swap', sellerId: 'seller', publicSellerName: null, title: 'Swap textbook', category: 'Books', type: 'SWAP', price: new Prisma.Decimal(0), condition: 'GOOD', campusSpot: 'Main Library Plaza', description: 'Swap for another textbook', images: [], quantity: 1, priceUnit: 'ITEM', publicContact: null, status: 'ACTIVE', viewsCount: 0, idempotencyKey: null, createdAt: new Date(), updatedAt: new Date() };
describe('Listing type and privacy regressions', () => {
  it('displays a zero-price Swap as Swap, never Giveaway', () => {
    expect(formatListing(listing)).toMatchObject({ type: 'Swap', typeClass: 'type-swap', priceLabel: 'Swap' });
  });
  it('rejects a swap without its required description', () => {
    expect(createListingSchema.safeParse({ title: 'Swap book', category: 'Books', type: 'Swap', price: 0, desc: ' ' }).success).toBe(false);
  });
  it('does not expose a legacy listing location', () => {
    expect(formatListing(listing)).not.toHaveProperty('campusSpot');
    expect(formatListing(listing).spot).toBeUndefined();
  });
});
