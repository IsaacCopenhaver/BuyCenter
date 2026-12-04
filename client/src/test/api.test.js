import { api, ApiError, setUnauthorizedHandler } from '@/shared/data/api.js'

// Minimal stand-in for a fetch Response: only what api() reads.
function respond(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

describe('api', () => {
  let fetchMock

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    setUnauthorizedHandler(() => {})
  })

  it('builds the query string and skips empty values', async () => {
    fetchMock.mockResolvedValue(respond(200, { data: [] }))
    await api('/cards', { query: { q: 'ahri', page: undefined, setId: '' } })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cards?q=ahri')
  })

  it('sends a JSON body with a Content-Type header', async () => {
    fetchMock.mockResolvedValue(respond(201, { cart: { id: 1 } }))
    await api('/carts', { method: 'POST', body: { customerId: 1 } })
    const [, options] = fetchMock.mock.calls[0]
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(options.body).toBe('{"customerId":1}')
  })

  it("throws ApiError with the server's message and status", async () => {
    fetchMock.mockResolvedValue(respond(409, { error: 'Cart is completed' }))
    const error = await api('/carts/1').catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(409)
    expect(error.message).toBe('Cart is completed')
  })

  it('calls the unauthorized handler on 401', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    fetchMock.mockResolvedValue(respond(401, { error: 'Not authenticated' }))
    await expect(api('/cards')).rejects.toThrow('Not authenticated')
    expect(handler).toHaveBeenCalledOnce()
  })
})
