import { useEffect, useState } from 'react'
import { api } from '@/shared/data/api.js'
import { groupFromApiCard } from '@/shared/data/cardAdapter.js'

const DEBOUNCE_MS = 300
const IDLE = { groups: [], total: 0, loading: false, error: null }

// Debounced GET /api/cards, returning one search-result group per card (see
// groupFromApiCard) for CardSearch to render.
export function useCardSearch(query, { enabled = true, limit = 25, gameId = '', setId = '' } = {}) {
  const [state, setState] = useState(IDLE)
  const q = query.trim()

  useEffect(() => {
    if (!enabled || !q) {
      setState(IDLE)
      return undefined
    }

    // Each run of this effect gets its own `ignore`; cleanup flips it so a
    // late response for an old query can't overwrite newer results.
    let ignore = false
    setState((prev) => ({ ...prev, loading: true, error: null }))

    const timer = setTimeout(async () => {
      try {
        const { data, pagination } = await api('/cards', { query: { q, limit, gameId, setId } })
        if (!ignore) {
          setState({
            groups: data.map(groupFromApiCard),
            total: pagination.total,
            loading: false,
            error: null,
          })
        }
      } catch (error) {
        if (!ignore) setState({ ...IDLE, error: error.message })
      }
    }, DEBOUNCE_MS)

    return () => {
      ignore = true
      clearTimeout(timer)
    }
  }, [q, enabled, limit, gameId, setId])

  return state
}
