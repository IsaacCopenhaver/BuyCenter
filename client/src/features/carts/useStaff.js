import { useEffect, useState } from 'react'
import { api } from '@/shared/data/api.js'

/** Every user, for the buyer pickers and for naming a buyer from an id. */
export function useStaff() {
  const [state, setState] = useState({ staff: [], loading: true, error: null })

  useEffect(() => {
    let ignore = false

    api('/users', { query: { limit: 100 } }).then(
      ({ data }) => {
        if (!ignore) setState({ staff: data, loading: false, error: null })
      },
      (error) => {
        if (!ignore) setState({ staff: [], loading: false, error: error.message })
      },
    )

    return () => {
      ignore = true
    }
  }, [])

  return state
}
