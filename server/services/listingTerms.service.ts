import { ListingType } from '@prisma/client';
import { AppError } from '../middleware/errorHandler.ts';

export function normalizeListingType(value: string): ListingType | undefined {
  switch (value.trim().toUpperCase().replace(/[\s/_-]+/g, '')) {
    case 'BUY': return ListingType.BUY;
    case 'SELL': case 'BUYSELL': return ListingType.SELL;
    case 'SWAP': return ListingType.SWAP;
    case 'GIVEAWAY': case 'FREE': return ListingType.GIVEAWAY;
    default: return undefined;
  }
}

export function resolveListingTerms(type: ListingType, price: unknown, description: string, checkDescription = true) {
  if (checkDescription && type === ListingType.SWAP && !description.trim()) {
    throw new AppError('Describe what you would like to swap for.', 400, 'SWAP_DESCRIPTION_REQUIRED');
  }
  if (type === ListingType.SWAP || type === ListingType.GIVEAWAY) return { type, price: 0 };
  const amount = typeof price === 'number' || (typeof price === 'string' && price.trim()) ? Number(price) : NaN;
  if (!Number.isFinite(amount) || amount < 0) throw new AppError('Enter a valid price of zero or more.', 400, 'INVALID_PRICE');
  return { type, price: amount };
}
