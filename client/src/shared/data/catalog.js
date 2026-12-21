// Display helpers for cards, as the UI sees them after cardAdapter.js has
// turned GET /api/cards rows into catalog-shaped objects.
//
// One shape the model does NOT pin down:
//
//  sellPrice, buyPrice, and marketPrice are bare JSONB columns. The
//  assumption is a map keyed by condition code, because a raw card's buy
//  price genuinely differs by condition (market price only has Near Mint, per
//  Isaac). A graded card has exactly one price, stored under the GRADED key.
//  `priceFor` is the only place that assumption lives.

// Order matters: this is the order the condition picker lists them in, best
// first. GRADED is not a user-selectable condition -- it's the key a graded
// card's single price lives under.
export const CONDITIONS = [
  { code: 'NM', label: 'Near Mint' },
  { code: 'LP', label: 'Lightly Played' },
  { code: 'MP', label: 'Moderately Played' },
  { code: 'HP', label: 'Heavily Played' },
  { code: 'DMG', label: 'Damaged' },
]

export const GRADED = 'GRADED'

// Graded cards are not served by the API yet (roadmap 5.5/5.7), so nothing
// the adapter produces is graded today. The graded branches in the UI wait
// for that work.
export function isGraded(card) {
  return card.gradingId != null
}

export function setFor(card) {
  return card.set ?? null
}

export function gameFor(card) {
  return card.game ?? null
}

// The condition a card is priced at by default: graded cards have exactly one
// price and no condition to choose.
export function defaultCondition(card) {
  return isGraded(card) ? GRADED : 'NM'
}

// Single accessor for every price lookup, so the JSONB shape assumption lives
// in one place. Returns null rather than 0 when a price is missing -- a card
// we have no buy price for is not a card we will pay nothing for.
export function priceFor(card, kind, condition) {
  const prices = card[kind]
  if (!prices) return null
  const value = prices[condition ?? defaultCondition(card)]
  return typeof value === 'number' ? value : null
}

export function conditionLabel(code) {
  if (code === GRADED) return 'Graded'
  return CONDITIONS.find((c) => c.code === code)?.label ?? code
}

export function money(n) {
  if (n == null) return '—'
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })
}

// How a graded card is described in one line ("PSA 10"). There is no graded
// data to describe yet, so this has nothing to say until graded support lands.
export function gradeLabel() {
  return null
}

// Scans are keyed on the TCGPlayer product id, which Card already carries.
// No image column is needed -- the id is the image.
const TCG_IMAGE = (productId) =>
  `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_in_1000x1000.jpg`

/**
 * The TCGPlayer product id whose scan represents this card, or null when the
 * card has none.
 */
export function tcgProductIdFor(card) {
  return card.tcgProductId ?? null
}

/**
 * Real card art from the TCGPlayer CDN, falling back to a generated
 * placeholder when there is no product id to key it on.
 *
 * Callers should still handle a load failure -- `placeholderFor` is exported
 * for exactly that.
 */
export function imageFor(card) {
  const productId = tcgProductIdFor(card)
  return productId == null ? placeholderFor(card) : TCG_IMAGE(productId)
}

/**
 * Generated stand-in art, as an inline SVG data URI.
 *
 * Used when a card has no product id, and as the fallback when a real scan
 * fails to load. Being a data URI it never 404s itself, so the fallback can
 * never fail in turn.
 */
export function placeholderFor(card) {
  const initial = (card.name[0] ?? '?').toUpperCase()
  const set = setFor(card)?.name ?? ''
  // Big initial so a 40px thumbnail is still distinguishable; the text below
  // only resolves at preview size, which is the point of the preview.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 336" role="img">
<rect width="240" height="336" rx="14" fill="#777"/>
<rect x="10" y="10" width="220" height="316" rx="9" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2"/>
<rect x="22" y="54" width="196" height="150" rx="6" fill="rgba(0,0,0,.18)"/>
<text x="120" y="155" font-family="system-ui,sans-serif" font-size="92" font-weight="700" fill="rgba(255,255,255,.85)" text-anchor="middle">${initial}</text>
<text x="120" y="240" font-family="system-ui,sans-serif" font-size="15" font-weight="600" fill="#fff" text-anchor="middle">${escapeXml(trim(card.name, 22))}</text>
<text x="120" y="263" font-family="system-ui,sans-serif" font-size="12" fill="rgba(255,255,255,.8)" text-anchor="middle">${escapeXml(trim(set, 26))}</text>
<text x="120" y="286" font-family="system-ui,sans-serif" font-size="12" fill="rgba(255,255,255,.8)" text-anchor="middle">${escapeXml(trim(card.printing, 26))}</text>
<text x="120" y="310" font-family="system-ui,sans-serif" font-size="11" fill="rgba(255,255,255,.65)" text-anchor="middle">${escapeXml(card.collectorNumber ?? '')}</text>
</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function trim(text, max) {
  if (!text) return ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function escapeXml(text) {
  return String(text).replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch])
}

/**
 * On-hand count for one printing at one condition, or null.
 *
 * There is no inventory data anywhere yet -- real counts belong to Shopify
 * inventory -- so this is always null, meaning "unknown", never 0. The UI
 * already leaves the count out when it is null.
 */
export function stockFor() {
  return null
}

/**
 * Buy prices as printings down, conditions across -- the grid a buyer scans
 * to find the row and column the card in their hand actually sits in.
 *
 * `printings` is every printing of the card (they come grouped from the
 * search result). Graded cards collapse to one cell, because the slab fixes
 * both axes.
 */
export function priceGrid(card, printings = [card]) {
  const conditions = isGraded(card) ? [{ code: GRADED, label: conditionLabel(GRADED) }] : CONDITIONS

  return {
    conditions,
    rows: printings.map((printing) => ({
      card: printing,
      cells: conditions.map((c) => ({
        condition: c.code,
        price: priceFor(printing, 'buyPrice', c.code),
        stock: stockFor(printing, c.code),
      })),
    })),
  }
}
