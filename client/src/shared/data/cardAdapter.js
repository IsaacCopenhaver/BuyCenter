import { CONDITIONS } from './catalog.js'

// Turns one GET /api/cards row into the search-result group the UI renders:
// one entry per printing, each shaped like a catalog card.
export function groupFromApiCard(apiCard) {
  const names = Object.keys(apiCard.marketPrice ?? {})
  // JSONB doesn't keep key order, so put Normal first as the default printing.
  names.sort((a, b) => (a === 'Normal' ? -1 : b === 'Normal' ? 1 : a.localeCompare(b)))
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
      // Agreed shape is buyPrice[printing][condition]; null until CardPopulation fills it.
      buyPrice: apiCard.buyPrice?.[printing] ?? null,
      // The pricing metafield is one number per printing and it is a Near Mint
      // price, so only NM is filled in. The other conditions are "based
      // around" it, not equal to it (Isaac, Dec 17), and stay empty until a
      // rule for them exists.
      marketPrice:
        typeof market === 'number'
          ? Object.fromEntries(CONDITIONS.map((c) => [c.code, c.code === 'NM' ? market : null]))
          : null,
    }
  })

  return { key: apiCard.shopifyProductId, matched: printings[0], printings }
}
