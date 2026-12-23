import { vi } from 'vitest'

// A small in-memory stand-in for the cart endpoints, so the cart pages are
// tested through the same requests they make for real: every edit is a
// request, and what the page shows is the refetch that follows it. It applies
// the server's merge rules, so a test sees ids and quantities move the way
// they do in production.

export const TEST_USER = {
  id: 2,
  firstName: 'Bryan',
  lastName: 'Kennedy',
  email: 'bryan@laytongaming.com',
}
const OTHER_USER = { id: 3, firstName: 'Priya', lastName: 'Shah', email: 'priya@laytongaming.com' }

const SET = { id: 24698, name: 'Vendetta', Game: { id: 89, name: 'Riftbound' } }

export const CARDS = [
  {
    shopifyProductId: '111',
    name: 'Charizard',
    collectorNumber: '4/102',
    rarity: 'Rare',
    setId: 24698,
    tcgProductId: 1,
    buyPrice: null,
    marketPrice: { Normal: { market: 400 }, Foil: { market: 600 } },
    CardSet: SET,
  },
  {
    shopifyProductId: '222',
    name: 'Pikachu',
    collectorNumber: '58/102',
    rarity: 'Common',
    setId: 24698,
    tcgProductId: 2,
    buyPrice: null,
    marketPrice: { Normal: { market: 18 } },
    CardSet: SET,
  },
  {
    shopifyProductId: '333',
    name: 'Haywire Mite',
    collectorNumber: '9/102',
    rarity: 'Common',
    setId: 24698,
    tcgProductId: 3,
    buyPrice: null,
    marketPrice: { Normal: { market: 2.5 } },
    CardSet: SET,
  },
]

const DANA = {
  id: 1,
  shopifyCustomerId: null,
  firstName: 'Dana',
  lastName: 'Whitfield',
  phoneNumber: '+15550142',
  email: 'dana@example.com',
}
const MARCUS = {
  id: 2,
  shopifyCustomerId: null,
  firstName: 'Marcus',
  lastName: 'Reyes',
  phoneNumber: null,
  email: 'm.reyes@example.com',
}

