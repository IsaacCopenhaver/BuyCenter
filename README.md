# Buy Center

Counter tool for buying trading cards from customers. Vite + React client,
Express API, one repo, one Postgres database.

```
BuyCenter/
├── package.json      # scripts that run both sides
├── .env              # DATABASE_URL + SESSION_SECRET -- not committed
├── client/
│   ├── vite.config.js      # /api proxy, '@' alias, vitest config
│   ├── index.html
│   ├── assets/source/      # the original logo + icon art (NOT served)
│   ├── public/brand/       # generated, committed -- see "Branding"
│   ├── scripts/
│   │   └── generate-assets.mjs
│   └── src/
│       ├── app/App.jsx     # every route lives here
│       ├── features/       # grouped by domain, styles co-located
│       │   ├── auth/       AuthContext, ProtectedRoute, Login
│       │   ├── dashboard/  Dashboard, BuysByDayChart, CardsBoughtBoard
│       │   ├── search/     SearchPage, CardSearch, ResultRow, PriceGrid
│       │   └── carts/      CartsPage, NewCartPage, CartPage, CartLine
│       ├── shared/
│       │   ├── ui/         AppBar, CardImage, NumberField, Panel, Badge
│       │   └── data/       api.js (every /api call), card and cart adapters, offers.js,
│       │                   catalog.js, store.jsx -- see "Dummy data (dashboard only)"
│       ├── styles/         tokens, base, layout, utilities
│       └── test/           vitest suites + render helpers
└── server/
    ├── index.js              # app setup, mounts /api, serves client/dist in prod
    ├── routes/
    │   ├── index.js          # API barrel -- mount each resource router here
    │   ├── auth.js           # /api/auth/{login,me,logout}
    │   └── cards.js, games.js, sets.js, carts.js, customers.js, users.js
    ├── controllers/          # request handlers + data access
    │   ├── authController.js, userController.js, customerController.js
    │   ├── cardController.js, catalogController.js   # cards; games and sets lookups
    │   └── cartController.js, cartItemController.js, checkoutController.js
    ├── middleware/
    │   └── requireAuth.js    # 401s anything without a session
    ├── config/passport.js    # local strategy, serialize/deserialize
    ├── models/               # Sequelize models + their associations
    ├── utils/checkoutInput.js # validates the checkout body (shape and integrity, no pricing math)
    ├── test/                 # server tests (node --test): checkout input, checkout, cart locking
    └── db/
        ├── database.js       # the one shared Sequelize instance
        ├── env.js            # loads .env by absolute path
        └── manual/           # hand-run schema changes, with rollbacks
```

## Run it

```bash
npm run setup     # installs root, client, and server deps
npm run dev
```

Client on http://localhost:5173, API on http://localhost:3000.

Tests and formatting:

```bash
npm test                        # client: vitest, once
npm run test:watch
npm run test:server             # server: node's built-in test runner
npm --prefix client run format   # prettier
```

For a production-shaped run, `npm run build` then `npm start`: the build writes
`client/dist`, and `server/index.js` serves it automatically if that folder
exists, so the whole app is one Node process on one port.

## Environment

`.env` goes in the **repo root** and is required before the server will boot:

```
DATABASE_URL=postgres://user:pass@host:5432/dbname
SESSION_SECRET=<openssl rand -hex 32>
```

`PORT` is optional and defaults to 3000.

The two required vars fail differently. The server calls
`sequelize.authenticate()` at startup, so a missing or wrong `DATABASE_URL`
kills the boot outright. A missing `SESSION_SECRET` is quieter and worse: the
app starts fine, then errors on every request that touches the session.

`server/db/env.js` resolves `.env` from its own location rather than from the
current directory, so the server finds it whatever folder `node` is started
from. That also means **the file has to stay at the repo root** -- moving it
means editing that path. `server/index.js` imports `env.js` as its very first
import for the same reason: ES module imports are hoisted and evaluated before
any top-level statement, so a `dotenv.config()` call in the body of `index.js`
would run *after* `database.js` had already read `process.env` and come up
empty.

## Database

One Postgres database, reached through a single Sequelize instance in
`server/db/database.js`. Models live in `server/models/`, and
`models/index.js` declares every association.

**The connection requires SSL** (`dialectOptions.ssl`), which suits a hosted
Postgres like DigitalOcean Managed Databases but will fail against a stock
local Postgres, since that ships with SSL off. Point `DATABASE_URL` at a hosted
database, or make that option conditional.

