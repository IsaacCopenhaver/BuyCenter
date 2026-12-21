import { groupFromApiCard } from '@/shared/data/cardAdapter.js'

const ahri = {
  shopifyProductId: '8042701520986',
  setId: 24698,
  name: 'Ahri, Inquisitive',
  collectorNumber: 'SP3/006',
  rarity: 'Epic',
  tcgProductId: 705996,
  buyPrice: null,
  marketPrice: { Foil: { low: 369.94, market: 415.19 }, Normal: { low: 1, market: 2.5 } },
  CardSet: { id: 24698, name: 'Vendetta', Game: { id: 89, name: 'Riftbound' } },
}

describe('groupFromApiCard', () => {
  it('makes one printing per marketPrice key, Normal first, all sharing the product id', () => {
    const group = groupFromApiCard(ahri)
    expect(group.printings.map((p) => p.printing)).toEqual(['Normal', 'Foil'])
    expect(group.matched.printing).toBe('Normal')
    expect(new Set(group.printings.map((p) => p.shopifyProductId))).toEqual(
      new Set(['8042701520986']),
    )
  })

  it('carries set and game names and a null buy price', () => {
    const foil = groupFromApiCard(ahri).printings[1]
    expect(foil.set.name).toBe('Vendetta')
    expect(foil.game.name).toBe('Riftbound')
    expect(foil.buyPrice).toBeNull()
  })

  it('fills the market price for Near Mint only', () => {
    const foil = groupFromApiCard(ahri).printings[1]
    expect(foil.marketPrice.NM).toBe(415.19)
    expect(foil.marketPrice.LP).toBeNull()
    expect(foil.marketPrice.DMG).toBeNull()
  })

  it('still renders one row for a card with no pricing', () => {
    const group = groupFromApiCard({ ...ahri, marketPrice: null })
    expect(group.printings).toHaveLength(1)
    expect(group.printings[0].marketPrice).toBeNull()
  })
})
