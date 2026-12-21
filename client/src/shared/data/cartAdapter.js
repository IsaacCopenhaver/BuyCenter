import { groupFromApiCard } from './cardAdapter.js'

// Turns GET /api/carts responses into the shapes the cart pages render.
// DECIMAL columns arrive as strings and money maths needs numbers; the API's
// buyers are user objects, so the ids the pages compare against are derived.

export function cartItemFromApi(item) {
  const { printings } = groupFromApiCard(item.Card)
  // The line stores the printing by name. A printing the card no longer lists
  // still has to render, so it falls back to a copy of the first one.
  const card =
    printings.find((p) => p.printing === item.printing) ?? { ...printings[0], printing: item.printing }

  return {
    id: item.id,
    cardId: item.cardId,
    printing: item.printing,
    condition: item.condition,
    quantity: item.quantity,
    offerPrice: Number(item.offerPrice),
    card,
    printings,
  }
}

// The schema holds one paymentType per transaction, so `allocation` is that
// one method carrying the whole total. A split payment will need its own
// storage; until then this is the only thing a stored transaction can say.
export function transactionFromApi(transaction) {
  if (!transaction) return null

  const totalPrice = Number(transaction.totalPrice)

  return {
    id: transaction.id,
    totalPrice,
    payoutAmount: Number(transaction.payoutAmount),
    paymentType: transaction.paymentType,
    completedAt: transaction.completedAt,
    completedById: transaction.completedById,
    completedBy: transaction.completedBy ?? null,
    allocation: { [transaction.paymentType]: totalPrice },
  }
}

export function cartFromApi(cart) {
  return {
    id: cart.id,
    status: cart.status,
    customerId: cart.customerId,
    customer: cart.customer ?? null,
    createdAt: cart.createdAt,
    buyers: cart.buyers,
    buyerIds: cart.buyers.map((buyer) => buyer.id),
    items: cart.items.map(cartItemFromApi),
    transaction: transactionFromApi(cart.transaction),
  }
}

// One row of GET /api/carts: no items, but the server has already counted
// them and added them up.
export function cartSummaryFromApi(cart) {
  return {
    id: cart.id,
    status: cart.status,
    customerId: cart.customerId,
    customer: cart.customer ?? null,
    createdAt: cart.createdAt,
    buyers: cart.buyers,
    buyerIds: cart.buyers.map((buyer) => buyer.id),
    cardCount: cart.cardCount,
    total: Number(cart.total),
  }
}