There is no migration framework. `sequelize.sync({ alter: true })` only runs
when `DB_SYNC=true`, because `DATABASE_URL` points at a shared database.
Schema changes are plain SQL scripts, run once by hand, and the model files
remain the source of truth for the columns. The scripts, with their rollback
and deployment order, are in [`server/db/manual/`](server/db/manual/README.md). Database CHECK constraints
live only in those scripts, not in the models, so `sync` never creates them
(see "Creating the schema with sync" there).

### The shape of a buy

```
Customer ──< Cart ──< CartItem >── Card >── CardSet >── Game
               │
               ├──< cart_buyers >── User           (staff credited with the buy)
               └──1 BuyTransaction                 (written at checkout)
```

A **Customer** brings cards to the counter. A **Cart** is opened against that
customer and carries a `status` -- `in_progress` until it is checked out,
`completed` after. Each **CartItem** is one card at one condition, with a
`quantity` and the `offerPrice` actually agreed.

Two details that shape the UI more than they look like they should:

- **A cart has many buyers.** `User.belongsToMany(Cart)` through `cart_buyers`,
  so more than one staff member can work a single buy and all of them are
  credited. Buyer assignment is a checkbox list, never a dropdown.
- **Only raw cards are supported today.** `CartItem` has a `grade` column, but
  the cart API answers 400 to any item with a grade, and `Card` has no grading
  data. When graded cards arrive, a graded line will be one slab (quantity 1)
  whose "condition" is its grade; the graded branches in the UI wait for that.
  Until then the search's Type filter is disabled.

Checkout writes a **BuyTransaction** against the cart -- one per cart, enforced
by a unique `cartId` -- recording how the buy was paid and by whom:

| Column | Meaning |
| --- | --- |
| `totalPrice` | the negotiated total, as the client sent it |
| `bankTransferAmount` | the part of it paid by bank transfer |
| `storeCreditAmount` | the part paid as store credit, before the bonus |
| `payoutAmount` | what the customer is actually given: `totalPrice` plus the store-credit bonus, as the client sent it |
| `completedById` | the staff member who completed it (from the session) |

