import { describe, expect, it } from 'vitest'
import {
  STORE_CREDIT_BONUS,
  cartCardCount,
  cartTotal,
  distributeTotal,
  isMoneyAmount,
  lineTotal,
  payoutFor,
} from '@/shared/data/store.jsx'

const cents = (n) => Math.round(n * 100)
const items = (...pairs) => pairs.map(([quantity, offerPrice]) => ({ quantity, offerPrice }))
const sumOf = (its, offers) => its.reduce((s, it, i) => s + cents(offers[i]) * it.quantity, 0)

describe('line and cart totals', () => {
  // These go through integer cents; multiplying dollars gives 7.350000000000001.
  it('multiplies a line without float drift', () => {
    expect(lineTotal({ quantity: 3, offerPrice: 2.45 })).toBe(7.35)
    expect(lineTotal({ quantity: 7, offerPrice: 0.1 })).toBe(0.7)
  })

  it('sums a cart without float drift', () => {
    const cart = { items: items([3, 2.45], [1, 0.1], [1, 0.2]) }
    expect(cartTotal(cart)).toBe(7.65)
  })

  it('does not accumulate error over a long cart', () => {
    const cart = {
      items: Array.from({ length: 60 }, (_, i) => ({
        quantity: (i % 7) + 1,
        offerPrice: 0.01 * ((i % 13) + 1),
      })),
    }
    expect(Number.isInteger(cents(cartTotal(cart)))).toBe(true)
  })

  it('counts cards rather than lines', () => {
    expect(cartCardCount({ items: items([3, 1], [4, 1]) })).toBe(7)
  })

  it('totals an empty cart at zero', () => {
    expect(cartTotal({ items: [] })).toBe(0)
  })
})

describe('distributeTotal weights by line value', () => {
  it('splits the change 25/50/25 across a $5, $10 and $5 card', () => {
    const { offers, exact } = distributeTotal(items([1, 5], [1, 10], [1, 5]), 25)
    expect(offers).toEqual([6.25, 12.5, 6.25])
    expect(exact).toBe(true)
  })

  it('scales every offer by the same factor', () => {
    expect(distributeTotal(items([1, 10], [1, 20]), 60).offers).toEqual([20, 40])
    expect(distributeTotal(items([1, 10], [1, 20]), 15).offers).toEqual([5, 10])
  })

  it('gives a line of four, four times the weight of a line of one', () => {
    expect(distributeTotal(items([4, 10], [1, 10]), 100).offers).toEqual([20, 20])
  })

  it('falls back to an even split when the cart is worth nothing', () => {
    const { offers } = distributeTotal(items([1, 0], [1, 0]), 50)
    expect(offers).toEqual([25, 25])
  })

  it('leaves a free card free when the rest is scaled', () => {
    expect(distributeTotal(items([1, 0], [1, 10]), 20).offers[0]).toBe(0)
  })

  it('zeroes every line for a target of zero', () => {
    expect(distributeTotal(items([2, 5], [3, 7]), 0).offers).toEqual([0, 0])
  })

  it('clamps a negative target to zero', () => {
    expect(distributeTotal(items([1, 5]), -10).offers).toEqual([0])
  })

  it('reports inexact rather than silently rounding', () => {
    // One line of three cards can only make multiples of three cents.
    const { exact, achieved } = distributeTotal(items([3, 1]), 3.01)
    expect(exact).toBe(false)
    expect(Math.abs(cents(achieved) - 301)).toBeLessThanOrEqual(2)
  })

  it('holds its invariants across 2000 random carts', () => {
    for (let n = 0; n < 2000; n++) {
      const its = Array.from({ length: 1 + Math.floor(Math.random() * 5) }, () => ({
        quantity: 1 + Math.floor(Math.random() * 12),
        offerPrice: Math.round(Math.random() * 30000) / 100,
      }))
      const target = Math.round(Math.random() * 120000) / 100
      const { offers, achieved, exact } = distributeTotal(its, target)

      expect(offers.every((o) => o >= 0)).toBe(true)
      expect(sumOf(its, offers)).toBe(cents(achieved))
      if (exact) expect(cents(achieved)).toBe(cents(target))
    }
  })
})

describe('payout applies the bonus to the credit portion only', () => {
  it('grosses up $60 of credit to $69', () => {
    const p = payoutFor({ bank_transfer: 40, store_credit: 60 })
    expect(p.allocated).toBe(100)
    expect(p.creditValue).toBe(69)
    expect(p.bonus).toBe(9)
    expect(p.handedOver).toBe(109)
  })

  it('pays a bank transfer at face value', () => {
    const p = payoutFor({ bank_transfer: 100, store_credit: 0 })
    expect(p.handedOver).toBe(100)
    expect(p.bonus).toBe(0)
  })

  it('pays $115 on a $100 buy taken entirely as credit', () => {
    expect(payoutFor({ bank_transfer: 0, store_credit: 100 }).handedOver).toBe(115)
  })

  it('rounds the bonus to the cent', () => {
    expect(payoutFor({ store_credit: 33.33 }).bonus).toBe(5) // 499.95 cents -> 500
    expect(payoutFor({ store_credit: 0.03 }).bonus).toBe(0) // 0.45 cents
    expect(payoutFor({ store_credit: 19.99 }).bonus).toBe(3) // 299.85 cents -> 300
  })

  // Characterization, not a rule: the bonus is the credit times 1.15 in
  // floating point, rounded to the cent -- unchanged from the original code.
  // A bonus that lands on exactly half a cent rounds up or down depending on
  // float noise (both of these are half a cent). Whether to round those
  // consistently is Isaac's call (README, "Known gaps"); if it changes, these
  // two expectations are the ones to update.
  it('keeps the original rounding where the bonus is exactly half a cent', () => {
    expect(payoutFor({ store_credit: 42.5 }).bonus).toBe(6.37) // 6.375, rounds down
    expect(payoutFor({ store_credit: 0.1 }).bonus).toBe(0.02) // 0.015, rounds up
  })

  it('is exact in cents where float dollars are not', () => {
    // 0.29 * 1.15 and 1.005 * 100 are the classic float traps.
    expect(payoutFor({ bank_transfer: 0.29, store_credit: 0.7 }).allocated).toBe(0.99)
    expect(payoutFor({ store_credit: 19.99 }).handedOver).toBe(22.99)
  })

  it('treats a blank or half-typed amount as zero', () => {
    expect(payoutFor({ bank_transfer: '', store_credit: '' }).handedOver).toBe(0)
    expect(payoutFor({ bank_transfer: '12.', store_credit: '' }).allocated).toBe(12)
  })

  it('pays nothing for an empty allocation', () => {
    expect(payoutFor({}).handedOver).toBe(0)
  })

  it('uses a 15% bonus', () => {
    expect(STORE_CREDIT_BONUS).toBe(0.15)
  })
})

describe('isMoneyAmount', () => {
  it('accepts blank and amounts of at most 2 decimals', () => {
    for (const ok of ['', '0', '12', '12.5', '12.50', '0.01', '1e2'])
      expect(isMoneyAmount(ok)).toBe(true)
  })

  it('rejects negatives, 3+ decimals and non-numbers', () => {
    for (const bad of ['-1', '12.505', '0.001', 'abc', 'Infinity'])
      expect(isMoneyAmount(bad)).toBe(false)
  })
})
