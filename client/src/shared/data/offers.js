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
  const buy = priceFor(card, 'buyPrice', condition)
  if (buy != null && buy > 0) return buy

  if (condition !== NEAR_MINT) return 0

  const market = priceFor(card, 'marketPrice', condition)
  return market == null ? null : Math.round(market * DEFAULT_OFFER_RATE * 100) / 100
}

// What a new line is added at. A line has to carry an offer, so with no
// suggestion it starts at 0 for the buyer to fill in.
export function startingOffer(card, condition) {
  return suggestedOffer(card, condition) ?? 0
}
