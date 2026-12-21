import { priceFor } from './catalog.js'

// Isaac (Dec 17): when a card has no buyPrice, the default offer is half the
// market price. The market price only exists for Near Mint (Dec 17), and
// Isaac's follow-up answer: every other condition defaults to $0.
export const DEFAULT_OFFER_RATE = 0.5
const NEAR_MINT = 'NM'

/**
 * The offer a card is suggested at for a condition, or null when there is
 * nothing to suggest.
 *
 * A stored buyPrice wins -- but a buyPrice of 0 is the same as none at all
 * ("uninitialized", per Isaac), so it falls through to the defaults:
 *
 *  - Near Mint: half the market price (null if the card has no market price).
 *  - Every other condition: $0.
 */
export function suggestedOffer(card, condition) {
  return offerFor(card, condition).amount
}

/**
 * The same rule, labelled: `amount` is what a card is offered at, and
 * `suggested` says whether that came from the default rule rather than from a
 * stored buy price. The search rows and the price grid use it to tell a price
 * the shop has set apart from one the app worked out.
 */
export function offerFor(card, condition) {
  const buy = priceFor(card, 'buyPrice', condition)
  if (buy != null && buy > 0) return { amount: buy, suggested: false }

  if (condition !== NEAR_MINT) return { amount: 0, suggested: true }

  const market = priceFor(card, 'marketPrice', condition)
  if (market == null) return { amount: null, suggested: false }
  return { amount: Math.round(market * DEFAULT_OFFER_RATE * 100) / 100, suggested: true }
}

// Why a suggested offer is what it is, for a tooltip.
export function suggestionNote(condition) {
  return condition === NEAR_MINT
    ? 'Suggested offer: half the Near Mint market price. No buy price is stored for this card.'
    : 'Suggested offer: $0 for any condition other than Near Mint. No buy price is stored for this card.'
}

// What a new line is added at. A line has to carry an offer, so with no
// suggestion it starts at 0 for the buyer to fill in.
export function startingOffer(card, condition) {
  return suggestedOffer(card, condition) ?? 0
}
