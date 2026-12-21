import { useCallback, useEffect, useState } from 'react'
import { api } from '@/shared/data/api.js'
import { createCustomer } from '@/shared/data/cartsApi.js'

const byName = (a, b) =>
  a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || a.id - b.id

/**
 * Customers for the new-cart picker, plus creating one.
 *
 * Loads the first page (alphabetical). The server also searches with ?q=, so
 * a search box can sit on top of this later without a new endpoint.
 */
export function useCustomers() {
  const [state, setState] = useState({ customers: [], loading: true, error: null })

  useEffect(() => {
    let ignore = false

    api('/customers', { query: { limit: 100 } }).then(
      ({ data }) => {
        if (!ignore) setState({ customers: data, loading: false, error: null })
      },
      (error) => {
        if (!ignore) setState({ customers: [], loading: false, error: error.message })
      },
    )

    return () => {
      ignore = true
    }
  }, [])

  // Resolves to the new customer (the server's copy, with its real id) and
  // adds it to the list so it can be picked straight away. Rejects with the
  // server's message, e.g. a duplicate phone number or email.
  const addCustomer = useCallback(async (draft) => {
    const customer = await createCustomer(draft)
    setState((prev) => ({ ...prev, customers: [...prev.customers, customer].sort(byName) }))
    return customer
  }, [])

  return { ...state, addCustomer }
}
