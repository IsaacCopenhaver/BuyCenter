import { act, renderHook, waitFor } from '@testing-library/react'
import { useCardSearch } from '@/features/search/useCardSearch.js'

function respond(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const ahri = {
  shopifyProductId: '1',
  name: 'Ahri',
  marketPrice: { Normal: { market: 2.5 } },
  CardSet: { id: 1, name: 'Origins', Game: { id: 89, name: 'Riftbound' } },
}

describe('useCardSearch', () => {
  let fetchMock

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => vi.unstubAllGlobals())

  it('waits for typing to stop and sends one request', async () => {
    fetchMock.mockResolvedValue(respond(200, { data: [ahri], pagination: { total: 1 } }))
    const { result, rerender } = renderHook(({ q }) => useCardSearch(q), {
      initialProps: { q: 'a' },
    })
    rerender({ q: 'ah' })
    rerender({ q: 'ahri' })

    await waitFor(() => expect(result.current.groups).toHaveLength(1))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cards?q=ahri&limit=25')
    expect(result.current.total).toBe(1)
    expect(result.current.groups[0].matched.name).toBe('Ahri')
  })

  it('sends the game and set filters with the search', async () => {
    fetchMock.mockResolvedValue(respond(200, { data: [], pagination: { total: 0 } }))
    renderHook(() => useCardSearch('ahri', { gameId: '89', setId: '24698' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cards?q=ahri&limit=25&gameId=89&setId=24698')
  })

  it('reports the server error message', async () => {
    fetchMock.mockResolvedValue(respond(500, { error: 'Failed to fetch cards' }))
    const { result } = renderHook(() => useCardSearch('ahri'))
    await waitFor(() => expect(result.current.error).toBe('Failed to fetch cards'))
    expect(result.current.loading).toBe(false)
  })

  it('does nothing when disabled or the query is blank', async () => {
    renderHook(() => useCardSearch('ahri', { enabled: false }))
    renderHook(() => useCardSearch('   '))
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
