import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CHECKOUT_FIELDS, parseCheckoutBody } from '../utils/checkoutInput.js'

const good = { totalPrice: 100, bankTransferAmount: 60, storeCreditAmount: 40, payoutAmount: 106 }

describe('parseCheckoutBody', () => {
    it('returns the figures as DECIMAL strings, untouched', () => {
        assert.deepEqual(parseCheckoutBody(good), {
            values: {
                totalPrice: '100.00',
                bankTransferAmount: '60.00',
                storeCreditAmount: '40.00',
                payoutAmount: '106.00',
            },
        })
    })

    it('does not look at the payout: any non-negative payout is stored as sent', () => {
        for (const payoutAmount of [0, 90, 100, 106, 108.5, 250]) {
            assert.equal(parseCheckoutBody({ ...good, payoutAmount }).values.payoutAmount, payoutAmount.toFixed(2))
        }
    })

    it('accepts bank-only, credit-only, split and a free buy', () => {
        for (const body of [
            { totalPrice: 100, bankTransferAmount: 100, storeCreditAmount: 0, payoutAmount: 100 },
            { totalPrice: 100, bankTransferAmount: 0, storeCreditAmount: 100, payoutAmount: 115 },
            good,
            { totalPrice: 0, bankTransferAmount: 0, storeCreditAmount: 0, payoutAmount: 0 },
        ]) {
            assert.ok(parseCheckoutBody(body).values, JSON.stringify(body))
        }
    })

    it('requires the payment amounts to add up to the total, in whole cents', () => {
        assert.ok(parseCheckoutBody({ ...good, totalPrice: 0.3, bankTransferAmount: 0.1, storeCreditAmount: 0.2 }).values)
        assert.ok(parseCheckoutBody({ ...good, totalPrice: 19.99, bankTransferAmount: 9.99, storeCreditAmount: 10 }).values)
        assert.match(parseCheckoutBody({ ...good, storeCreditAmount: 40.01 }).error, /add up to totalPrice/)
        assert.match(parseCheckoutBody({ ...good, bankTransferAmount: 59.99 }).error, /add up to totalPrice/)
    })

    it('rejects anything that is not a non-negative number with at most 2 decimals', () => {
        for (const bad of ['100', null, undefined, true, [], {}, -1, Number.NaN, Infinity, 10.005, 100000000]) {
            for (const field of CHECKOUT_FIELDS) {
                assert.ok(parseCheckoutBody({ ...good, [field]: bad }).error, `${field}: ${String(bad)}`)
            }
        }
    })

    it('rejects a missing field and an unknown one', () => {
        for (const field of CHECKOUT_FIELDS) {
            const { [field]: _removed, ...rest } = good
            assert.ok(parseCheckoutBody(rest).error, `missing ${field}`)
        }

        assert.match(parseCheckoutBody({ ...good, paymentType: 'bank_transfer' }).error, /paymentType/)
        assert.match(parseCheckoutBody({ ...good, completedById: 1 }).error, /completedById/)
    })
})
