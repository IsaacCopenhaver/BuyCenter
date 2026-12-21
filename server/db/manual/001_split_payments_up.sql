-- 001: split payments on transactions (forward).
--
-- Replaces the single-method `paymentType` ENUM with one amount per method,
-- so a buy can be paid by bank transfer, store credit, or both. The client
-- works out the figures (total, the split, and the payout with the
-- store-credit bonus) and the server stores them as submitted. The database
-- checks only data integrity -- amounts are not negative, and the two
-- payment amounts add up to the stored total. It deliberately has no rule
-- about the payout or the bonus, and never compares a total with the cart's
-- items.
--
-- Run it by hand against the shared database (psql or pgAdmin), AFTER reading
-- "Migration notes" in the README for the deployment order. Do not run it
-- twice: the second run fails on the first ADD COLUMN and changes nothing.
--
-- Everything below is one transaction. If any step fails, nothing is applied.
--
-- Existing rows keep their totalPrice and payoutAmount exactly as stored.
-- Only the method moves: a 'bank_transfer' row becomes bank = totalPrice,
-- a 'store_credit' row becomes credit = totalPrice.

BEGIN;

-- 1. New columns. DEFAULT 0 only so the backfill below can run on rows that
--    already exist; it is dropped again before the constraint goes on.
ALTER TABLE transactions
    ADD COLUMN "bankTransferAmount" NUMERIC(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN "storeCreditAmount"  NUMERIC(10, 2) NOT NULL DEFAULT 0;

-- 2. Backfill from the old single method.
UPDATE transactions
SET "bankTransferAmount" = CASE WHEN "paymentType" = 'bank_transfer' THEN "totalPrice" ELSE 0 END,
    "storeCreditAmount"  = CASE WHEN "paymentType" = 'store_credit'  THEN "totalPrice" ELSE 0 END;

-- 3. The backfill is done: new rows must state both amounts explicitly, so an
--    insert that forgets one fails instead of silently recording 0.
ALTER TABLE transactions
    ALTER COLUMN "bankTransferAmount" DROP DEFAULT,
    ALTER COLUMN "storeCreditAmount"  DROP DEFAULT;

-- 4. Data integrity, not pricing rules: amounts are never negative, and a
--    buy is paid in full -- the two payment amounts add up to the stored
--    total. Existing rows satisfy this by construction (the backfill puts
--    the whole total on one method). Nothing here looks at payoutAmount or
--    at the cart's items.
ALTER TABLE transactions
    ADD CONSTRAINT transactions_amounts_nonnegative
        CHECK ("bankTransferAmount" >= 0 AND "storeCreditAmount" >= 0),
    ADD CONSTRAINT transactions_amounts_sum_to_total
        CHECK ("bankTransferAmount" + "storeCreditAmount" = "totalPrice");

-- 5. The old column and its ENUM type are now a second source of truth.
ALTER TABLE transactions DROP COLUMN "paymentType";
DROP TYPE "enum_transactions_paymentType";

COMMIT;

-- Check afterwards (read-only):
--   SELECT id, "totalPrice", "bankTransferAmount", "storeCreditAmount", "payoutAmount"
--   FROM transactions ORDER BY id;
