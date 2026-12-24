import { Link, useSearchParams } from 'react-router-dom'
import AppBar from '@/shared/ui/AppBar.jsx'
import { money } from '@/shared/data/catalog.js'
import { COMPLETED, IN_PROGRESS, customerName, staffName } from '@/shared/data/store.jsx'
import { useAuth } from '@/features/auth/AuthContext.jsx'
import { useCarts } from './useCarts.js'
import { useStaff } from './useStaff.js'
import './CartsPage.css'

const FILTERS = [
  { value: '', label: 'All' },
  { value: IN_PROGRESS, label: 'In progress' },
  { value: COMPLETED, label: 'Completed' },
]

function when(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function Carts() {
  // Status lives in the URL so the dashboard tiles can deep-link straight to a
  // filtered list, and so a filtered view is shareable and survives a refresh.
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? ''
  const buyerFilter = params.get('buyer')

  // Filtered by the server, so the list, its count and its page all agree.
  const {
    carts: visible,
    total,
    limit,
    loading,
    error,
  } = useCarts({
    status,
    buyerId: buyerFilter ?? '',
  })
  const { staff } = useStaff()
  const { user } = useAuth()

  // Only used to name the buyer a filter was applied for.
  const people = [...staff.filter((s) => s.id !== user.id), user]
  const nameOf = (id) => staffName(people.find((p) => p.id === id))

  function setStatus(next) {
    const nextParams = new URLSearchParams(params)
    if (next) nextParams.set('status', next)
    else nextParams.delete('status')
    setParams(nextParams, { replace: true })
  }

  return (
    <>
      <AppBar />
      <main className="app app-wide">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Carts</h2>
              <p className="muted">
                {loading ? 'Loading…' : `${total} cart${total === 1 ? '' : 's'}`}
                {buyerFilter && ` assigned to ${nameOf(Number(buyerFilter))}`}
                {total > limit && ` — showing the latest ${limit}`}
              </p>
            </div>
            <Link className="button button-primary" to="/app/carts/new">
              New cart
            </Link>
          </div>

          <div className="filter-row" role="group" aria-label="Filter by status">
            {FILTERS.map((filter) => (
              <button
                key={filter.value || 'all'}
                type="button"
                className={`chip${status === filter.value ? ' is-on' : ''}`}
                aria-pressed={status === filter.value}
                onClick={() => setStatus(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {error ? (
            <p className="error" role="alert">
              Couldn't load carts: {error}
            </p>
          ) : !loading && visible.length === 0 ? (
            <p className="board-empty muted">No carts match this filter.</p>
          ) : (
            <ul className="cart-list">
              {visible.map((cart) => {
                const count = cart.cardCount

                return (
                  <li key={cart.id}>
                    <Link className="cart-row" to={`/app/carts/${cart.id}`}>
                      <span className="cart-row-main">
                        <span className="cart-row-name">{customerName(cart.customer)}</span>
                        <span className="muted cart-row-meta">
                          #{cart.id} · {when(cart.createdAt)} ·{' '}
                          {cart.buyers.length > 0
                            ? cart.buyers.map(staffName).join(', ')
                            : 'No buyer assigned'}
                        </span>
                      </span>

                      <span className={`badge badge-${cart.status}`}>
                        {cart.status === COMPLETED ? 'Completed' : 'In progress'}
                      </span>

                      <span className="cart-row-figures">
                        <span className="cart-row-total">{money(cart.total)}</span>
                        <span className="muted">
                          {count} card{count === 1 ? '' : 's'}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </main>
    </>
  )
}
