import { parseMoney } from './money.js'

// What a checkout request must contain. The client works out the figures
// (the negotiated total, how it is split between the two payment methods,
// and the payout including the store-credit bonus); the server stores them.
export const CHECKOUT_FIELDS = [
    'totalPrice',
    'bankTransferAmount',
    'storeCreditAmount',
    'payoutAmount',
]

// Validates the checkout body, which is data integrity, not pricing: exactly
// these fields, each a non-negative number with at most 2 decimals that fits
// the DECIMAL(10, 2) column, and the two payment amounts must add up to the
// submitted total (a buy is paid in full, however it is split).
//
// It does NOT compare the total with the cart's items or work out the bonus:
// the frontend is the authority for the figures, and the backend persists
// what it was given. The payout is stored as sent.
//
// Returns { values } (DECIMAL strings, ready to store) or { error } for a 400.
export function parseCheckoutBody(body) {
    const unknown = Object.keys(body).filter((key) => !CHECKOUT_FIELDS.includes(key))

    if (unknown.length > 0) {
        return {
            error: `Only ${CHECKOUT_FIELDS.join(', ')} are accepted (got: ${unknown.join(', ')})`,
        }
    }

    const values = {}

    for (const field of CHECKOUT_FIELDS) {
        const amount = parseMoney(body[field])

        if (amount === null) {
            return {
                error: `${CHECKOUT_FIELDS.join(', ')} are required, non-negative numbers with at most 2 decimals`,
            }
        }

        values[field] = amount
    }

    // Whole cents, so float noise can't make 0.1 + 0.2 miss 0.3.
    const cents = (decimal) => Math.round(Number(decimal) * 100)

    if (cents(values.bankTransferAmount) + cents(values.storeCreditAmount) !== cents(values.totalPrice)) {
        return {
            error: 'bankTransferAmount and storeCreditAmount must add up to totalPrice',
        }
    }

    return { values }
}
