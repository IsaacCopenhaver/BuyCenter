import { useEffect, useState } from 'react'
import { api } from '@/shared/data/api.js'
import { cartSummaryFromApi } from '@/shared/data/cartAdapter.js'

// The page size the API allows at most. The list shows one page: newest
// first, with a note when there are more carts than that.
const LIMIT = 100

/**
 * GET /api/carts for the list page, filtered on the server so the count and
 * the page stay honest.
 */
export function useCarts({ status = '', buyerId = '' } = {}) {
  const [state, setState] = useState({ carts: [], total: 0, loading: true, error: null })

  useEffect(() => {
    let ignore = false
    setState((prev) => ({ ...prev, loading: true, error: null }))

    api('/carts', { query: { status, buyerId, limit: LIMIT } }).then(
      ({ data, pagination }) => {
        if (!ignore) {
          setState({
            carts: data.map(cartSummaryFromApi),
            total: pagination.total,
            loading: false,
            error: null,
          })
        }
      },
      (error) => {
        if (!ignore) setState({ carts: [], total: 0, loading: false, error: error.message })
      },
    )

    return () => {
      ignore = true
    }
  }, [status, buyerId])

  return { ...state, limit: LIMIT }
}
