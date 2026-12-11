import { prisma } from '../db/prisma.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { broadcastToUser } from '../realtime/gateway.ts';

// The list, summary and mutation responses use the same visibility rule.
export const savedListingVisibility = { listing: { status: { not: 'REMOVED' as const } } };

export async function setSavedListing(userId: string, listingId: string, saved: boolean) {
  const result = await prisma.$transaction(async tx => {
    // Serialize this user's bookmarks, including retries and competing devices.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`saved:${userId}`}))::text`;
    if (saved) {
      const listing = await tx.listing.findUnique({ where: { id: listingId } });
      if (!listing || listing.status === 'REMOVED') throw new AppError('This listing is no longer available to save.', 404, 'LISTING_NOT_FOUND');
      await tx.savedListing.upsert({
        where: { userId_listingId: { userId, listingId } }, update: {}, create: { userId, listingId },
      });
    } else {
      await tx.savedListing.deleteMany({ where: { userId, listingId } });
    }
    const savedItemsCount = await tx.savedListing.count({ where: { userId, ...savedListingVisibility } });
    return { listingId, saved, savedItemsCount };
  });
  // Private invalidation after commit lets every device reconcile against the database.
  broadcastToUser(userId, 'saved-items-changed', { listingId });
  return result;
}
