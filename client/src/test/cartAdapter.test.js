import { cartFromApi, cartItemFromApi, cartSummaryFromApi } from '@/shared/data/cartAdapter.js'

const CARD = {
  shopifyProductId: '1',
  name: 'Ahri',
  buyPrice: null,
  marketPrice: { Normal: { market: 2.5 }, Foil: { market: 10 } },
  CardSet: { id: 1, name: 'Vendetta', Game: { id: 89, name: 'Riftbound' } },
}
const item = (overrides = {}) => ({
  id: 7,
  cardId: '1',
  printing: 'Foil',
  condition: 'NM',
  quantity: 2,
  offerPrice: '5.00',
  Card: CARD,
  ...overrides,
})
const buyers = [
  { id: 2, firstName: 'Bryan', lastName: 'K', email: 'b@x.com' },
  { id: 3, firstName: 'Priya', lastName: 'S', email: 'p@x.com' },
]

describe('cartItemFromApi', () => {
  it('turns the DECIMAL string into a number and joins the printing the line is on', () => {
    const line = cartItemFromApi(item())
    expect(line.offerPrice).toBe(5)
    expect(line.card.printing).toBe('Foil')
    expect(line.card.marketPrice.NM).toBe(10)
    expect(line.printings.map((p) => p.printing)).toEqual(['Normal', 'Foil'])
  })

  it('still renders a line whose printing the card no longer lists', () => {
    const line = cartItemFromApi(item({ printing: 'Promo' }))
    expect(line.card.printing).toBe('Promo')
  })
})

describe('cartFromApi', () => {
  const base = { id: 1, status: 'in_progress', customerId: 4, customer: null, createdAt: 'x', buyers, items: [item()], transaction: null }

  it('derives buyer ids from the buyer objects', () => {
    expect(cartFromApi(base).buyerIds).toEqual([2, 3])
  })

  it('has no transaction until the cart is checked out', () => {
    expect(cartFromApi(base).transaction).toBeNull()
  })

  it('reads a stored transaction as numbers, with the one method carrying the total', () => {
    const cart = cartFromApi({
      ...base,
      status: 'completed',
      transaction: {
        id: 1,
        totalPrice: '42.50',
        payoutAmount: '48.88',
        paymentType: 'store_credit',
        completedAt: 'y',
        completedById: 3,
        completedBy: buyers[1],
      },
    })
    expect(cart.transaction).toMatchObject({
      totalPrice: 42.5,
      payoutAmount: 48.88,
      allocation: { store_credit: 42.5 },
      completedBy: buyers[1],
    })
  })
})

describe('cartSummaryFromApi', () => {
  it('keeps the server-computed count and total as numbers', () => {
    const row = cartSummaryFromApi({
      id: 1,
      status: 'in_progress',
      customerId: 4,
      customer: { id: 4, firstName: 'D', lastName: 'W' },
      createdAt: 'x',
      buyers,
      cardCount: 5,
      total: '236.00',
    })
    expect(row).toMatchObject({ cardCount: 5, total: 236, buyerIds: [2, 3] })
  })
})
