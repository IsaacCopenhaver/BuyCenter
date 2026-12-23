import { useEffect, useState } from 'react'
import { api } from '@/shared/data/api.js'

const EMPTY = { games: [], sets: [] }

// Game and set options for the search filters, loaded once. If this fails
// the filters only offer "All", and search itself still works.
export function useCatalogLookups(enabled = true) {
  const [lookups, setLookups] = useState(EMPTY)

  useEffect(() => {
    if (!enabled) return undefined
    let ignore = false

    Promise.all([api('/games'), api('/sets')])
      .then(([games, sets]) => {
        if (!ignore) setLookups({ games: games.data, sets: sets.data })
      })
      .catch((error) => console.error('Failed to load search filters:', error))

    return () => {
      ignore = true
    }
  }, [enabled])

  return lookups
}
