import {
  DEFAULT_OFFER_RATE,
  offerFor,
  startingOffer,
  suggestedOffer,
} from '@/shared/data/offers.js'
import { groupFromApiCard } from '@/shared/data/cardAdapter.js'

const apiCard = (overrides = {}) => ({
  shopifyProductId: '1',
  name: 'Ahri',
  buyPrice: null,
  marketPrice: { Normal: { market: 2.5 }, Foil: { market: 415.19 } },
  CardSet: { id: 1, name: 'Vendetta', Game: { id: 89, name: 'Riftbound' } },
  ...overrides,
})

const printing = (card, name) => groupFromApiCard(card).printings.find((p) => p.printing === name)

describe('suggestedOffer', () => {
  it('is half the Near Mint market price when there is no buyPrice', () => {
    expect(DEFAULT_OFFER_RATE).toBe(0.5)
    expect(suggestedOffer(printing(apiCard(), 'Normal'), 'NM')).toBe(1.25)
  })

  it('rounds to a whole cent', () => {
    expect(
      suggestedOffer(
        printing(apiCard({ marketPrice: { Normal: { market: 3.33 } } }), 'Normal'),
        'NM',
      ),
    ).toBe(1.67)
  })

  it('defaults every other condition to $0 when there is no buyPrice', () => {
    // Isaac: non-NM defaults to $0, whatever the market price is.
    for (const condition of ['LP', 'MP', 'HP', 'DMG']) {
      expect(suggestedOffer(printing(apiCard(), 'Normal'), condition)).toBe(0)
    }
  })

  it('prefers a stored buyPrice over the market rule', () => {
    const card = apiCard({ buyPrice: { Normal: { NM: 1.9, LP: 1.4 } } })
    expect(suggestedOffer(printing(card, 'Normal'), 'NM')).toBe(1.9)
    expect(suggestedOffer(printing(card, 'Normal'), 'LP')).toBe(1.4)
  })

  it('treats a buyPrice of 0 as not set', () => {
    const card = apiCard({ buyPrice: { Normal: { NM: 0, LP: 0 } } })
    // NM falls back to half the market price; LP to $0.
    expect(suggestedOffer(printing(card, 'Normal'), 'NM')).toBe(1.25)
    expect(suggestedOffer(printing(card, 'Normal'), 'LP')).toBe(0)
  })

  it('still uses a real buyPrice for a non-NM condition', () => {
    const card = apiCard({ buyPrice: { Normal: { MP: 0.8 } } })
    expect(suggestedOffer(printing(card, 'Normal'), 'MP')).toBe(0.8)
  })

  it('suggests nothing for a Near Mint card with no market price', () => {
    expect(suggestedOffer(printing(apiCard({ marketPrice: null }), 'Normal'), 'NM')).toBeNull()
    expect(suggestedOffer(printing(apiCard({ marketPrice: null }), 'Normal'), 'LP')).toBe(0)
  })
})

describe('offerFor', () => {
  it('reports a stored buy price as not suggested', () => {
    const card = printing(apiCard({ buyPrice: { Normal: { NM: 3.1 } } }), 'Normal')
    expect(offerFor(card, 'NM')).toEqual({ amount: 3.1, suggested: false })
  })

  it('reports the default rule as suggested, for Near Mint and for other conditions', () => {
    const card = printing(apiCard(), 'Normal')
    expect(offerFor(card, 'NM')).toEqual({ amount: 1.25, suggested: true })
    expect(offerFor(card, 'LP')).toEqual({ amount: 0, suggested: true })
  })

  it('treats a buyPrice of 0 as uninitialized, so it is suggested', () => {
    const card = printing(apiCard({ buyPrice: { Normal: { NM: 0 } } }), 'Normal')
    expect(offerFor(card, 'NM')).toEqual({ amount: 1.25, suggested: true })
  })

  it('has no amount, and nothing to flag, for a card with neither price', () => {
    const card = printing(apiCard({ marketPrice: null }), 'Normal')
    expect(offerFor(card, 'NM')).toEqual({ amount: null, suggested: false })
  })

  it('agrees with suggestedOffer everywhere', () => {
    const card = printing(apiCard({ buyPrice: { Normal: { LP: 0.8 } } }), 'Normal')
    for (const condition of ['NM', 'LP', 'MP', 'HP', 'DMG']) {
      expect(offerFor(card, condition).amount).toBe(suggestedOffer(card, condition))
    }
  })
})

describe('startingOffer', () => {
  it('falls back to 0 so a line always carries an offer', () => {
    expect(startingOffer(printing(apiCard(), 'Normal'), 'LP')).toBe(0)
    expect(startingOffer(printing(apiCard(), 'Normal'), 'NM')).toBe(1.25)
    expect(startingOffer(printing(apiCard({ marketPrice: null }), 'Normal'), 'NM')).toBe(0)
  })
})
