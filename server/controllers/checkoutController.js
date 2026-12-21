import sequelize from '../db/database.js'
import { BuyTransaction } from '../models/index.js'
import { lockEditableCart } from '../utils/cartLock.js'
import { parseCheckoutBody } from '../utils/checkoutInput.js'
import { parseId } from '../utils/parseId.js'
import { sendResult } from '../utils/sendResult.js'

// Completes a cart: records the buy transaction and marks the cart
// completed, together. The figures are the client's: the negotiated total,
// the bank transfer and store credit amounts, and the payout (which includes
// the store-credit bonus) are stored as submitted. The backend validates
// them and does no pricing math.
export async function checkoutCart(req, res) {
    try {
        const cartId = parseId(req.params.id)

        if (!cartId) {
            return res.status(400).json({
                error: 'cartId must be a positive integer'
            })
        }

        const parsed = parseCheckoutBody(req.body ?? {})

        if (parsed.error) {
            return res.status(400).json({ error: parsed.error })
        }

        const result = await sequelize.transaction(async (transaction) => {
            // Everything that changes a cart takes this same lock first, so
            // a checkout can't interleave with an edit. It also blocks a
            // second checkout: a completed cart gets the 409.
            const { cart, response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            if (cart.customerId === null) {
                return {
                    status: 409,
                    body: { error: 'Cart needs a customer before checkout' },
                }
            }

            if ((await cart.countItems({ transaction })) === 0) {
                return {
                    status: 409,
                    body: { error: "Cart has no items and can't be checked out" }
                }
            }

            const buyTransaction = await BuyTransaction.create({
                cartId,
                customerId: cart.customerId,
                ...parsed.values,
                // From the session, never the body: the server decides who
                // completed it.
                completedById: req.user.id,
                completedAt: new Date(),
            }, { transaction })

            cart.status = 'completed'
            await cart.save({ transaction })

            return { status: 201, body: { transaction: buyTransaction } }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to check out cart: ', error)
        return res.status(500).json({
            error: ('Failed to check out cart')
        })
    }
}
