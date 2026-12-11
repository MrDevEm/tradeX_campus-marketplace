ALTER TABLE "Listing"
  ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "priceUnit" TEXT NOT NULL DEFAULT 'ITEM',
  ADD COLUMN "publicContact" VARCHAR(120);
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_quantity_nonnegative" CHECK ("quantity" >= 0);
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_priceUnit_valid" CHECK ("priceUnit" IN ('ITEM', 'BUNDLE'));
UPDATE "Listing" SET "quantity" = 0 WHERE "status" IN ('SOLD', 'SWAPPED', 'GIVEN_AWAY');
