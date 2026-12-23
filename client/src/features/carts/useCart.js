import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/shared/data/api.js'
import { cartFromApi } from '@/shared/data/cartAdapter.js'
import { checkoutCart } from '@/shared/data/cartsApi.js'
import { startingOffer, suggestedOffer } from '@/shared/data/offers.js'
import { distributeTotal } from '@/shared/data/store.jsx'

const HISTORY_LIMIT = 25

// NumberField commits on every keystroke, so typing "12.50" is five edits.
// Typed fields wait this long for the last keystroke before going to the server.
const TYPING_DELAY_MS = 400
const TYPED_FIELDS = ['offerPrice', 'quantity']

async function fetchCart(cartId) {
  const { cart } = await api(`/carts/${cartId}`)
  return cartFromApi(cart)
}

// What the person has typed beats what the server last said, until the
// server has caught up. Without this, the refetch that follows an earlier
// edit would put the older number back under the cursor.
function withTyped(cart, typed) {
  if (!cart || Object.keys(typed).length === 0) return cart
  return {
    ...cart,
    items: cart.items.map((item) => {
      const next = { ...item }
      for (const field of TYPED_FIELDS) {
        const key = `${item.id}:${field}`
        if (key in typed) next[field] = typed[key]
      }
      return next
    }),
  }
}

// Undo records only what a price edit can change -- not the whole line -- so
// a quantity typed after the edit survives the undo.
function snapshotOf(items) {
  return items.map(({ id, printing, condition, offerPrice }) => ({
    id,
    printing,
    condition,
    offerPrice,
  }))
}

/**
 * One cart, read from GET /api/carts/:id, plus the actions that change it.
 *
 * Every action is a request followed by a refetch rather than a local edit:
 * the server can merge lines (same card, printing, condition and offer) and
 * change their ids, so the response is the only honest picture of the cart.
 * Actions run one at a time in the order they were made, so a quick second
 * edit never races the refetch of the first.
 *
 * Saving is automatic: there is no Save button. Typed edits are held for a
 * moment and then sent, and anything still held is sent immediately when the
 * page is left, hidden or closed, and before any action that reads the cart.
 */
