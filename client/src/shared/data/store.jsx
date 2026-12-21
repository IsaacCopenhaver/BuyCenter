import { createContext, useContext } from 'react'

// Dummy carts, customers and staff for the DASHBOARD ONLY.
//
// The cart pages, the cart list and the new-cart page all run on the real API
// now (see features/carts/useCart.js and friends). The dashboard's counts,
// buys-per-day chart and leaderboard are out of scope for the integration, so
// they still read this read-only seed data until real dashboard endpoints
// exist. Nothing here is edited at runtime.
//
// What else lives here: the money helpers shared by the cart pages
// (lineTotal, distributeTotal, payoutFor, ...) and the name formatters.

const DataContext = createContext(null)

// server/models/Cart.js -- status is a bare STRING, so these two values are a
// convention, not a constraint. The dashboard's tiles already link with
// ?status=in_progress and ?status=completed, so they have to match those.
export const IN_PROGRESS = 'in_progress'
export const COMPLETED = 'completed'

// The two ways a buy can be paid, and the only two there will be (confirmed
// with Isaac). A buy can use both at once. `value` keys the allocation
// object on this side; `field` is the matching column on a transaction.
export const PAYMENT_TYPES = [
  { value: 'bank_transfer', label: 'Bank transfer', field: 'bankTransferAmount' },
  { value: 'store_credit', label: 'Store credit', field: 'storeCreditAmount' },
]

const SEED_CUSTOMERS = [
  {
    id: 1,
    shopifyCustomerId: 'gid://shopify/Customer/551001',
    firstName: 'Dana',
    lastName: 'Whitfield',
    phoneNumber: '555-0142',
    email: 'dana.whitfield@example.com',
  },
  {
    id: 2,
    shopifyCustomerId: 'gid://shopify/Customer/551002',
    firstName: 'Marcus',
    lastName: 'Reyes',
    phoneNumber: '555-0177',
    email: 'm.reyes@example.com',
  },
  {
    id: 3,
    shopifyCustomerId: 'gid://shopify/Customer/551003',
    firstName: 'Priya',
    lastName: 'Nandakumar',
    phoneNumber: null,
    email: 'priya.n@example.com',
  },
  {
    id: 4,
    shopifyCustomerId: 'gid://shopify/Customer/551004',
    firstName: 'Tom',
    lastName: 'Alvarez',
    phoneNumber: '555-0190',
    email: null,
  },
]

// Staff who can be assigned to a cart. The signed-in user is merged into this
// list at render time, so whoever is logged in is always assignable even
// though this dummy list can't know their id.
const SEED_STAFF = [
  { id: 2, firstName: 'Bryan', lastName: 'Kennedy', email: 'bryan@laytongaming.com' },
  { id: 3, firstName: 'Houston', lastName: 'Thomas', email: 'houston@laytongaming.com' },
  { id: 4, firstName: 'Liam', lastName: 'Culhane', email: 'liam@laytongaming.com' },
  { id: 5, firstName: 'John', lastName: 'Fortnite', email: 'john@laytongaming.com' },
]

const SEED_CARTS = [
  {
    id: 1,
    customerId: 1,
    status: IN_PROGRESS,
    buyerIds: [2],
    createdAt: '2026-10-19T14:10:00Z',
    transaction: null,
    items: [
      {
        id: 1,
        cardId: 'gid://shopify/Product/8841001',
        quantity: 1,
        condition: 'LP',
        offerPrice: 205,
      },
      {
        id: 2,
        cardId: 'gid://shopify/Product/8841004',
        quantity: 4,
        condition: 'NM',
        offerPrice: 9,
      },
    ],
  },
  {
    id: 2,
    customerId: 3,
    status: IN_PROGRESS,
    buyerIds: [3, 4],
    createdAt: '2026-10-19T15:02:00Z',
    transaction: null,
    items: [
      {
        id: 3,
        cardId: 'gid://shopify/Product/8843003',
        quantity: 1,
        condition: 'GRADED',
        offerPrice: 780,
      },
    ],
  },
  {
    id: 3,
    customerId: 2,
    status: COMPLETED,
    buyerIds: [2, 3],
    createdAt: '2026-10-18T11:30:00Z',
    transaction: {
      id: 1,
      bankTransferAmount: 0,
      storeCreditAmount: 117,
      totalPrice: 117,
      payoutAmount: 134.55,
      completedById: 3,
      completedAt: '2026-10-18T12:05:00Z',
    },
    items: [
      {
        id: 4,
        cardId: 'gid://shopify/Product/8841005',
        quantity: 2,
        condition: 'NM',
        offerPrice: 34,
      },
      {
        id: 5,
        cardId: 'gid://shopify/Product/8842003',
        quantity: 1,
        condition: 'LP',
        offerPrice: 9.6,
      },
      {
        id: 6,
        cardId: 'gid://shopify/Product/8842005',
        quantity: 12,
        condition: 'NM',
        offerPrice: 3.1,
      },
    ],
  },
]

// Both totals go through cents and back. Multiplying dollars directly makes
// 3 x $2.45 come out as 7.350000000000001, and summing those across a cart
// compounds it -- money arithmetic has no business carrying that.
export function lineTotal(item) {
  return Math.round(item.quantity * item.offerPrice * 100) / 100
}

// Offers are DECIMAL(10,2) on CartItem, so a cent is the smallest unit there
// is. Distribution happens in integer cents and converts back at the end --
// splitting a total in floating-point dollars drifts, and the lines have to
// add back up to exactly the number the buyer typed.
const toCents = (n) => Math.round(n * 100)
const toDollars = (n) => n / 100

