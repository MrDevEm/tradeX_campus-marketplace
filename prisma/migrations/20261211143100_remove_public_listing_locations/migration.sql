-- Preserve the historical meaning of zero-price sale records, while leaving every Swap a Swap.
UPDATE "Listing" SET "type" = 'GIVEAWAY' WHERE "type" IN ('BUY', 'SELL') AND "price" = 0;
UPDATE "Listing" SET "price" = 0 WHERE "type" IN ('SWAP', 'GIVEAWAY');
ALTER TABLE "Listing" ALTER COLUMN "campusSpot" DROP NOT NULL;
ALTER TABLE "Listing" ALTER COLUMN "campusSpot" DROP DEFAULT;
UPDATE "Listing" SET "campusSpot" = NULL;
