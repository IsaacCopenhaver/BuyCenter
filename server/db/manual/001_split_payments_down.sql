-- 001: split payments on transactions (rollback).
--
-- Puts the single-method `paymentType` ENUM back and removes the per-method
-- amounts. It REFUSES to run if any transaction was paid with both methods:
-- one ENUM value cannot say "$40 bank transfer and $60 store credit", so
-- rolling back would silently destroy that record. Nothing is changed in that
-- case; the error lists the offending ids.
--
-- Rows map back like this:
--   store-credit portion only  -> 'store_credit'
--   bank-transfer portion only -> 'bank_transfer'
--   total of $0 (both amounts 0) -> 'bank_transfer'. No money moved, so no
--     payment information is lost; the method was never meaningful.
--
-- totalPrice and payoutAmount are not touched, so every stored value
-- survives a round trip.
--
-- One transaction: it applies fully or not at all.

BEGIN;

DO $$
DECLARE
    split_ids TEXT;
BEGIN
    SELECT string_agg(id::TEXT, ', ' ORDER BY id) INTO split_ids
    FROM transactions
    WHERE "bankTransferAmount" > 0 AND "storeCreditAmount" > 0;

    IF split_ids IS NOT NULL THEN
        RAISE EXCEPTION
            'Cannot roll back: transactions % were paid with both bank transfer and store credit, and the old paymentType column can hold only one method. Nothing was changed.',
            split_ids;
    END IF;
END $$;

CREATE TYPE "enum_transactions_paymentType" AS ENUM ('bank_transfer', 'store_credit');

ALTER TABLE transactions ADD COLUMN "paymentType" "enum_transactions_paymentType";

UPDATE transactions
SET "paymentType" = CASE
        WHEN "storeCreditAmount" > 0 THEN 'store_credit'::"enum_transactions_paymentType"
        ELSE 'bank_transfer'::"enum_transactions_paymentType"
    END;

ALTER TABLE transactions ALTER COLUMN "paymentType" SET NOT NULL;

ALTER TABLE transactions
    DROP CONSTRAINT transactions_amounts_sum_to_total,
    DROP CONSTRAINT transactions_amounts_nonnegative;

ALTER TABLE transactions
    DROP COLUMN "bankTransferAmount",
    DROP COLUMN "storeCreditAmount";

COMMIT;