/**
 * Re-price a cart to hit `targetTotal`, **weighted by what each line is
 * already worth**. A $5 card, a $10 card and a $5 card retotalled to $25
 * take 25% / 50% / 25% of the change, landing at $6.25 / $12.50 / $6.25.
 *
 * In other words every offer is scaled by the same factor, which keeps the
 * relative value of the cards intact. An even split would quietly destroy
 * that: +$5 spread evenly over those three cards pays $6.67 for a $5 common
 * and $11.67 for a card worth twice as much.
 *
 * Pure: returns the new per-card offers rather than touching the cart, so it
 * can be used for a preview as readily as for the write.
 *
 * Two wrinkles:
 *
 *  - **Cents do not divide evenly.** Each offer is floored, then the
 *    remainder goes out one cent at a time, biggest fractional part first,
 *    so the lines that were closest to rounding up are the ones that do.
 *  - **A cart already at zero has no weights to scale.** Nothing is worth
 *    anything relative to anything else, so that one case falls back to an
 *    even split per card.
 *
 * Exactness is not always reachable: a single line of 3 cards can only make
 * totals that are multiples of 3 cents. `exact` reports whether the target
 * was actually hit, so the caller can say so rather than quietly rounding.
 */
export function distributeTotal(items, targetTotal) {
  const target = Math.max(0, toCents(targetTotal))
  if (items.length === 0) return { offers: [], achieved: 0, exact: target === 0 }

  const qty = items.map((i) => i.quantity)
  const current = items.reduce((sum, i) => sum + toCents(i.offerPrice) * i.quantity, 0)

  // Floor first, then hand out the shortfall -- flooring can only undershoot,
  // so the remainder is always non-negative and no offer can go below zero.
  const exactUnits = items.map((item) =>
    current === 0
      ? target / qty.reduce((n, q) => n + q, 0)
      : (toCents(item.offerPrice) * target) / current,
  )
  const units = exactUnits.map((u) => Math.floor(u))
  const totalOf = () => units.reduce((sum, unit, i) => sum + unit * qty[i], 0)

  // Lines that were closest to rounding up get the spare cents. Bumping a
  // line by one cent moves the total by its quantity, so a line can only
  // take a cent when its quantity still fits in what is left.
  const byFraction = units
    .map((_, i) => i)
    .sort((a, b) => exactUnits[b] - units[b] - (exactUnits[a] - units[a]))

  let moved = true
  while (moved) {
    const left = target - totalOf()
    if (left <= 0) break
    moved = false
    for (const i of byFraction) {
      if (qty[i] > target - totalOf()) continue
      units[i] += 1
      moved = true
      if (totalOf() === target) break
    }
  }

  const achieved = totalOf()
  return { offers: units.map(toDollars), achieved: toDollars(achieved), exact: achieved === target }
}

// Store credit is worth more to the shop than cash is, so the customer is
// offered more of it. Applied to the credit portion only: the cart total is
// the cash value, and whatever slice of it they take as credit is grossed up.
export const STORE_CREDIT_BONUS = 0.15

/**
 * Turn an allocation of the cart's cash value into what is actually handed
 * over. `allocation` is { bank_transfer, store_credit } in cash-value dollars.
 *
 * Only the store-credit portion is grossed up -- $60 of cash value taken as
 * credit becomes $69 of credit. This is the one place the payout is worked
 * out: the page shows it and sends it, and the server stores what it is sent.
 *
 * Sums are in whole cents. The credit value is deliberately rounded the way
 * the original code did it (the credit times 1.15 in floating point, then to
 * the cent), so results are unchanged. That rounds a half cent inconsistently
 * ($42.50 of credit gives a $6.37 bonus, not $6.38); see "Known gaps" in the
 * README.
 */
export function payoutFor(allocation) {
  const bank = Number(allocation.bank_transfer) || 0
  const credit = Number(allocation.store_credit) || 0
  const bankCents = toCents(bank)
  const creditCents = toCents(credit)
  const creditValueCents = toCents(credit * (1 + STORE_CREDIT_BONUS))
  const bonusCents = creditValueCents - creditCents

  return {
    bank: toDollars(bankCents),
    credit: toDollars(creditCents),
    creditValue: toDollars(creditValueCents),
    bonus: toDollars(bonusCents),
    allocated: toDollars(bankCents + creditCents),
    handedOver: toDollars(bankCents + creditValueCents),
  }
}

// True when a typed amount is something the server will accept: a
// non-negative number with at most 2 decimals. Empty counts as 0.
export function isMoneyAmount(text) {
  if (text === '' || text == null) return true
  const n = Number(text)
  return Number.isFinite(n) && n >= 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6
}

export function cartTotal(cart) {
  const cents = cart.items.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.offerPrice * 100),
    0,
  )
  return cents / 100
}

// Individual cards, not lines -- the dashboard leaderboard counts the same
// way, so a 12-card line counts as 12.
export function cartCardCount(cart) {
  return cart.items.reduce((sum, item) => sum + item.quantity, 0)
}

const SEED_DATA = { carts: SEED_CARTS, customers: SEED_CUSTOMERS, staff: SEED_STAFF }

export function DataProvider({ children }) {
  return <DataContext.Provider value={SEED_DATA}>{children}</DataContext.Provider>
}

export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside <DataProvider>')
  return ctx
}

export function customerName(customer) {
  if (!customer) return 'Unknown customer'
  return [customer.firstName, customer.lastName].filter(Boolean).join(' ')
}

export function staffName(person) {
  if (!person) return 'Unknown'
  return [person.firstName, person.lastName].filter(Boolean).join(' ') || person.email
}