export function useCart(cartId) {
  const [state, setState] = useState({ cart: null, status: 'loading', error: null })
  const [actionError, setActionError] = useState('')
  const [undoDepth, setUndoDepth] = useState(0)
  // True from the moment Complete buy is pressed until the server has
  // answered and the cart has been re-read, so it can't be pressed twice.
  const [completing, setCompleting] = useState(false)
  // Typed values not yet confirmed by a refetch, by `${itemId}:${field}`.
  const [typed, setTyped] = useState({})

  const cartRef = useRef(null)
  const queue = useRef(Promise.resolve())
  const history = useRef([])
  const alive = useRef(true)
  // Typed edits still waiting out TYPING_DELAY_MS, by line and field.
  const pending = useRef(new Map())
  // Actions queued or running, so leaving the page can tell unsaved from saved.
  const inflight = useRef(0)
  // The same flag as `completing`, readable synchronously: a double click
  // lands before React has re-rendered the disabled button.
  const completingRef = useRef(false)
  // How many actions the server has refused so far, and the last reason.
  // Checkout compares the count before and after it sends waiting edits.
  const failures = useRef({ count: 0, message: '' })

  // Sends every waiting edit now, so nothing typed is lost to a navigation or
  // to the next action reading the cart before the edit reached the server.
  const flushPending = useCallback(() => {
    const waiting = [...pending.current.values()]
    pending.current.clear()
    for (const edit of waiting) {
      clearTimeout(edit.timer)
      edit.send()
    }
    return queue.current
  }, [])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      flushPending()
    }
  }, [flushPending])

  // Leaving by any route other than navigating inside the app.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushPending()
    }
    // Closing or reloading the tab cannot wait for a request, so if anything
    // is unsent or still on its way the browser is asked to confirm first.
    const onBeforeUnload = (event) => {
      flushPending()
      if (inflight.current > 0) {
        event.preventDefault()
        event.returnValue = ''
      }
    }

    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flushPending)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flushPending)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [flushPending])

  useEffect(() => {
    let ignore = false
    history.current = []
    setUndoDepth(0)
    setActionError('')
    setState({ cart: null, status: 'loading', error: null })

    fetchCart(cartId).then(
      (cart) => {
        if (ignore) return
        cartRef.current = cart
        setState({ cart, status: 'ready', error: null })
      },
      (error) => {
        if (ignore) return
        setState({
          cart: null,
          status: error.status === 404 ? 'notFound' : 'error',
          error: error.message,
        })
      },
    )

    return () => {
      ignore = true
    }
  }, [cartId])

  cartRef.current = state.cart

  // Runs `task`, then replaces the cart with a fresh read. A failure is shown
  // and the cart is re-read anyway, so the screen never keeps a picture the
  // server has already contradicted (e.g. the cart was completed elsewhere).
  const run = useCallback(
    (task) => {
      inflight.current += 1
      const next = queue.current.then(async () => {
        if (alive.current) setActionError('')

        try {
          await task()
        } catch (error) {
          failures.current = { count: failures.current.count + 1, message: error.message }
          if (alive.current) setActionError(error.message)
        }

        try {
          const cart = await fetchCart(cartId)
          // Set here, not only on render: the next queued action starts
          // before React has re-rendered and must read this cart.
          cartRef.current = cart
          if (alive.current) setState({ cart, status: 'ready', error: null })
        } catch (error) {
          if (alive.current) setActionError(error.message)
        }

        inflight.current -= 1
      })

      queue.current = next
      return next
    },
    [cartId],
  )

  // Consecutive edits with the same key collapse into one undo step, so
  // typing "2" then "25" into an offer is one step rather than two.
  const pushHistory = (key) => {
    const top = history.current[history.current.length - 1]
    if (top?.key === key) return false
    history.current = [...history.current, { key, items: snapshotOf(cartRef.current.items) }].slice(
      -HISTORY_LIMIT,
    )
    setUndoDepth(history.current.length)
    return true
  }

  const dropHistory = () => {
    history.current = history.current.slice(0, -1)
    setUndoDepth(history.current.length)
  }

  const addItem = useCallback(
    (card, { condition, quantity = 1 }) => {
      flushPending()
      return run(() =>
        api(`/carts/${cartId}/items`, {
          method: 'POST',
          body: {
            cardId: card.shopifyProductId,
            printing: card.printing,
            condition,
            quantity,
            offerPrice: startingOffer(card, condition),
          },
        }),
      )
    },
    [cartId, flushPending, run],
  )

  const sendUpdate = useCallback(
    (itemId, patch) =>
      run(async () => {
        const item = cartRef.current?.items.find((i) => i.id === itemId)
        if (!item) return

        const body = { ...patch }

        // Switching printing or condition moves the suggested price, so the
        // offer follows -- but only if it was still sitting at the old
        // suggestion. A hand-typed offer is a negotiated number and survives.
        if (patch.offerPrice === undefined && (patch.condition || patch.printing)) {
          const nextCard = item.printings.find((p) => p.printing === (patch.printing ?? item.printing)) ?? item.card
          const was = suggestedOffer(item.card, item.condition)
          const next = suggestedOffer(nextCard, patch.condition ?? item.condition)
          if (was != null && item.offerPrice === was && next != null) body.offerPrice = next
        }

        // Quantity is not a price, so it does not open an undo step.
        const priceKey =
          patch.offerPrice !== undefined
            ? `offer:${itemId}`
            : patch.condition !== undefined
              ? `condition:${itemId}`
              : patch.printing !== undefined
                ? `printing:${itemId}`
                : null
        const pushed = priceKey ? pushHistory(priceKey) : false

        try {
          await api(`/carts/${cartId}/items/${itemId}`, { method: 'PATCH', body })
        } catch (error) {
          if (pushed) dropHistory()
          throw error
        }
      }),
    [cartId, run],
  )

  const updateItem = useCallback(
    (itemId, patch) => {
      const fields = Object.keys(patch)
      if (fields.length !== 1 || !TYPED_FIELDS.includes(fields[0])) {
        // A choice (condition, printing) goes straight out, but behind anything
        // typed on the same line, so the choice sees the offer that was typed.
        flushPending()
        return sendUpdate(itemId, patch)
      }

      const field = fields[0]
      const value = patch[field]
      const key = `${itemId}:${field}`
      clearTimeout(pending.current.get(key)?.timer)
      setTyped((prev) => ({ ...prev, [key]: value }))

      // Once the server has answered, the typed value is no longer needed -- but
      // only if nothing newer was typed in the meantime.
      const send = () =>
        sendUpdate(itemId, patch).then(() =>
          setTyped((prev) => {
            if (prev[key] !== value) return prev
            const { [key]: _settled, ...rest } = prev
            return rest
          }),
        )
      const timer = setTimeout(() => {
        pending.current.delete(key)
        send()
      }, TYPING_DELAY_MS)
      pending.current.set(key, { timer, send })
      return undefined
    },
    [flushPending, sendUpdate],
  )

  // Completes the buy with the figures the page is showing (total, split and
  // payout). Anything typed and still waiting is sent first and allowed to
  // finish, so the saved lines are the ones those figures were worked out from.
  // If the server refuses one of those edits, the figures describe a cart that
  // was never saved, so the buy is not recorded; the cart is re-read and the
  // person works the figures out again.
  const checkout = useCallback(
    ({ totalPrice, bankTransferAmount, storeCreditAmount, payoutAmount }) => {
      if (completingRef.current) return Promise.resolve()
      completingRef.current = true
      setCompleting(true)
      const failedBefore = failures.current.count
      flushPending()

      return run(async () => {
        if (failures.current.count !== failedBefore) {
          throw new Error(
            `A change to this cart wasn't saved (${failures.current.message}), so the buy was not completed. Check the cart and try again.`,
          )
        }

        await checkoutCart(cartId, {
          totalPrice,
          bankTransferAmount,
          storeCreditAmount,
          payoutAmount,
        })
        // A completed cart can't be edited, so there is nothing left to undo.
        history.current = []
        setUndoDepth(0)
      }).finally(() => {
        completingRef.current = false
        if (alive.current) setCompleting(false)
      })
    },
    [cartId, flushPending, run],
  )

  const displayed = useMemo(() => withTyped(state.cart, typed), [state.cart, typed])

  const removeItem = useCallback(
    (itemId) => {
      flushPending()
      return run(() => api(`/carts/${cartId}/items/${itemId}`, { method: 'DELETE' }))
    },
    [cartId, flushPending, run],
  )

  const toggleBuyer = useCallback(
    (userId) =>
      run(() => {
        const isBuyer = cartRef.current?.buyerIds.includes(userId)
        return api(`/carts/${cartId}/buyers/${userId}`, { method: isBuyer ? 'DELETE' : 'PUT' })
      }),
    [cartId, run],
  )

  // Re-prices the whole cart to hit `target`. The weighting is the pure
  // distributeTotal; the server only stores the resulting offers, together,
  // so a half-applied re-price cannot exist.
  const setCartTotal = useCallback(
    (target) => {
      flushPending()
      return run(async () => {
        const items = cartRef.current?.items ?? []
        const { offers } = distributeTotal(items, target)
        const changes = items
          .map((item, i) => ({ id: item.id, offerPrice: offers[i] }))
          .filter((change, i) => change.offerPrice !== items[i].offerPrice)
        if (changes.length === 0) return

        const pushed = pushHistory(`total:${Date.now()}`)
        try {
          await api(`/carts/${cartId}/items`, { method: 'PATCH', body: { items: changes } })
        } catch (error) {
          if (pushed) dropHistory()
          throw error
        }
      })
    },
    [cartId, flushPending, run],
  )

  const undoPrice = useCallback(
    () => {
      flushPending()
      return run(async () => {
        const previous = history.current[history.current.length - 1]
        if (!previous) return

        // Lines that are gone (or were merged away) since the snapshot have
        // nothing to restore; lines added since have no entry and stay as is.
        const now = new Map(cartRef.current.items.map((item) => [item.id, item]))
        const changes = previous.items.filter((old) => {
          const item = now.get(old.id)
          return (
            item &&
            (item.printing !== old.printing ||
              item.condition !== old.condition ||
              item.offerPrice !== old.offerPrice)
          )
        })

        if (changes.length > 0) {
          await api(`/carts/${cartId}/items`, { method: 'PATCH', body: { items: changes } })
        }
        dropHistory()
      })
    },
    [cartId, flushPending, run],
  )

  return {
    cart: displayed,
    status: state.status,
    error: state.error,
    actionError,
    canUndo: undoDepth > 0,
    completing,
    addItem,
    updateItem,
    removeItem,
    toggleBuyer,
    setCartTotal,
    undoPrice,
    checkout,
    flushPending,
  }
}