The two amounts add up to `totalPrice` (a CHECK constraint, so the database
refuses a row that doesn't). Bank transfer and store credit are the only
methods, and one buy can use both. The 15% store-credit bonus applies to the
store-credit portion only: $100 taken as $40 bank transfer and $60 credit pays
out $109. The frontend works these figures out and the backend stores them as
sent, so `payoutAmount` is a record of what was paid, and changing the bonus
rate later can't rewrite an old buy. The backend never compares `totalPrice`
with the cart's items: buyers negotiate, and the total they agree to is final.

## API

Everything is mounted under `/api`.

| Route | Auth | Notes |
| --- | --- | --- |
| `POST /api/auth/login` | public | email + password, sets the session cookie |
| `GET /api/auth/me` | session | 401 is the normal "not signed in" answer |
| `POST /api/auth/logout` | public | idempotent on purpose |
| `GET /api/cards` | session | paginated: `?page=1&limit=10`, max limit 100; `?q=` matches the name; `?gameId=` and `?setId=` filter. Each card carries its set and game |
| `GET /api/games` | session | every game, `{ data: [{ id, name }] }`, ordered by name. Not paginated: it feeds a dropdown |
| `GET /api/sets` | session | every set, `?gameId=` to narrow. Not paginated, for the same reason |
| `GET /api/users` | session | paginated; public fields only |
| `GET /api/customers` | session | paginated; `?q=` searches name, email, and phone (see below) |
| `GET /api/customers/:id` | session | `{ customer }` |
| `POST /api/customers` | session | `firstName`, `lastName`, and `phoneNumber` or `email`; 409 on a duplicate email or phone |
| `GET /api/carts` | session | paginated, newest first; `?status=` and `?buyerId=` filter. Each row has `buyers`, `cardCount` and `total` |
| `POST /api/carts` | session | the creator is added as a buyer; `customerId` optional |
| `GET /api/carts/:id` | session | with customer, buyers, items (each with its card, set and game), and the `transaction` (with `completedBy`) once completed |
| `PATCH /api/carts/:id` | session | change or clear `customerId` |
| `DELETE /api/carts/:id` | session | in-progress carts only |
| `POST /api/carts/:id/items` | session | merges into a matching card/printing/condition/price line |
| `PATCH /api/carts/:id/items/:itemId` | session | may merge into a matching line |
| `PATCH /api/carts/:id/items` | session | bulk: `{ items: [{ id, offerPrice?, condition?, printing? }] }`, all in one transaction (1 to 200). Used for "set cart total" and its undo. Does not merge lines |
| `DELETE /api/carts/:id/items/:itemId` | session | |
| `PUT /api/carts/:id/buyers/:userId` | session | idempotent |
| `DELETE /api/carts/:id/buyers/:userId` | session | a cart keeps at least one buyer, but the creator is not locked on: once someone else is a buyer, the creator can be removed |
| `POST /api/carts/:id/transaction` | session | checkout, see below: writes a BuyTransaction and completes the cart |

Errors are `{ "error": "message" }`. Completed carts can be read but not changed.

**Checkout.** The client sends the figures it worked out:

```json
{ "totalPrice": 100, "bankTransferAmount": 40, "storeCreditAmount": 60, "payoutAmount": 109 }
```

All four are required, non-negative numbers with at most 2 decimals; anything
else in the body is a 400, and so are payment amounts that don't add up to
`totalPrice` (a buy is paid in full, however it is split). That is data
integrity, not pricing: the server does **not** total the cart's items, compare
the total with them, or work out the bonus. The frontend is the authority for
the negotiated total and the payout, and they are stored exactly as sent. A
cart with no customer, no items, or already completed is a 409, so a double
click or a second counter can't record a buy twice. Success is **201**
`{ transaction }`, with the amounts as decimal strings. `completedById` always
comes from the session, never the body.

**Cart locking.** Every request that changes a cart -- its lines, buyers,
customer, deletion, and checkout -- starts by locking the cart row
(`lockEditableCart`, `SELECT ... FOR UPDATE`), so they run one at a time per
cart. That is what makes checkout atomic against edits: the customer and item
checks and the write that completes the cart can't be interleaved with a
change, and a cart can only be completed once. A test fails if a new cart
mutation forgets the lock.

**Customer search.** `q` is split into words, and every word must match the
first name, last name, email, or phone, so `john smith`, `smith, john`, and
`john 4567` all find John Smith. Phones compare digits only, so any typed
format matches any stored format. Only words made of phone characters
(digits, spaces, `+ ( ) . -`) search phones, so an email containing digits
does not match phone numbers.

**Customers created in BuyCenter** are saved locally with
`shopifyCustomerId: null`, meaning "not in Shopify yet". Creating them in
Shopify is part of the later Shopify customer sync.

**Phone numbers are stored in E.164** (`+15551234567`), the format Shopify
uses. US and Canadian numbers only for now: 10 digits, optionally starting
with `1` or `+1`. Anything else is rejected with 400.

## Client

### How the front end is organised

Grouped by feature, not by file type. Everything one part of the app needs
sits together — the page, the components it renders, and their stylesheets:

```
features/carts/
  CartPage.jsx      CartPage orchestrates
  CartLine.jsx      one line renders itself
  CartLine.css      its styles, next to it
  PaymentSplit.css
```

Imports follow one rule: **relative means "my own feature", `@/` means
"somewhere else"**. `@` is aliased to `src/` in `vite.config.js`, so moving a
file does not mean recounting `../../..` chains, and a relative import is a
visible signal that you have not crossed a boundary.

Styling is plain CSS co-located with each component. The global layer is four
files, imported in cascade order by `styles/index.css`:

| File | Holds |
| --- | --- |
| `tokens.css` | every colour, space, radius, type size and duration |
| `base.css` | unclassed elements, form controls, focus, reduced-motion |
| `layout.css` | the page column and its width modifiers |
| `utilities.css` | small classes several features share |

**No component stylesheet hard-codes a value** — they resolve to tokens. That
is `SKILL.md`'s css-first rule ("design tokens only, no arbitrary values")
applied through custom properties, since there is no Tailwind here.

### Branding

Layton Gaming. The brand colour is **`#204199`**, measured from the source
art, where it is 99.8% of all chromatic pixels.

The app bar is that colour in both themes, with the logo on a light chip. The
chip is deliberate: the artwork is blue line-art on a pale field, so placed
directly on the bar its frame and outlines would vanish into the background
and leave the letterforms floating.

`#204199` clears 9.2:1 against white but only 2.1:1 against the dark surface,
so the **interactive accent** moves up the ramp to `--brand-400` in dark mode
while the bar keeps the true brand colour. Charts keep a separate teal series
colour — if the chrome and the data share a hue, bars read as decoration
rather than as values.

Brand assets are generated, never hand-cut:

```bash
npm run assets   # from client/
```

The originals are 20834x20834 (434 megapixels, ~3MB each) and live in
`client/assets/source/`, deliberately **outside** `public/` — anything in
there is copied verbatim into the build, and a browser needs roughly 1.6GB of
memory to decode one. The script derives `logo-32/64/128` and
`icon-32/180/512` into `public/brand/`, all between 1.7 and 18 kB.

### Responsive

Designed for **desktop and tablet** (roughly 768px up). Phone is not a target;
it degrades sanely but is not designed for.

Layout is driven by **container queries, not viewport breakpoints**. Each
`.panel` declares itself a query container, so a row reflows against the width
it was actually given. That matters because the same `CardSearch` renders both
full-width on the search page and inside a narrower panel on a cart — a
viewport query would get the second case wrong.

Also per css-first: `:has()` instead of state the component would have to
calculate and pass down, logical properties throughout (`margin-inline`,
`inset-inline-start`), and `content-visibility: auto` on the result and cart
lists so off-screen rows are not laid out — list virtualization without the
JavaScript.

### Pages

| Path | Page | What it does |
| --- | --- | --- |
| `/` | Login | the index is the sign-in form |
| `/app` | Dashboard | tiles, buys-per-day chart, cards-bought leaderboard |
| `/app/search` | Search | catalog lookup, no cart required |
| `/app/carts` | Carts | cart list, filtered by `?status=` |
| `/app/carts/new` | NewCart | pick a customer, assign buyers |
| `/app/carts/:id` | Cart | edit lines, search and add cards, complete the buy |

Everything under `/app` is nested inside `ProtectedRoute`, so it requires a
signed-in user. `AppBar` carries the navigation and appears on every signed-in
page.

### Working a buy

The counter workflow the cart page is built around, in the order it happens:

1. **Open a cart** against a customer. A walk-in with no record can be created
   inline on that form -- leaving the page would lose the half-started cart.
   A new customer needs a first and last name, plus a phone number or an
   email (either alone is fine) -- enforced in the form and by
   `POST /api/customers`.
   Assign the staff working it; the person starting it is pre-assigned.
2. **Find each card.** Search is by card name (`GET /api/cards?q=`), narrowed
   by game and set. The Type filter is shown but disabled until graded cards
   are supported. Rows carry a thumbnail (hover or focus it for a readable
   scan), the market price (Near Mint only), and the buy price.
3. **Add it.** One search result per card, with **printing** and
   **condition** pickers plus a quantity, so a playset goes in as one
   action. A card's printings are the keys of its pricing data (see
   "Printings" below), and the picker chooses between them.
   Add with the button or a double-click anywhere on the row.

   The **All prices** grid is printings down and conditions across. Clicking a
   cell adds the row quantity at that printing and condition -- including a
   printing other than the one the row is for -- rather than making you add
   the default and correct it twice.

   **Suggested offers versus stored buy prices.** A cell (and the price on a
   result row) shows the card's stored buy price when there is one. When there
   isn't -- every card, today -- it shows the default offer instead, **in
   italics, tagged "suggested"**: half of the Near Mint market price, and $0
   for every other condition (a stored buy price of 0 counts as unset). That is
   the same number the card is actually added at (`offerFor()` in
   `offers.js` is the one place the rule lives). A Near Mint card with no market
   price either shows a dash and isn't clickable in the grid, since there is
   nothing to suggest.

   Every add names what went in,
   flashes the row and the new cart line, then returns focus to the search box
   with the query selected, so the next card is one keystroke away.
