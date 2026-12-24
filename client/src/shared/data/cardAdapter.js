import { CONDITIONS } from './catalog.js'

// Turns one GET /api/cards row into the search-result group the UI renders:
// one entry per printing, each shaped like a catalog card.
export function groupFromApiCard(apiCard) {
  // Printing names come from the pricing data, not a card column: they are the
  // keys of marketPrice, e.g. { Foil: { market, low } }.
  const names = Object.keys(apiCard.marketPrice ?? {})
  // JSONB doesn't keep key order, so put Normal first as the default printing.
  names.sort((a, b) => (a === 'Normal' ? -1 : b === 'Normal' ? 1 : a.localeCompare(b)))
  // With no pricing data there are no printings. 'Normal' is an unverified
  // placeholder so the card can still be shown and added.
  if (names.length === 0) names.push('Normal')

  const printings = names.map((printing) => {
    const market = apiCard.marketPrice?.[printing]?.market
    return {
      source: 'api',
      shopifyProductId: apiCard.shopifyProductId,
      name: apiCard.name,
      collectorNumber: apiCard.collectorNumber,
      rarity: apiCard.rarity,
      tcgProductId: apiCard.tcgProductId,
      setId: apiCard.setId,
      set: apiCard.CardSet ? { id: apiCard.CardSet.id, name: apiCard.CardSet.name } : null,
      game: apiCard.CardSet?.Game ?? null,
      gradingId: null,
      printing,
      // buyPrice[printing][condition]; null until buy prices are populated.
      buyPrice: apiCard.buyPrice?.[printing] ?? null,
      // The pricing data has one { market, low } per printing, and `market` is
      // the Near Mint price, so only NM is filled in.
      marketPrice:
        typeof market === 'number'
          ? Object.fromEntries(CONDITIONS.map((c) => [c.code, c.code === 'NM' ? market : null]))
          : null,
    }
  })

  return { key: apiCard.shopifyProductId, matched: printings[0], printings }
}
