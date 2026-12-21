import { Op, fn, col, literal } from 'sequelize'
import sequelize from '../db/database.js'
import { BuyTransaction, Card, Cart, CartItem, Customer, User } from '../models/index.js'
import { cardSetInclude } from '../utils/cardIncludes.js'
import { parseBodyId, parseId } from '../utils/parseId.js'
import { paginationMeta, parsePagination } from '../utils/pagination.js'
import { USER_PUBLIC_ATTRIBUTES } from '../models/User.js'
import { lockEditableCart } from '../utils/cartLock.js'
import { sendResult } from '../utils/sendResult.js'
import { CUSTOMER_ATTRIBUTES } from '../models/Customer.js'

// Read from the model so this list can't drift from the ENUM.
const CART_STATUSES = Cart.getAttributes().status.values

export async function createCart(req, res) {
    try {
        const customerId = parseBodyId(req.body?.customerId)

        if (customerId === null) {
            return res.status(400).json({
                error: 'customerId must be a positive integer'
            })
        }

        if (customerId && !(await Customer.findByPk(customerId))) {
            return res.status(400).json({
                error: `Customer ${customerId} does not exist`
            })
        }

        const requestedBuyerIds = req.body?.buyerIds ?? []

        if (!Array.isArray(requestedBuyerIds)) {
            return res.status(400).json({
                error: 'buyerIds must be an array of positive integers'
            })
        }

        const parsedBuyerIds = requestedBuyerIds.map(parseBodyId)

        if (parsedBuyerIds.some((id) => id == null)) {
            return res.status(400).json({
                error: 'buyerIds must be an array of positive integers'
            })
        }

        // The worker creating the cart is always a buyer. A Set drops
        // duplicates, e.g. when they also listed themselves in buyerIds.
        const buyerIds = [...new Set([req.user.id, ...parsedBuyerIds])]

        const buyers = await User.findAll({ where: { id: buyerIds } })

        if (buyers.length !== buyerIds.length) {
            return res.status(400).json({
                error: 'One or more buyerIds do not exist'
            })
        }

        // Managed transaction: commits when the callback finishes, rolls back
        // if anything inside throws, a cart never exists without its buyers.
        const cart = await sequelize.transaction(async (transaction) => {
            const newCart = await Cart.create({ customerId }, { transaction })
            await newCart.addBuyers(buyers, { transaction })
            return newCart
        })

        return res.status(201).json({
            cart: { ...cart.toJSON(), buyerIds }
        })

    } catch (error) {
        console.error('Failed to create cart: ', error)
        return res.status(500).json({
            error: 'Failed to create cart'
        })
    }
}

export async function getCart(req, res) {
    try {
        const id = parseId(req.params.id)

        if (!id) {
            return res.status(400).json({
                error: 'Cart ID must be a positive integer'
            })
        }

        const cart = await Cart.findByPk(id, {
            include: [
                { model: Customer, as: 'customer', attributes: CUSTOMER_ATTRIBUTES },
                {
                    model: CartItem,
                    as: 'items',
                    // Each line carries its card (with set and game) so the cart
                    // page needs no second request per card.
                    include: [{ model: Card, include: [cardSetInclude()] }],
                },
                {
                    model: User,
                    as: 'buyers',
                    attributes: USER_PUBLIC_ATTRIBUTES,
                    // Hide the cart_buyers join-table columns on each buyer.
                    through: { attributes: [] },
                },
                // Null until the cart is checked out.
                {
                    model: BuyTransaction,
                    as: 'transaction',
                    include: [{ model: User, as: 'completedBy', attributes: USER_PUBLIC_ATTRIBUTES }],
                },
            ],
            order: [[{ model: CartItem, as: 'items' }, 'id', 'ASC']],
        })

        if (!cart) {
            return res.status(404).json({
                error: `Cart ${id} not found`
            })
        }

        return res.json({ cart })
    }
    catch (error) {
        console.error('Failed to fetch cart: ', error)
        return res.status(500).json({
            error: 'Failed to get cart'
        })
    }
}

export async function getCarts(req, res) {
    try {
        const pagination = parsePagination(req.query)

        if (!pagination) {
            return res.status(400).json({
                error: 'Invalid pagination parameters'
            })
        }

        const { page, limit, offset } = pagination
        const { status } = req.query
        const buyerId = parseId(req.query.buyerId)

        if (status !== undefined &&
            status !== '' &&
            !CART_STATUSES.includes(status)) {
                return res.status(400).json({
                    error: `status must be one of: ${CART_STATUSES.join(', ')}`
                })
            }

        if (buyerId === null) {
            return res.status(400).json({
                error: 'buyerId must be a positive integer'
            })
        }

        const where = {}

        if (status) {
            where.status = status
        }

        // A subquery rather than a join on buyers: a join would add one row
        // per buyer and break the page's count and limit. buyerId is a parsed
        // integer, so interpolating it is safe.
        if (buyerId) {
            where.id = {
                [Op.in]: literal(`(SELECT "cartId" FROM cart_buyers WHERE "userId" = ${buyerId})`),
            }
        }

        const { count, rows } = await Cart.findAndCountAll({
            where,
            include: [{
                model: Customer,
                as: 'customer',
                attributes: ['id', 'firstName', 'lastName'],
            }],
            limit,
            offset,
            order: [['createdAt', 'DESC'], ['id', 'DESC']],
        })

        const summaries = await summarizeCarts(rows.map((cart) => cart.id))

        return res.json({
            data: rows.map((cart) => ({
                ...cart.toJSON(),
                ...summaries.get(cart.id),
            })),
            pagination: paginationMeta(page, limit, count)
        })
    } catch (error) {
        console.error('Failed to fetch carts: ', error)
        return res.status(500).json({
            error: 'Failed to fetch carts'
        })
    }
}

