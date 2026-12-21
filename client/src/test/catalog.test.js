import { describe, expect, it } from 'vitest'
import {
  CONDITIONS,
  conditionLabel,
  defaultCondition,
  gameFor,
  imageFor,
  isGraded,
  placeholderFor,
  priceFor,
  priceGrid,
  setFor,
  stockFor,
  tcgProductIdFor,
} from '@/shared/data/catalog.js'

// Catalog-shaped cards, as cardAdapter.js produces them from GET /api/cards.
const normal = {
  source: 'api',
  shopifyProductId: '123',
  name: 'Ahri',
  collectorNumber: 'SP3/006',
  printing: 'Normal',
  gradingId: null,
  tcgProductId: 705996,
  setId: 1,
  set: { id: 1, name: 'Origins' },
  game: { id: 89, name: 'Riftbound' },
  buyPrice: { NM: 1.5, LP: 1 },
  marketPrice: { NM: 3, LP: null },
}
const foil = { ...normal, printing: 'Foil', buyPrice: null }
// Graded cards are not served yet, but the grid and conditions still have to
// handle the shape that graded support will bring.
const slab = { ...normal, gradingId: 'PSA-1', buyPrice: { GRADED: 120 } }

describe('price lookups', () => {
  it('reads a price by condition', () => {
    expect(priceFor(normal, 'buyPrice', 'LP')).toBe(1)
  })

  it('defaults to Near Mint, or GRADED for a slab', () => {
    expect(defaultCondition(normal)).toBe('NM')
    expect(defaultCondition(slab)).toBe('GRADED')
    expect(priceFor(normal, 'buyPrice')).toBe(1.5)
    expect(priceFor(slab, 'buyPrice')).toBe(120)
  })

  it('returns null, not 0, for a price that is missing', () => {
    expect(priceFor(foil, 'buyPrice', 'NM')).toBeNull()
    expect(priceFor(normal, 'marketPrice', 'LP')).toBeNull()
    expect(priceFor(normal, 'sellPrice', 'NM')).toBeNull()
  })

  it('lists the conditions best first and labels them', () => {
    expect(CONDITIONS.map((c) => c.code)).toEqual(['NM', 'LP', 'MP', 'HP', 'DMG'])
    expect(conditionLabel('LP')).toBe('Lightly Played')
    expect(conditionLabel('GRADED')).toBe('Graded')
  })
})

describe('price grid', () => {
  it('has a row per printing it is given and a cell per condition', () => {
    const { conditions, rows } = priceGrid(normal, [normal, foil])
    expect(conditions).toHaveLength(5)
    expect(rows.map((r) => r.card.printing)).toEqual(['Normal', 'Foil'])
    expect(rows.every((r) => r.cells.length === 5)).toBe(true)
  })

  it('falls back to the card itself when no printings are given', () => {
    expect(priceGrid(normal).rows).toHaveLength(1)
  })

  it('carries each printing\'s own buy price', () => {
    const { rows } = priceGrid(normal, [normal, foil])
    expect(rows[0].cells[0].price).toBe(1.5)
    expect(rows[1].cells[0].price).toBeNull()
  })

  it('collapses a graded card to a single cell', () => {
    const { conditions, rows } = priceGrid(slab)
    expect(isGraded(slab)).toBe(true)
    expect(rows).toHaveLength(1)
    expect(conditions).toHaveLength(1)
    expect(rows[0].cells[0]).toMatchObject({ condition: 'GRADED', price: 120 })
  })
})

describe('API cards', () => {
  it('reads set and game off the card', () => {
    expect(setFor(normal)).toEqual({ id: 1, name: 'Origins' })
    expect(gameFor(normal)).toEqual({ id: 89, name: 'Riftbound' })
  })

  it('has no set or game when the card carries none', () => {
    expect(setFor({ name: 'x' })).toBeNull()
    expect(gameFor({ name: 'x' })).toBeNull()
  })

  it('reports stock as unknown rather than zero', () => {
    expect(stockFor(normal, 'NM')).toBeNull()
    expect(priceGrid(normal).rows[0].cells.every((c) => c.stock === null)).toBe(true)
  })
})

describe('card images', () => {
  it('keys a card on its TCGPlayer product id', () => {
    expect(tcgProductIdFor(normal)).toBe(705996)
    expect(imageFor(normal)).toContain('705996')
  })

  it('falls back to a self-contained placeholder with no product id', () => {
    const bare = { ...normal, tcgProductId: null }
    expect(tcgProductIdFor(bare)).toBeNull()
    expect(imageFor(bare)).toBe(placeholderFor(bare))
    expect(placeholderFor(bare).startsWith('data:image/svg+xml,')).toBe(true)
    expect(placeholderFor(bare)).not.toContain('<')
  })
})
