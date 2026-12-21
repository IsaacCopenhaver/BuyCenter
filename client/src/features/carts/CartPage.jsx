import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppBar from '@/shared/ui/AppBar.jsx'
import CardSearch from '@/features/search/CardSearch.jsx'
import { useAuth } from '@/features/auth/AuthContext.jsx'
import { money } from '@/shared/data/catalog.js'
import {
  COMPLETED,
  PAYMENT_TYPES,
  STORE_CREDIT_BONUS,
  cartCardCount,
  cartTotal,
  distributeTotal,
  customerName,
  isMoneyAmount,
  payoutFor,
  staffName,
} from '@/shared/data/store.jsx'
import CartLine from './CartLine.jsx'
import { useCart } from './useCart.js'
import { useStaff } from './useStaff.js'
import './BuyerPicker.css'
import './PaymentSplit.css'
import './CartRetotal.css'

function when(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function Cart() {
  const { id } = useParams()
  const cartId = Number(id)
  const { user } = useAuth()
  const {
    cart,
    status,
    error,
    actionError,
    canUndo,
    completing,
    addItem,
    updateItem,
    removeItem,
    setCartTotal,
    undoPrice,
    toggleBuyer,
    checkout,
  } = useCart(cartId)
  const { staff } = useStaff()

  // Cash-value dollars per method, as typed. Empty rather than pre-filled
  // with the total: the total moves as cards go in, and a figure that
  // silently goes stale is worse than one you have to ask for.
  const [allocation, setAllocation] = useState({ bank_transfer: '', store_credit: '' })
  const [lastTouched, setLastTouched] = useState('bank_transfer')
  // Carries a timestamp as well as the id, so adding the same card twice
  // retriggers the highlight instead of looking like nothing happened.
  const [flash, setFlashState] = useState(null)
  const [targetTotal, setTargetTotal] = useState('')
  // Set only when a requested total could not be hit exactly, so the note
  // appears for that one apply rather than lingering.
  const [missed, setMissed] = useState(null)

  // Clears itself; without the timer the highlight would mark a line as
  // "just added" indefinitely.
  useEffect(() => {
    if (!flash) return undefined
    const timer = setTimeout(() => setFlashState(null), 2600)
    return () => clearTimeout(timer)
  }, [flash])

  if (status === 'loading') {
    return (
      <>
        <AppBar />
        <main className="app">
          <p className="muted" role="status">
            Loading cart…
          </p>
        </main>
      </>
    )
  }

  if (status === 'error') {
    return (
      <>
        <AppBar />
        <main className="app">
          <section className="panel">
            <div className="empty">
              <p className="empty-title">Couldn't load cart #{id}</p>
              <p className="muted">{error}</p>
              <Link className="button" to="/app/carts">
                Back to carts
              </Link>
            </div>
          </section>
        </main>
      </>
    )
  }

  if (!cart) {
    return (
      <>
        <AppBar />
        <main className="app">
          <section className="panel">
            <div className="empty">
              <p className="empty-title">No cart #{id}</p>
              <p className="muted">It may have been completed already, or the link may be wrong.</p>
              <Link className="button" to="/app/carts">
                Back to carts
              </Link>
            </div>
          </section>
        </main>
      </>
    )
  }

  const customer = cart.customer
  const assignable = [user, ...staff.filter((s) => s.id !== user.id)]

  // A completed cart has a BuyTransaction against it and is a historical
  // record -- editing it would silently contradict the transaction total.
  // Both conditions, not just the status: a cart marked completed with no
  // transaction row is malformed, and the panel below reads straight off it.
  const locked = cart.status === COMPLETED && cart.transaction != null
  const total = cartTotal(cart)
  const count = cartCardCount(cart)

  const payout = payoutFor(allocation)
  // Compared in cents: the cart total is a sum of floats and will not reach
  // zero against the allocation otherwise.
  const unallocated = (Math.round(total * 100) - Math.round(payout.allocated * 100)) / 100
  const amountsValid = PAYMENT_TYPES.every((type) => isMoneyAmount(allocation[type.value]))

  // Why Complete buy is off, if it is: says so before the click instead of
  // after a failed request.
  const blocker =
    cart.items.length === 0
      ? 'Add at least one card first.'
      : cart.buyerIds.length === 0
        ? 'Assign at least one buyer first.'
        : cart.customerId == null
          ? 'This cart needs a customer first.'
          : !amountsValid
            ? 'Amounts can have at most 2 decimals.'
            : unallocated > 0
              ? `${money(unallocated)} still to allocate.`
              : unallocated < 0
                ? `${money(-unallocated)} over the cart total.`
                : null

  function completeBuy() {
    // The page's own figures: the negotiated total, the split, and the payout
    // with the store-credit bonus. The server stores them as sent.
    checkout({
      totalPrice: total,
      bankTransferAmount: payout.bank,
      storeCreditAmount: payout.credit,
      payoutAmount: payout.handedOver,
    })
  }

  function changeAllocation(method, value) {
    setAllocation((prev) => ({ ...prev, [method]: value }))
    setLastTouched(method)
  }

  function fillRemainder() {
    const current = Number(allocation[lastTouched]) || 0
    const next = Math.max(0, Math.round((current + unallocated) * 100) / 100)
    setAllocation((prev) => ({ ...prev, [lastTouched]: String(next) }))
  }

  function setFlash(cardId) {
    setFlashState({ cardId, at: Date.now() })
  }

  function changeTarget(value) {
    setTargetTotal(value)
    setMissed(null)
  }

  function applyTotal() {
    const target = Number(targetTotal)
    if (!Number.isFinite(target) || target < 0) return

    // Run the distribution first to find out whether the target is actually
    // reachable, then write it. Same pure function either way, so the preview
    // and the write can never disagree.
    const { achieved, exact } = distributeTotal(cart.items, target)
    setCartTotal(target)
    setMissed(exact ? null : { achieved, target })
    setTargetTotal('')
  }

  return (
    <>
      <AppBar />
      <main className="app app-wide">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{customerName(customer)}</h2>
              <p className="muted">
                Cart #{cart.id} · opened {when(cart.createdAt)}
                {customer?.phoneNumber && ` · ${customer.phoneNumber}`}
              </p>
            </div>
            <span className={`badge badge-${cart.status}`}>
              {locked ? 'Completed' : 'In progress'}
            </span>
          </div>

          <h3 className="subhead">Buyers</h3>
          <p className="muted fieldset-hint">
            Staff credited with this buy — the <code>cart_buyers</code> join allows more than one.
          </p>
          <div className="check-list">
            {assignable.map((person) => (
              <label key={person.id} className={`check${locked ? ' is-locked' : ''}`}>
                <input
                  type="checkbox"
                  checked={cart.buyerIds.includes(person.id)}
                  onChange={() => toggleBuyer(person.id)}
                  disabled={locked}
                />
                <span>
                  {staffName(person)}
                  {person.id === user.id && <span className="muted"> (you)</span>}
                </span>
              </label>
            ))}
          </div>
        </section>

        {/* A failed action (a rejected edit, a cart completed in another tab)
            says so here; the cart below has already been re-read. */}
        {actionError && (
          <p className="error" role="alert">
            {actionError}
          </p>
        )}

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Cards</h2>
              <p className="muted">
                {count} card{count === 1 ? '' : 's'} across {cart.items.length} line
                {cart.items.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="panel-actions">
              {!locked && (
                <button
                  type="button"
                  className="panel-toggle"
                  disabled={!canUndo}
                  onClick={() => undoPrice()}
                >
                  Undo price change
                </button>
              )}
              <span className="cart-total">{money(total)}</span>
            </div>
          </div>

          {!locked && cart.items.length > 0 && (
            <div className="retotal">
              <label className="line-control">
                <span className="muted">Set cart total</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={targetTotal}
                  placeholder={total.toFixed(2)}
                  onChange={(e) => changeTarget(e.target.value)}
                  aria-label="New total for the whole cart"
                />
              </label>

              <button type="button" disabled={targetTotal === ''} onClick={applyTotal}>
                Spread across {count} card{count === 1 ? '' : 's'}
              </button>

              {/* Only shown when the target could not be hit exactly, which
                  happens when no combination of whole-cent offers adds up to
                  it -- a single line of 3 cards can only make multiples of 3
                  cents. Saying so beats silently landing a cent off. */}
              {missed != null && (
                <p className="muted retotal-note" role="status">
                  Closest reachable total was {money(missed.achieved)}, not {money(missed.target)} —
                  whole-cent offers across {count} card
                  {count === 1 ? '' : 's'} cannot land exactly there.
                </p>
              )}
            </div>
          )}

          {cart.items.length === 0 ? (
            <p className="board-empty muted">
              Nothing in this cart yet. Search below to add a card.
            </p>
          ) : (
            <ul className="line-list">
              {cart.items.map((item) => (
                <CartLine
                  key={item.id}
                  item={item}
                  locked={locked}
                  flashed={flash?.cardId === item.cardId}
                  updateItem={updateItem}
                  removeItem={removeItem}
                />
              ))}
            </ul>
          )}
        </section>

        {!locked && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Add a card</h2>
                <p className="muted">Adds at the suggested price — adjust the offer on the line</p>
              </div>
            </div>

            <CardSearch
              onAdd={(card, options = {}) => {
                addItem(card, {
                  condition: options.condition,
                  quantity: options.quantity ?? 1,
                })
                setFlash(card.shopifyProductId)
              }}
            />
          </section>
        )}

        {!locked ? (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Complete buy</h2>
                <p className="muted">Writes the transaction and closes the cart</p>
              </div>
            </div>

            <p className="muted fieldset-hint">
              Split the {money(total)} cash value across however many methods the customer wants.
              Store credit is worth {Math.round(STORE_CREDIT_BONUS * 100)}% more, so that portion
              pays out above its cash value.
            </p>

            <div className="pay-split">
              {PAYMENT_TYPES.map((type) => (
                <label key={type.value} className="line-control">
                  <span className="muted">{type.label}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={allocation[type.value]}
                    onChange={(e) => changeAllocation(type.value, e.target.value)}
                    aria-label={`Amount paid by ${type.label}`}
                  />
                </label>
              ))}

              <button type="button" className="pay-fill" onClick={fillRemainder}>
                Put the rest on {PAYMENT_TYPES.find((t) => t.value === lastTouched)?.label}
              </button>
            </div>

            <dl className="payout">
              <div>
                <dt className="muted">Allocated</dt>
                <dd className={unallocated === 0 ? '' : 'is-off'}>
                  {money(payout.allocated)} of {money(total)}
                </dd>
              </div>
              {payout.bonus > 0 && (
                <div>
                  <dt className="muted">Store credit bonus</dt>
                  <dd>
                    {money(payout.credit)} → {money(payout.creditValue)} (+{money(payout.bonus)})
                  </dd>
                </div>
              )}
              <div>
                <dt className="muted">Customer receives</dt>
                <dd className="cart-total">{money(payout.handedOver)}</dd>
              </div>
            </dl>

            <div className="complete-row">
              <button
                type="button"
                className="button-primary"
                // BuyTransaction requires a customer and at least something to
                // pay for. The allocation also has to actually add up -- paying
                // out more or less than the cart is worth is a mistake, not a
                // rounding choice. (`blocker` says which one is missing.)
                disabled={blocker !== null || completing}
                onClick={completeBuy}
              >
                {completing ? 'Completing…' : 'Complete buy'}
              </button>
            </div>

            {blocker !== null && <p className="muted fieldset-hint">{blocker}</p>}
          </section>
        ) : (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Transaction</h2>
                <p className="muted">
                  Completed {when(cart.transaction.completedAt)} by{' '}
                  {staffName(cart.transaction.completedBy)}
                </p>
              </div>
              <span className="cart-total">{money(cart.transaction.totalPrice)}</span>
            </div>

            {/* Read straight off the stored transaction, never recomputed, so a
                change to the bonus rate can't make an old buy show different
                numbers than it actually paid. */}
            <dl className="payout">
              {PAYMENT_TYPES.filter((type) => cart.transaction[type.field] > 0).map((type) => (
                <div key={type.value}>
                  <dt className="muted">{type.label}</dt>
                  <dd>
                    {money(cart.transaction[type.field])}
                    {type.value === 'store_credit' && cart.transaction.bonus > 0 && (
                      <span className="muted">
                        {' '}
                        → {money(cart.transaction.storeCreditAmount + cart.transaction.bonus)}{' '}
                        credit
                      </span>
                    )}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="muted">Customer received</dt>
                <dd>{money(cart.transaction.payoutAmount)}</dd>
              </div>
            </dl>
          </section>
        )}

      </main>
    </>
  )
}