4. **Adjust the line** -- printing, condition, quantity, offer. Changing the
   printing or condition re-prices the line, but only if the offer was still
   sitting at the suggested price; a hand-typed number is treated as
   negotiated and survives. **Undo price change** steps back through price
   edits, and leaves quantities alone.
5. **Negotiate on the pile** with **Set cart total**. See below.
6. **Pay out.** Split the cart's cash value between bank transfer and store
   credit -- either one alone, or both. **Complete buy** stays off until the
   amounts add up to the cart total, and says what's missing. Pressing it
   sends anything still being typed first, then checks out with the figures
   on screen: the total, the split and the payout (see "Checkout" above).

#### Re-pricing a whole cart

`Set cart total` scales every offer by the same factor, so the change lands
**weighted by what each line is already worth**: a $5 card, a $10 card and a
$5 card retotalled to $25 take 25% / 50% / 25% of it, landing at $6.25 /
$12.50 / $6.25. An even split would pay $6.67 for the $5 common and $11.67 for
the card worth twice as much.

`distributeTotal()` in `store.jsx` does this in integer cents, so the lines
always add back up to the number that was typed. Two cases it has to handle:
a cart already at $0 has no weights to scale and falls back to an even split,
and some totals are simply unreachable -- a single line of 3 cards can only
make multiples of 3 cents -- in which case the UI names the closest total it
could reach instead of silently rounding.

