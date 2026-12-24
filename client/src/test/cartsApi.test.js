import { ApiError } from '@/shared/data/api.js'
import { createCart, createCustomer, deleteCart } from '@/shared/data/cartsApi.js'

const respond = (status, body) => ({ ok: status < 300, status, json: async () => body })

describe('cartsApi', () => {
  let fetchMock

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => vi.unstubAllGlobals())

  it('creates a cart with numeric ids and returns it', async () => {
    fetchMock.mockResolvedValue(respond(201, { cart: { id: 9 } }))
    const cart = await createCart({ customerId: 4, buyerIds: [2, 3] })
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/carts')
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({ customerId: 4, buyerIds: [2, 3] })
    expect(cart.id).toBe(9)
  })

  it('creates a customer without inventing a Shopify id', async () => {
    fetchMock.mockResolvedValue(respond(201, { customer: { id: 5, shopifyCustomerId: null } }))
    const customer = await createCustomer({ firstName: 'Ada', lastName: 'L', email: 'a@x.com' })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('shopifyCustomerId')
    expect(customer.shopifyCustomerId).toBeNull()
  })

  it("passes on the server's reason when a customer is refused", async () => {
    fetchMock.mockResolvedValue(respond(409, { error: 'Customer 1 already has this email' }))
    const error = await createCustomer({}).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.message).toMatch(/already has this email/)
  })

  it('deletes a cart', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204 })
    await deleteCart(12)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/carts/12')
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
  })

  it('refuses to delete a completed cart', async () => {
    fetchMock.mockResolvedValue(respond(409, { error: "Cart 3 is completed and can't be changed" }))
    await expect(deleteCart(3)).rejects.toMatchObject({ status: 409 })
  })
})
