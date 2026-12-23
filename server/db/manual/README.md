# Manual schema changes

This project uses manual SQL migrations rather than a migration framework.
`sequelize.sync({ alter: true })` only runs with `DB_SYNC=true`, and the dev
database is shared, so schema changes are plain SQL files in this folder that a
person runs once, by hand (psql or pgAdmin). The model files in
`server/models/` stay the source of truth for what the schema should look
like; these scripts get an existing database there.

Each change has a `_up.sql` and a `_down.sql`, both a single transaction: they
apply fully or not at all.

| # | Change | Scripts |
| --- | --- | --- |
| 001 | Split payments: per-method amounts on `transactions`, `paymentType` removed | `001_split_payments_up.sql`, `001_split_payments_down.sql` |

## 001: split payments

### What changes

`transactions` stops recording one payment method and records an amount per
method instead, so a buy can be a bank transfer, store credit, or both.

| Column | Before | After |
| --- | --- | --- |
| `paymentType` | ENUM `bank_transfer` / `store_credit`, NOT NULL | **removed** (and the `enum_transactions_paymentType` type) |
| `bankTransferAmount` | | `NUMERIC(10,2)` NOT NULL |
| `storeCreditAmount` | | `NUMERIC(10,2)` NOT NULL (the cash value taken as credit, before the bonus) |
| `totalPrice` | `NUMERIC(10,2)` | unchanged: the negotiated total |
| `payoutAmount` | `NUMERIC(10,2)` | unchanged: total plus the store-credit bonus |

Two CHECK constraints guard data integrity, not pricing:

- `transactions_amounts_nonnegative`: both amounts are `>= 0`.
- `transactions_amounts_sum_to_total`: `bankTransferAmount + storeCreditAmount =
  totalPrice`. A buy is paid in full, however it is split. Existing rows
  satisfy this by construction.

There is deliberately **no** constraint on `payoutAmount` (it is the total plus
the store-credit bonus, but the frontend works that out; see "Who owns the
numbers" below), and nothing ever compares a total with the cart's items.

Existing rows keep `totalPrice` and `payoutAmount` exactly as stored. Only the
method moves: a `bank_transfer` row becomes `bankTransferAmount = totalPrice`,
a `store_credit` row becomes `storeCreditAmount = totalPrice`.

### Who owns the numbers

The frontend is the authority for prices, the cart total, the store-credit
bonus and the payout, because buyers negotiate and the total the buyer agrees
to is final. So:

- The client sends `totalPrice`, `bankTransferAmount`, `storeCreditAmount` and
  `payoutAmount` in `POST /api/carts/:id/transaction`.
- The server validates that each is a non-negative number with at most 2
  decimals that fits `NUMERIC(10,2)`, that the two payment amounts add up to
  `totalPrice`, that the cart exists, is in progress, has a customer and has at
  least one item, and then stores the figures as submitted. It does not total
  the items, compare the total with them, or compute the bonus.
- What the server does own: who completed the buy (from the session), and the
  cart row lock, so a checkout cannot interleave with an edit and a cart can
  only be completed once (the second attempt gets a 409).

### Deployment order

The old and new code cannot both work against either schema. Once the script
has run, the old model selects a column that no longer exists (so
`GET /api/carts/:id` fails on old code, because it joins the transaction), and
before it runs, the new model selects columns that don't exist yet. There is no
order that avoids a window, so keep it short and coordinated:

1. **Tell anyone running the server against the same database** (including any
   `npm run dev` left running) that cart detail pages and checkout will error
   on their old code from step 3 until they pull and restart.
2. **Have the new code ready**: the branch pulled and `npm install` done, but
   do not start its server against the database yet.
3. **Run `001_split_payments_up.sql`** against the shared database, once.
4. **Immediately restart the server on the new code**, and have everyone else
   pull the branch and restart theirs.
5. **Smoke test**: open a cart that was completed before the migration: it
   should show the same payment amount and payout as before. Then complete a
   test buy as bank-only, credit-only and split.

If step 3 fails, nothing was applied.

To undo: stop the new server, run `001_split_payments_down.sql`, restart the
old code. **The rollback refuses to run if any transaction was paid with both
methods**, because the old single `paymentType` column cannot hold a split and
rolling back would silently throw that record away. The error lists the ids.
(Rows with only one method map back cleanly. A buy with a $0 total, where both
amounts are 0, maps to `bank_transfer`: no money moved, so nothing is lost.)
Once a split transaction exists, rolling back means deciding what to do with
those rows first. The script will not decide for you.

### Creating the schema with sync

`sequelize.sync()` builds tables from the model files, and for this change it
falls short in two ways:

- **It never creates the CHECK constraints.** `BuyTransaction` declares the two
  amount columns but not the table CHECKs; they exist only in
  `001_split_payments_up.sql`. A database created from the models alone accepts
  a row whose payment amounts don't add up to the total (the API still rejects
  it with a 400, but the database is no longer the second line of defence).
  After `sync` on a **new** database, run:

  ```sql
  ALTER TABLE transactions
      ADD CONSTRAINT transactions_amounts_nonnegative
          CHECK ("bankTransferAmount" >= 0 AND "storeCreditAmount" >= 0),
      ADD CONSTRAINT transactions_amounts_sum_to_total
          CHECK ("bankTransferAmount" + "storeCreditAmount" = "totalPrice");
  ```

