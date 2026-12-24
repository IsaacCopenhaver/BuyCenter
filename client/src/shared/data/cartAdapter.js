import { groupFromApiCard } from './cardAdapter.js'

// Turns GET /api/carts responses into the shapes the cart pages render.
// DECIMAL columns arrive as strings and money maths needs numbers; the API's
// buyers are user objects, so the ids the pages compare against are derived.

export function cartItemFromApi(item) {
  const { printings } = groupFromApiCard(item.Card)
  // The line stores the printing by name. A printing the card no longer lists
  // still has to render, so it falls back to a copy of the first one.
  const card = printings.find((p) => p.printing === item.printing) ?? {
    ...printings[0],
    printing: item.printing,
  }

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

// A stored transaction says how the buy was paid (a bank transfer amount and a
// store credit amount, either of which may be 0) and what was handed over.
// `payoutAmount` is stored, not recomputed here, so changing the bonus rate
// later cannot rewrite what an old buy paid out.
export function transactionFromApi(transaction) {
  if (!transaction) return null

  const totalPrice = Number(transaction.totalPrice)
  const payoutAmount = Number(transaction.payoutAmount)

  return {
    id: transaction.id,
    totalPrice,
    bankTransferAmount: Number(transaction.bankTransferAmount),
    storeCreditAmount: Number(transaction.storeCreditAmount),
    payoutAmount,
    // The store-credit bonus, in cents so the subtraction stays exact.
    bonus: (Math.round(payoutAmount * 100) - Math.round(totalPrice * 100)) / 100,
    completedAt: transaction.completedAt,
    completedById: transaction.completedById,
    completedBy: transaction.completedBy ?? null,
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