#### Store credit and split payments

Store credit is worth **15%** more than cash. The cart total is the *cash
value*, and the bonus applies **to the credit portion only**. So a $100 buy
split $40 bank transfer / $60 credit hands over $40 plus $69 of credit -- $109
of value.

**The frontend owns this arithmetic.** `payoutFor()` in `store.jsx` works out
the bonus and the payout; the page shows them and sends them with the checkout,
and the server stores what it is sent. After checkout the page shows the
transaction's stored amounts and `payoutAmount` and never recomputes them, so a
later change to the bonus rate can't make an old buy display something it
didn't pay. Sums are in whole cents; the bonus itself is rounded as the
original code did, which has a quirk at exactly half a cent (see "Known gaps").

### Dummy data (dashboard only)

The cart pages, cart list, new-cart page and search all run on the real API.
The one thing still on dummy data is the **dashboard**: its tiles, buys-per-day
chart and cards-bought leaderboard read the read-only seed carts, customers and
staff in `shared/data/store.jsx` (see `DataProvider`), until real dashboard
endpoints exist. Nothing there is edited at runtime, and a smoke test
(`dashboard.test.jsx`) guards that it keeps rendering.

`store.jsx` also holds the pure money helpers the cart pages share
(`lineTotal`, `distributeTotal`, `payoutFor`, `isMoneyAmount`) and the name
formatters; `catalog.js` holds the card helpers (`priceFor`, `money`,
`conditionLabel`, `priceGrid`).

Shapes the models do not pin down, which the client assumes:

- **Prices.** `sellPrice`, `buyPrice`, and `marketPrice` are bare JSONB
  columns. `buyPrice` is read as `buyPrice[printing][condition]` and is not
  populated yet. `marketPrice` is `marketPrice[printing] = { market, low }`:
  one number per printing, not per condition, and the adapter reads `market`
  as the **Near Mint** price. `priceFor()` in `catalog.js` is the only place
  the per-condition lookup lives. While `buyPrice` is empty, offers come from
  the default rule (see "Suggested offers versus stored buy prices").
- **Printings.** `Card` (a Shopify product) has no `printing` column. A card's
  printings are the keys of its `marketPrice` JSONB -- `{ "Foil": { "market",
  "low" } }` -- which CardPopulation copies from the product's `custom.pricing`
  metafield, so the names (`Foil`, `Normal`) come from the pricing data. The
  card adapter turns each key into one printing of a single search result.
  `CartItem` is different: it **does** have a `printing` column, where a cart
  line stores the printing it was added at, by name. A card whose `marketPrice`
  is `{}` has no printing data; the adapter shows it as `Normal`, an unverified
  placeholder.
- **On-hand counts.** No stock column exists anywhere (real counts belong to
  Shopify inventory), so the grid shows none.

### Card images

Scans come from the TCGPlayer CDN, keyed on the `tcgProductId` the `Card`
model already carries -- so no image column is needed:

```
https://tcgplayer-cdn.tcgplayer.com/product/{tcgProductId}_in_1000x1000.jpg
```

`CardImage` falls back to a generated SVG placeholder when a scan fails to
load: a card with no `tcgProductId`, an id the CDN doesn't know, or the CDN
being unreachable all show the placeholder instead of a broken image.

One size is fetched for both the thumbnail and the hover preview. If the CDN
publishes smaller variants, the thumbnail should use one rather than scaling
a 1000px image down to 34px.

