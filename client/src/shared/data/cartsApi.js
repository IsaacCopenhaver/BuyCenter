import { api } from './api.js'

// Cart requests that are not tied to one open cart page: starting a cart,
// creating a customer, deleting a cart. Each returns the server's data and
// throws ApiError (with the server's message) on failure.

export async function createCart({ customerId, buyerIds }) {
  const { cart } = await api('/carts', { method: 'POST', body: { customerId, buyerIds } })
  return cart
}

export async function createCustomer(draft) {
  const { customer } = await api('/customers', { method: 'POST', body: draft })
  return customer
}

// Only an in-progress cart can be deleted; the server answers 409 otherwise.
export async function deleteCart(cartId) {
  await api(`/carts/${cartId}`, { method: 'DELETE' })
}
