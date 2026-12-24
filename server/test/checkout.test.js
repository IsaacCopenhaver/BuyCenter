import assert from 'node:assert/strict'
import { beforeEach, describe, it, mock } from 'node:test'

// The controller is exercised against an in-memory stand-in for the database.
// The one real-database behavior it relies on is modelled on purpose: a row
// lock that makes the next transaction wait until the holder finishes. That
// lock is Postgres's job (SELECT ... FOR UPDATE); what these tests pin down is
// that checkout takes it FIRST, checks the cart's contents only after it, and
// writes the transaction row and the cart status together. The figures
// themselves (total, split, payout) are the client's: they are stored as
// submitted, so there is no arithmetic here to test.

const db = {
    cart: null, // { id, status, customerId }
    items: [],
    transactions: [],
    lockQueue: Promise.resolve(),
    failNextInsert: false,
}

function resetDb() {
    db.cart = { id: 7, status: 'in_progress', customerId: 3 }
    db.items = [{ quantity: 2, offerPrice: '30.00' }, { quantity: 1, offerPrice: '40.00' }]
    db.transactions = []
    db.lockQueue = Promise.resolve()
    db.failNextInsert = false
}

// sequelize.transaction(fn): runs fn, releases any lock when it settles, and
// discards writes if it throws.
const fakeSequelize = {
    async transaction(fn) {
        const tx = { releases: [], pending: [], LOCK: { UPDATE: 'UPDATE' } }
        try {
            const result = await fn(tx)
            tx.pending.forEach((apply) => apply())
            return result
        } finally {
            tx.releases.forEach((release) => release())
        }
    },
}

mock.module('../db/database.js', { defaultExport: fakeSequelize })

mock.module('../utils/cartLock.js', {
    namedExports: {
        // Same contract as the real one: wait for the lock, then 404/409 or
        // hand back the cart as it is at that moment.
        async lockEditableCart(cartId, tx) {
            const previous = db.lockQueue
            let release
            db.lockQueue = new Promise((resolve) => { release = resolve })
            tx.releases.push(release)
            await previous

            if (!db.cart || db.cart.id !== cartId) {
                return { response: { status: 404, body: { error: `Cart ${cartId} not found` } } }
            }

            if (db.cart.status !== 'in_progress') {
                return {
                    response: {
                        status: 409,
                        body: { error: `Cart ${cartId} is ${db.cart.status} and can't be changed` },
                    },
                }
            }

            return {
                cart: {
                    get customerId() { return db.cart.customerId },
                    set status(value) { tx.pending.push(() => { db.cart.status = value }) },
                    async save() {},
                    async countItems() { return db.items.length },
                },
            }
        },
    },
})

mock.module('../models/index.js', {
    namedExports: {
        BuyTransaction: {
            async create(values, { transaction }) {
                if (db.failNextInsert) {
                    throw new Error('insert failed')
                }

                const row = { id: db.transactions.length + 1, ...values }
                transaction.pending.push(() => db.transactions.push(row))
                return row
            },
        },
    },
})

const { checkoutCart } = await import('../controllers/checkoutController.js')

function call(body, { id = '7', user = { id: 5 } } = {}) {
    return new Promise((resolve, reject) => {
        const res = {
            statusCode: 200,
            status(code) { this.statusCode = code; return this },
            json(payload) { resolve({ status: this.statusCode, body: payload }) },
            end() { resolve({ status: this.statusCode, body: undefined }) },
        }
        checkoutCart({ params: { id }, body, user }, res).catch(reject)
    })
}

// The page's figures for a $100 cart: $60 by bank transfer, $40 as store
// credit, payout 100 + 15% of 40.
const split = { totalPrice: 100, bankTransferAmount: 60, storeCreditAmount: 40, payoutAmount: 106 }