## Auth

Sign-in is real: `POST /api/auth/login` runs the Passport local strategy
against Postgres (bcrypt-compared), and the session rides in a cookie.
`client/src/features/auth/AuthContext.jsx` is the only file that talks to the auth
endpoints -- it calls `GET /api/auth/me` on load, `POST /api/auth/login`, and
`POST /api/auth/logout`. Nothing else in the client reads auth state directly.

The API and the app are same-origin -- Vite proxies `/api` to Express in dev,
Express serves `client/dist` in prod -- so `fetch` sends the session cookie
with no CORS or `credentials` setup.

Credentials are **email + password**, not username: the local strategy is
configured with `usernameField: 'email'` in `server/config/passport.js`.

Accounts are provisioned directly in the `users` table -- insert a row with a
bcrypt `passwordHash`. That's deliberate: buyers are staff, not self-service
signups, so there is no registration route and none is planned.

The API is guarded server-side. `server/routes/index.js` mounts the auth router
first, then `requireAuth` -- so every router mounted *below* that line requires
a session and answers an anonymous caller with 401.

`/api/auth/login` and `/api/auth/logout` stay public by necessity: you need to
be able to sign in, and signing out with an already-dead session should still
succeed rather than error.

## Adding an endpoint

Create `server/routes/<thing>.js`, add its handlers in `server/controllers/`,
then mount the router in `server/routes/index.js` **below the `requireAuth`
line**. Routers mounted there are guarded by default; a new one only reaches an
anonymous caller if someone deliberately moves it above the guard.

## Known gaps

- **Sessions are in-memory.** `express-session` uses its default MemoryStore,
  so every server restart signs everyone out, and it leaks memory under real
  use. `connect-pg-simple` over the existing Postgres connection is the fix.
- **No migrations.** `sync({ alter: true })` is opt-in (`DB_SYNC=true`), but
  running it repeatedly adds a duplicate unique index per `unique: true`
  column on every run (the shared dev database has 61 on `users` and 47 on
  `customers`). Create production tables once, or adopt migrations, before
  deploying.
- **Printings come from pricing data, and some cards have none.** `Card` has
  no `printing` column (a cart line does: `CartItem.printing`). A card's
  printings are the keys of its `marketPrice`, so a card whose `marketPrice`
  is `{}` has no printing information, and the app lists it as `Normal` and
  offers $0. Whether that is the right placeholder is open; see
  "Printings" above.
- **Sync can't build the whole schema.** `sequelize.sync` does not create the
  `transactions` CHECK constraints and cannot migrate an existing database to
  the split-payment columns; see
  [`server/db/manual/`](server/db/manual/README.md).
- **Half-cent bonuses round inconsistently.** The bonus is the credit times
  1.15 in floating point, rounded to the cent. When it lands on exactly half a
  cent it rounds up or down depending on float noise: $42.50 of credit gives a
  $6.37 bonus, while $0.10 gives $0.02 (both are half a cent; about 2.4% of
  credit amounts are affected, by one cent). This is the original behavior and
  is unchanged. Rounding half up consistently would be a small change in
  `payoutFor()`, but it is a business decision.
- **A transaction's total is not tied to the cart's items, by design.** The
  frontend's negotiated total is final, so nothing compares it with the saved
  lines.
- **No Shopify customer sync yet.** Customers created in BuyCenter have
  `shopifyCustomerId: null` until a sync creates them in Shopify, and
  customers created in Shopify do not reach BuyCenter yet.
- **Duplicate customer check is not race-proof.** `POST /api/customers`
  checks for an existing email or phone, then inserts; two simultaneous
  requests for the same person could both pass.
- **US and Canadian phone numbers only.** International numbers are
  rejected until there is a need for them.
- **No customers page.** Customers can be created inline when opening a cart,
  but there is nowhere to list, search, or edit them afterwards. The
  dashboard's Customers tile lands on the cart list.
- **jsdom is pinned to v26.** v30 pulls undici 8, which calls a zlib API
  that does not exist before Node 22.15; the test worker crashes on 22.14.
  Unpin once everyone is on a newer Node.
- **Dead npm scripts.** `db:sync`, `db:sync:alter`, `db:sync:force`, and
  `db:users` point at `server/db/sync.js` and `server/db/showUsers.js`, neither
  of which exists.
