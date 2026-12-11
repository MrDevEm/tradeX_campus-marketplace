import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../db/prisma.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { sendSuccess } from '../middleware/envelope.ts';
import { setSavedListing, savedListingVisibility } from '../services/savedListing.service.ts';
import { formatListing } from './listing.controller.ts';

export const savedListingController = {
  async getSavedListings(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const savedEntries = await prisma.savedListing.findMany({
        where: { userId: req.user.id, ...savedListingVisibility },
        include: {
          listing: {
            include: {
              seller: {
                include: {
                  studentProfile: true,
                },
              },
              savedBy: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const formatted = savedEntries.map((entry) =>
        formatListing(entry.listing, req.user?.id)
      );

      return sendSuccess(res, formatted, 200, {
        total: formatted.length,
      });
    } catch (err) {
      next(err);
    }
  },

  async saveListing(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const { listingId } = req.body;
      const result = await setSavedListing(req.user.id, String(listingId), true);
      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  },

  async removeSavedListing(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const { listingId } = req.params;

      const result = await setSavedListing(req.user.id, String(listingId), false);
      return sendSuccess(res, result, 200);
    } catch (err) {
      next(err);
    }
  },
};