- **It cannot migrate an existing database.** `sync({ alter: true })` first
  adds the columns the model has and the table lacks, then drops any column the
  model does not define (Sequelize 6.37 does this by default). On an
  un-migrated database that already holds transactions, the first step tries
  to add the two NOT NULL amount columns with no default, which Postgres
  rejects once the table has rows, so the sync fails and nothing is backfilled
  from `paymentType`. On an empty `transactions` table it would succeed and
  drop `paymentType`. Either way it never carries a payment method over into
  the new columns, so use the script, not `sync`, for any database that already
  holds transactions. (The same drop-what-the-model-lacks behaviour is another
  reason `DB_SYNC` stays off on shared databases.)

The model files remain the source of truth for columns and types; the CHECKs
are the one part of the schema that lives only here.

### Checking checkout by hand (REST Client)

Run these against a **test cart** with at least one item and a customer, after
step 5 above. Replace `{{cart}}` with its id.

```http
### Old field: expect 400 (only the four figures are accepted)
POST {{host}}/api/carts/{{cart}}/transaction
Content-Type: application/json

{ "totalPrice": 10, "payoutAmount": 10, "paymentType": "bank_transfer" }

### More than 2 decimals: expect 400
POST {{host}}/api/carts/{{cart}}/transaction
Content-Type: application/json

{ "totalPrice": 10, "bankTransferAmount": 10.005, "storeCreditAmount": 0, "payoutAmount": 10 }

### Payment amounts that don't add up to totalPrice: expect 400
POST {{host}}/api/carts/{{cart}}/transaction
Content-Type: application/json

{ "totalPrice": 100, "bankTransferAmount": 10, "storeCreditAmount": 10, "payoutAmount": 100 }

### Missing field: expect 400
POST {{host}}/api/carts/{{cart}}/transaction
Content-Type: application/json

{ "totalPrice": 10, "bankTransferAmount": 10, "payoutAmount": 10 }

### A real split, $60 bank transfer + $40 store credit: expect 201 and the
### figures echoed back exactly as sent (payout 100 + 15% of 40 = 106)
POST {{host}}/api/carts/{{cart}}/transaction
Content-Type: application/json

{ "totalPrice": 100, "bankTransferAmount": 60, "storeCreditAmount": 40, "payoutAmount": 106 }

### Send the same request again: expect 409 "...is completed and can't be changed"
```