function seed() {
  return {
    nextItemId: 10,
    nextCartId: 100,
    nextTransactionId: 10,
    customers: [DANA, MARCUS],
    users: [OTHER_USER, TEST_USER],
    carts: [
      {
        id: 1,
        status: 'in_progress',
        customerId: 1,
        createdAt: '2026-12-01T15:00:00.000Z',
        buyerIds: [2],
        transaction: null,
        // Charizard $200 + four Pikachu at $9 = $236.
        items: [
          {
            id: 1,
            cardId: '111',
            printing: 'Normal',
            condition: 'NM',
            quantity: 1,
            offerPrice: '200.00',
          },
          {
            id: 2,
            cardId: '222',
            printing: 'Normal',
            condition: 'NM',
            quantity: 4,
            offerPrice: '9.00',
          },
        ],
      },
      {
        id: 3,
        status: 'completed',
        customerId: 2,
        createdAt: '2026-11-20T15:00:00.000Z',
        buyerIds: [3],
        items: [
          {
            id: 5,
            cardId: '222',
            printing: 'Normal',
            condition: 'NM',
            quantity: 2,
            offerPrice: '9.00',
          },
        ],
        transaction: {
          id: 1,
          totalPrice: '18.00',
          bankTransferAmount: '0.00',
          storeCreditAmount: '18.00',
          payoutAmount: '20.70',
          completedAt: '2026-11-20T16:00:00.000Z',
          completedById: 3,
        },
      },
    ],
  }
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const fail = (status, error) => json({ error }, status)
const cents = (value) => Math.round(Number(value) * 100)
const money = (value) => (cents(value) / 100).toFixed(2)

/**
 * Installs a fake fetch and returns the server state plus a `calls` log of
 * every request as { method, path, body } (path without the query string).
 */
export function installCartApi({ me = TEST_USER, failWith, writeDelayMs = 0 } = {}) {
  const db = seed()
  const calls = []
  const person = (id) => db.users.find((u) => u.id === id)
  const card = (id) => CARDS.find((c) => c.shopifyProductId === id)

  const itemJson = (item) => ({ ...item, Card: card(item.cardId) })

  const detail = (cart) => ({
    id: cart.id,
    status: cart.status,
    customerId: cart.customerId,
    customer: db.customers.find((c) => c.id === cart.customerId) ?? null,
    createdAt: cart.createdAt,
    buyers: cart.buyerIds.map(person),
    items: cart.items.map(itemJson),
    transaction: cart.transaction && {
      ...cart.transaction,
      completedBy: person(cart.transaction.completedById),
    },
  })

  const summary = (cart) => {
    const { items, ...rest } = detail(cart)
    return {
      ...rest,
      cardCount: items.reduce((n, i) => n + i.quantity, 0),
      total: (items.reduce((sum, i) => sum + i.quantity * cents(i.offerPrice), 0) / 100).toFixed(2),
    }
  }

  // Same rule as the server: a line with the same card, printing, condition
  // and offer is the same line.
  const twin = (cart, item) =>
    cart.items.find(
      (other) =>
        other.id !== item.id &&
        other.cardId === item.cardId &&
        other.printing === item.printing &&
        other.condition === item.condition &&
        cents(other.offerPrice) === cents(item.offerPrice),
    )

  function handle(method, path, query, body) {
    if (failWith?.(method, path)) return fail(500, 'Something broke')

    if (path === '/api/auth/me') return me ? json(me) : new Response(null, { status: 401 })
    if (path === '/api/users')
      return json({ data: db.users, pagination: { total: db.users.length } })
    if (path === '/api/games') return json({ data: [{ id: 89, name: 'Riftbound' }] })
    if (path === '/api/sets') return json({ data: [{ id: 24698, name: 'Vendetta', gameId: 89 }] })

    if (path === '/api/cards') {
      const q = (query.get('q') ?? '').toLowerCase()
      const data = CARDS.filter((c) => c.name.toLowerCase().includes(q))
      return json({ data, pagination: { total: data.length } })
    }

    if (path === '/api/customers' && method === 'GET') {
      return json({ data: db.customers, pagination: { total: db.customers.length } })
    }
    if (path === '/api/customers' && method === 'POST') {
      if (db.customers.some((c) => c.email && c.email === body.email)) {
        return fail(409, 'Customer 1 already has this email')
      }
      const customer = {
        id: db.customers.length + 1,
        shopifyCustomerId: null,
        phoneNumber: null,
        email: null,
        ...body,
      }
      db.customers.push(customer)
      return json({ customer }, 201)
    }

    if (path === '/api/carts' && method === 'GET') {
      const status = query.get('status')
      const buyerId = Number(query.get('buyerId'))
      const data = db.carts
        .filter(
          (c) => (!status || c.status === status) && (!buyerId || c.buyerIds.includes(buyerId)),
        )
        .map(summary)
      return json({ data, pagination: { total: data.length } })
    }
    if (path === '/api/carts' && method === 'POST') {
      const cart = {
        id: db.nextCartId++,
        status: 'in_progress',
        customerId: body.customerId,
        createdAt: new Date().toISOString(),
        buyerIds: [...new Set([me.id, ...(body.buyerIds ?? [])])],
        items: [],
        transaction: null,
      }
      db.carts.push(cart)
      return json({ cart: { id: cart.id } }, 201)
    }

    const match = path.match(/^\/api\/carts\/(\d+)(?:\/(items|buyers|transaction)(?:\/(\d+))?)?$/)
    if (!match) return new Response(null, { status: 404 })

    const cart = db.carts.find((c) => c.id === Number(match[1]))
    if (!cart) return fail(404, `Cart ${match[1]} not found`)
    const [, , part, subId] = match
    const subject = Number(subId)

    if (!part && method === 'GET') return json({ cart: detail(cart) })
    if (!part && method === 'DELETE') {
      if (cart.status !== 'in_progress')
        return fail(409, `Cart ${cart.id} is ${cart.status} and can't be changed`)
      db.carts = db.carts.filter((c) => c !== cart)
      return new Response(null, { status: 204 })
    }

    // Everything below changes the cart, and a completed one is a record.
    if (cart.status !== 'in_progress') {
      return fail(409, `Cart ${cart.id} is ${cart.status} and can't be changed`)
    }

    // Checkout. Mirrors the server: validates the four figures, checks the cart can be
    // completed, and stores the figures exactly as sent -- no recalculation.
    if (part === 'transaction' && method === 'POST') {
      const fields = ['totalPrice', 'bankTransferAmount', 'storeCreditAmount', 'payoutAmount']
      const valid = (v) =>
        typeof v === 'number' && v >= 0 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6
      if (
        Object.keys(body).some((k) => !fields.includes(k)) ||
        !fields.every((f) => valid(body[f]))
      ) {
        return fail(
          400,
          'totalPrice, bankTransferAmount, storeCreditAmount, payoutAmount are required, non-negative numbers with at most 2 decimals',
        )
      }
      if (
        cents(body.bankTransferAmount) + cents(body.storeCreditAmount) !==
        cents(body.totalPrice)
      ) {
        return fail(400, 'bankTransferAmount and storeCreditAmount must add up to totalPrice')
      }
      if (cart.customerId === null) return fail(409, 'Cart needs a customer before checkout')
      if (cart.items.length === 0) return fail(409, "Cart has no items and can't be checked out")

      cart.transaction = {
        id: db.nextTransactionId++,
        cartId: cart.id,
        customerId: cart.customerId,
        totalPrice: money(body.totalPrice),
        bankTransferAmount: money(body.bankTransferAmount),
        storeCreditAmount: money(body.storeCreditAmount),
        payoutAmount: money(body.payoutAmount),
        completedAt: new Date().toISOString(),
        completedById: me.id,
      }
      cart.status = 'completed'
      return json({ transaction: cart.transaction }, 201)
    }

    if (part === 'buyers') {
      if (method === 'PUT') {
        if (!cart.buyerIds.includes(subject)) cart.buyerIds.push(subject)
        return new Response(null, { status: 204 })
      }
      if (cart.buyerIds.length === 1) return fail(409, 'A cart must keep at least one buyer')
      cart.buyerIds = cart.buyerIds.filter((id) => id !== subject)
      return new Response(null, { status: 204 })
    }

    if (part === 'items' && method === 'POST') {
      const item = {
        id: db.nextItemId++,
        cardId: body.cardId,
        printing: body.printing,
        condition: body.condition,
        quantity: body.quantity,
        offerPrice: money(body.offerPrice),
      }
      const existing = twin(cart, item)
      if (existing) {
        existing.quantity += item.quantity
        return json({ item: existing })
      }
      cart.items.push(item)
      return json({ item }, 201)
    }

    if (part === 'items' && method === 'PATCH' && !subId) {
      for (const change of body.items) {
        const item = cart.items.find((i) => i.id === change.id)
        if (!item) return fail(404, 'One or more items were not found')
        const { id, ...values } = change
        Object.assign(
          item,
          values,
          'offerPrice' in values ? { offerPrice: money(values.offerPrice) } : {},
        )
      }
      return new Response(null, { status: 204 })
    }

    if (part === 'items' && subId) {
      const item = cart.items.find((i) => i.id === subject)
      if (!item) return fail(404, `Item ${subject} not found in cart ${cart.id}`)

      if (method === 'DELETE') {
        cart.items = cart.items.filter((i) => i !== item)
        return new Response(null, { status: 204 })
      }

      Object.assign(item, body, 'offerPrice' in body ? { offerPrice: money(body.offerPrice) } : {})
      const other = twin(cart, item)
      if (other) {
        item.quantity += other.quantity
        cart.items = cart.items.filter((i) => i !== other)
      }
      return json({ item })
    }

    return new Response(null, { status: 404 })
  }

  globalThis.fetch = vi.fn(async (url, init = {}) => {
    const parsed = new URL(String(url), 'http://localhost')
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : undefined
    calls.push({ method, path: parsed.pathname, query: parsed.searchParams, body })
    // A slow write, so a test can type again while the request is on its way.
    if (writeDelayMs && method !== 'GET') await new Promise((r) => setTimeout(r, writeDelayMs))
    return handle(method, parsed.pathname, parsed.searchParams, body)
  })

  return {
    db,
    calls,
    cart: (id) => db.carts.find((c) => c.id === id),
    // Requests that changed something, in order.
    writes: () => calls.filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/auth')),
  }
}