// Buyers, card count and total for a page of carts. Two small queries keyed
// on the page's ids, rather than joins on the page query itself: has-many
// joins multiply rows, which breaks both limit and the total count.
// total is a DECIMAL string, like every money column.
async function summarizeCarts(cartIds) {
    const summaries = new Map(
        cartIds.map((id) => [id, { buyers: [], cardCount: 0, total: '0.00' }])
    )

    if (cartIds.length === 0) {
        return summaries
    }

    const totals = await CartItem.findAll({
        attributes: [
            'cartId',
            [fn('SUM', col('quantity')), 'cardCount'],
            [fn('SUM', literal('"quantity" * "offerPrice"')), 'total'],
        ],
        where: { cartId: cartIds },
        group: ['cartId'],
        raw: true,
    })

    for (const row of totals) {
        const summary = summaries.get(row.cartId)
        summary.cardCount = Number(row.cardCount)
        summary.total = Number(row.total).toFixed(2)
    }

    const withBuyers = await Cart.findAll({
        attributes: ['id'],
        where: { id: cartIds },
        include: [{
            model: User,
            as: 'buyers',
            attributes: USER_PUBLIC_ATTRIBUTES,
            through: { attributes: [] },
        }],
        order: [[{ model: User, as: 'buyers' }, 'id', 'ASC']],
    })

    for (const cart of withBuyers) {
        summaries.get(cart.id).buyers = cart.buyers
    }

    return summaries
}

export async function addCartBuyer(req, res) {
    try {
        const cartId = parseId(req.params.id)
        const userId = parseId(req.params.userId)

        if (!cartId || !userId) {
            return res.status(400).json({
                error: 'Cart ID and user ID must be positive integers'
            })
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { cart, response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            const user = await User.findByPk(userId, {
                attributes: ['id'],
                transaction,
            })

            if (!user) {
                return { status: 404, body: { error: `User ${userId} not found` } }
            }

            // Inserts the cart_buyers row only if it's missing, so adding
            // someone who's already a buyer is a harmless no-op.
            await cart.addBuyer(user, { transaction })

            return { status: 204 }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to add cart buyer: ', error)
        return res.status(500).json({
            error: 'Failed to add cart buyer'
        })
    }
}

export async function removeCartBuyer(req, res) {
    try {
        const cartId = parseId(req.params.id)
        const userId = parseId(req.params.userId)

        if (!cartId || !userId) {
            return res.status(400).json({
                error: 'Cart ID and user ID must be positive integers'
            })
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { cart, response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            if (!(await cart.hasBuyer(userId, { transaction }))) {
                return {
                    status: 404,
                    body: { error: `User ${userId} is not a buyer on cart ${cartId}` },
                }
            }

            if ((await cart.countBuyers({ transaction })) === 1) {
                return {
                    status: 409,
                    body: { error: 'A cart must keep at least one buyer' },
                }
            }

            await cart.removeBuyer(userId, { transaction })

            return { status: 204 }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to remove cart buyer: ', error)
        return res.status(500).json({
            error: 'Failed to remove cart buyer'
        })
    }
}

export async function updateCart(req, res) {
    try {
        const cartId = parseId(req.params.id)

        if (!cartId) {
            return res.status(400).json({
                error: 'Cart ID must be a positive integer'
            })
        }

        const body = req.body ?? {}

        // Strict: silently ignoring e.g. { status: 'completed' } would let a
        // client think it changed something it can't.
        const unknownFields = Object.keys(body).filter((key) => key !== 'customerId')

        if (unknownFields.length > 0) {
            return res.status(400).json({
                error: `Only customerId can be updated (got: ${unknownFields.join(', ')})`
            })
        }

        if (body.customerId === undefined) {
            return res.status(400).json({
                error: 'customerId is required (use null to clear it)'
            })
        }

        // null clears the customer; anything else must be a valid ID.
        let customerId = null

        if (body.customerId !== null) {
            customerId = parseBodyId(body.customerId)

            if (!customerId) {
                return res.status(400).json({
                    error: 'customerId must be a positive integer or null'
                })
            }
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { cart, response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            if (customerId !== null &&
                !(await Customer.findByPk(customerId, { transaction }))) {
                return {
                    status: 400,
                    body: { error: `Customer ${customerId} does not exist` },
                }
            }

            cart.customerId = customerId
            await cart.save({ transaction })

            return { status: 200, body: { cart } }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to update cart: ', error)
        return res.status(500).json({
            error: 'Failed to update cart'
        })
    }
}

export async function deleteCart(req, res) {
    try {
        const cartId = parseId(req.params.id)

        if (!cartId) {
            return res.status(400).json({
                error: 'cartId must be a positive integer'
            })
        }

        const result = await sequelize.transaction(async (transaction) => {
            // Only in-progress carts can be deleted, completed ones are
            // a purchase record.
            const { cart, response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            // ON DELETE CASCADE removes the cart's cart_items and cart_buyers
            // rows in the same statement.
            await cart.destroy({ transaction })

            return { status: 204 }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to delete cart: ', error)
        return res.status(500).json({
            error: 'Failed to delete cart'
        })
    }
}