describe('checkout', () => {
    beforeEach(() => {
        resetDb()
        mock.method(console, 'error', () => {})
    })

    it('records a split payment and completes the cart together', async () => {
        const { status, body } = await call(split)

        assert.equal(status, 201)
        assert.equal(body.transaction.totalPrice, '100.00')
        assert.equal(body.transaction.bankTransferAmount, '60.00')
        assert.equal(body.transaction.storeCreditAmount, '40.00')
        assert.equal(body.transaction.payoutAmount, '106.00')
        assert.equal(body.transaction.cartId, 7)
        assert.equal(body.transaction.customerId, 3)
        assert.equal(body.transaction.completedById, 5)
        assert.equal(db.cart.status, 'completed')
        assert.equal(db.transactions.length, 1)
    })

    it('handles bank-only and credit-only', async () => {
        const bank = await call({ totalPrice: 100, bankTransferAmount: 100, storeCreditAmount: 0, payoutAmount: 100 })
        assert.equal(bank.status, 201)
        assert.equal(bank.body.transaction.storeCreditAmount, '0.00')

        resetDb()
        const credit = await call({ totalPrice: 100, bankTransferAmount: 0, storeCreditAmount: 100, payoutAmount: 115 })
        assert.equal(credit.status, 201)
        assert.equal(credit.body.transaction.bankTransferAmount, '0.00')
    })

    // The frontend is the authority for the figures: a negotiated total, a
    // different bonus -- the backend validates the input and stores what it
    // is given, it never recalculates or overrides. (The cart's items add up
    // to 100.00 in every case below, and the backend never looks at that.)
    it('stores the submitted figures as sent, without recalculating them', async () => {
        const cases = [
            ['a negotiated total that is not the sum of the items',
                { totalPrice: 80, bankTransferAmount: 80, storeCreditAmount: 0, payoutAmount: 80 }],
            ['a payout with a different bonus than 15%',
                { totalPrice: 100, bankTransferAmount: 60, storeCreditAmount: 40, payoutAmount: 108.5 }],
            ['a payout below the total',
                { totalPrice: 100, bankTransferAmount: 100, storeCreditAmount: 0, payoutAmount: 90 }],
            ['a free buy',
                { totalPrice: 0, bankTransferAmount: 0, storeCreditAmount: 0, payoutAmount: 0 }],
        ]

        for (const [name, figures] of cases) {
            resetDb()
            const { status, body } = await call(figures)

            assert.equal(status, 201, name)
            assert.equal(Number(body.transaction.totalPrice), figures.totalPrice, name)
            assert.equal(Number(body.transaction.bankTransferAmount), figures.bankTransferAmount, name)
            assert.equal(Number(body.transaction.storeCreditAmount), figures.storeCreditAmount, name)
            assert.equal(Number(body.transaction.payoutAmount), figures.payoutAmount, name)
        }
    })

    it('takes who completed it from the session, not the body', async () => {
        const { status } = await call({ ...split, completedById: 99 })
        assert.equal(status, 400)

        resetDb()
        const ok = await call(split, { user: { id: 11 } })
        assert.equal(ok.body.transaction.completedById, 11)
    })

    it('rejects invalid input with 400 before touching the cart', async () => {
        for (const body of [
            {},
            { totalPrice: 100, bankTransferAmount: 60, storeCreditAmount: 40 }, // no payout
            { bankTransferAmount: 60, storeCreditAmount: 40, payoutAmount: 106 }, // no total
            { ...split, totalPrice: '100' },
            { ...split, payoutAmount: null },
            { ...split, bankTransferAmount: -60 },
            { ...split, storeCreditAmount: -0.01 },
            { ...split, bankTransferAmount: 60.005 },
            { ...split, bankTransferAmount: 10 }, // 10 + 40 is not 100
            { ...split, storeCreditAmount: 41 }, // 60 + 41 is not 100
            { ...split, payoutAmount: 106.123 },
            { ...split, totalPrice: 100000000 }, // past NUMERIC(10,2)
            { ...split, totalPrice: Number.NaN },
            { paymentType: 'bank_transfer', totalPrice: 100, payoutAmount: 100 },
            { ...split, paymentType: 'bank_transfer' },
        ]) {
            assert.equal((await call(body)).status, 400, JSON.stringify(body))
        }

        assert.equal((await call(split, { id: 'abc' })).status, 400)
        assert.equal(db.cart.status, 'in_progress')
        assert.equal(db.transactions.length, 0)
    })

    it('answers 404 for a cart that does not exist', async () => {
        assert.equal((await call(split, { id: '8' })).status, 404)
    })

    it('needs a customer and at least one item', async () => {
        db.cart.customerId = null
        assert.match((await call(split)).body.error, /customer/)

        resetDb()
        db.items = []
        assert.match((await call(split)).body.error, /no items/)
        assert.equal(db.transactions.length, 0)
    })

    it('a duplicate checkout is a 409 and records one transaction', async () => {
        assert.equal((await call(split)).status, 201)

        const second = await call(split)
        assert.equal(second.status, 409)
        assert.match(second.body.error, /completed/)
        assert.equal(db.transactions.length, 1)
    })

    it('two checkouts at once: exactly one wins', async () => {
        const results = await Promise.all([call(split), call(split), call(split)])

        assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409])
        assert.equal(db.transactions.length, 1)
    })

    it('checks the cart after taking the lock, so an edit that landed first counts', async () => {
        // Another request holds the cart lock and empties the cart; checkout
        // waits for it, then must see the empty cart rather than a stale one.
        let releaseEditor
        const editorHoldsLock = new Promise((resolve) => { releaseEditor = resolve })
        const editor = fakeSequelize.transaction(async (tx) => {
            const { lockEditableCart } = await import('../utils/cartLock.js')
            await lockEditableCart(7, tx)
            await editorHoldsLock
            db.items = [] // the edit
        })

        await new Promise((resolve) => setImmediate(resolve))
        const checkout = call(split)
        await new Promise((resolve) => setImmediate(resolve))
        releaseEditor()
        await editor

        const { status, body } = await checkout
        assert.equal(status, 409)
        assert.match(body.error, /no items/)
        assert.equal(db.transactions.length, 0)
    })

    it('a failed insert leaves the cart in progress', async () => {
        db.failNextInsert = true
        const { status } = await call(split)

        assert.equal(status, 500)
        assert.equal(db.cart.status, 'in_progress')
        assert.equal(db.transactions.length, 0)

        // And the lock was released: a retry goes through.
        db.failNextInsert = false
        assert.equal((await call(split)).status, 201)
    })
})
