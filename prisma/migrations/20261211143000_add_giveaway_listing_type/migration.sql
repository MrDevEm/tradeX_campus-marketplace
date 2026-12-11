-- Apply this migration before the following data migration so PostgreSQL commits the new enum value.
ALTER TYPE "ListingType" ADD VALUE IF NOT EXISTS 'GIVEAWAY';
