import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Dashboard from '@/features/dashboard/Dashboard.jsx'
import { installCartApi } from './fakeCartApi.js'
import { renderRoute } from './helpers.jsx'

// The dashboard is out of scope for the API integration: it still reads the
// dummy carts in store.jsx. This only guards that it keeps rendering from
// them while the cart pages move to the real API.
describe('dashboard', () => {
  it('renders its tiles from the dummy carts', async () => {
    installCartApi()
    renderRoute(<Dashboard />, { path: '/app', route: '/app' })

    const inProgress = await screen.findByRole('button', { name: /in-progress buys/i })
    expect(inProgress).toHaveTextContent('2')
    expect(screen.getByRole('button', { name: /completed buys/i })).toHaveTextContent('1')
    expect(screen.getByRole('button', { name: /customers/i })).toHaveTextContent('4')
    expect(screen.getByText(/read the dummy cart store/i)).toBeInTheDocument()
  })
})
