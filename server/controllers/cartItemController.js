import { Op } from 'sequelize'
import sequelize from '../db/database.js'
import { Card, CartItem } from '../models/index.js'
import { lockEditableCart } from '../utils/cartLock.js'
import { sendResult } from '../utils/sendResult.js'
import { parseBodyId, parseId } from '../utils/parseId.js'
import { parseMoney } from '../utils/money.js'

// Read from the model so this list can't drift from the ENUM.
const CONDITIONS = CartItem.getAttributes().condition.values

export async function updateCartItem(req, res) {
    try {
        const cartId = parseId(req.params.id)
        const itemId = parseId(req.params.itemId)

        if (!cartId || !itemId) {
            return res.status(400).json({
                error: 'Cart ID and item ID must be positive integers'
            })
        }

        const body = req.body ?? {}

        // Changing the card makes it a different item: remove + add instead
        if (body.cardId !== undefined) {
            return res.status(400).json({
                error: "cardId can't be changed. Remove the item and add a new one"
            })
        }

        const { error, values } = validateItemFields(body, { partial: true })

        if (error) {
            return res.status(400).json({ error })
        }

        if (Object.keys(values).length === 0) {
            return res.status(400).json({ error: 'Nothing to update' })
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            // Scoped to the cart in the URL, so an item from another cart
            // can't be edited through this one.
            const item = await CartItem.findOne({
                where: { id: itemId, cartId },
                transaction,
            })

            if (!item) {
                return {
                    status: 404,
                    body: { error: `Item ${itemId} not found in cart ${cartId}` },
                }
            }

            // Apply the edit in memory; save() later writes only changed columns.
            item.set(values)

            // Merge rule, checked against the item's values after the edit.
            // findAll, not findOne: rows from before the merge rule existed
            // may already be duplicates of each other.
            const duplicates = await CartItem.findAll({
                where: {
                    id: { [Op.ne]: item.id },
                    cartId,
                    cardId: item.cardId,
                    printing: item.printing,
                    condition: item.condition,
                    offerPrice: item.offerPrice,
                    grade: null,
                },
                transaction,
            })

            // Keep the edited row (the one in the URL); absorb the others.
            for (const duplicate of duplicates) {
                item.quantity += duplicate.quantity
                await duplicate.destroy({ transaction })
            }

            await item.save({ transaction })

            return { status: 200, body: { item } }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to update cart item: ', error)
        return res.status(500).json({
            error: 'Failed to update cart item'
        })
    }
}

// Validates the item fields shared by POST and PATCH. Pure: no DB, no req/res.
// partial: false (POST) -> every field is required.
// partial: true (PATCH) -> a missing field is skipped (left unchanged), but a
// present one, including null, must be valid.
// Returns { error } for the first failing rule, otherwise { values } holding
// only the fields that were present, already cleaned.
function validateItemFields(body, { partial }) {
    const shouldCheck = (field) => !partial || body[field] !== undefined
    const values = {}

    if (body.grade != null) {
        return { error: 'Graded items are not supported yet' }
    }

    if (shouldCheck('printing')) {
        const { printing } = body

        if (typeof printing !== 'string' || printing.trim() === '') {
            return { error: 'printing is required' }
        }

        values.printing = printing.trim()
    }

    if (shouldCheck('condition')) {
        if (!CONDITIONS.includes(body.condition)) {
            return { error: `condition must be one of: ${CONDITIONS.join(', ')}` }
        }

        values.condition = body.condition
    }

    if (shouldCheck('quantity')) {
        // Same rule as an ID: a positive integer sent as a JSON number.
        const quantity = parseBodyId(body.quantity)

        if (!quantity) {
            return { error: 'quantity must be a positive integer' }
        }

        values.quantity = quantity
    }

    if (shouldCheck('offerPrice')) {
        const offerPrice = parseMoney(body.offerPrice)

        if (offerPrice === null) {
            return {
                error: 'offer price must be a non-negative number with at most 2 decimals'
            }
        }

        values.offerPrice = offerPrice
    }

    return { values }
}

export async function addCartItem(req, res) {
    try {
        const cartId = parseId(req.params.id)

        if (!cartId) {
            return res.status(400).json({
                error: 'Cart ID must be a positive integer'
            })
        }

        const body = req.body ?? {}
        const { error, values } = validateItemFields(body, { partial: false })

        if (error) {
            return res.status(400).json({ error })
        }

        const { cardId } = body

        if (typeof cardId !== 'string' || cardId === '') {
            return res.status(400).json({ error: 'cardId is required' })
        }

        const { printing, condition, quantity, offerPrice } = values

        // Cards are read-only here (no catalog CRUD), so this check can sit
        // outside the transaction.
        if (!(await Card.findByPk(cardId))) {
            return res.status(400).json({
                error: `Card ${cardId} does not exist`
            })
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            // Merge rule: same card + printing + condition + price.
            const existing = await CartItem.findOne({
                where: {
                    cartId,
                    cardId,
                    printing: printing.trim(),
                    condition,
                    offerPrice,
                    grade: null,
                },
                order: [['id', 'ASC']],
                transaction,
            })

            if (existing) {
                // Safe read-modify-write: the cart lock means no one else can
                // change this cart's items until we commit.
                existing.quantity += quantity
                await existing.save({ transaction })
                return { status: 200, body: { item: existing } }
            }

            const item = await CartItem.create({
                cartId,
                cardId,
                printing: printing.trim(),
                condition,
                quantity,
                offerPrice,
            }, { transaction })

            return { status: 201, body: { item } }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to add cart item: ', error)
        return res.status(500).json({
            error: 'Failed to add cart item'
        })
    }
}

const MAX_BULK_ITEMS = 200
const BULK_FIELDS = ['id', 'offerPrice', 'condition', 'printing']

// Changes several lines of one cart in a single transaction, so "set the
// whole cart to $X" and its undo either land together or not at all.
// Body: { items: [{ id, offerPrice?, condition?, printing? }, ...] }
// Unlike PATCH on one item this does not merge lines that end up identical:
// an undo has to put every row back under the id it was snapshotted with.
export async function bulkUpdateCartItems(req, res) {
    try {
        const cartId = parseId(req.params.id)

        if (!cartId) {
            return res.status(400).json({
                error: 'Cart ID must be a positive integer'
            })
        }

        const entries = req.body?.items

        if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_BULK_ITEMS) {
            return res.status(400).json({
                error: `items must be an array of 1 to ${MAX_BULK_ITEMS} entries`
            })
        }

        const changes = []

        for (const entry of entries) {
            if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
                return res.status(400).json({ error: 'Each entry must be an object' })
            }

            const unknownFields = Object.keys(entry).filter((key) => !BULK_FIELDS.includes(key))

            if (unknownFields.length > 0) {
                return res.status(400).json({
                    error: `Only ${BULK_FIELDS.join(', ')} are accepted (got: ${unknownFields.join(', ')})`
                })
            }

            const id = parseBodyId(entry.id)

            if (!id) {
                return res.status(400).json({ error: 'Each entry needs a positive integer id' })
            }

            const { error, values } = validateItemFields(entry, { partial: true })

            if (error) {
                return res.status(400).json({ error })
            }

            if (Object.keys(values).length === 0) {
                return res.status(400).json({ error: `Nothing to update for item ${id}` })
            }

            changes.push({ id, values })
        }

        if (new Set(changes.map((change) => change.id)).size !== changes.length) {
            return res.status(400).json({ error: 'Each item may appear only once' })
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            // Scoped to the cart in the URL, like the single-item routes.
            const items = await CartItem.findAll({
                where: { cartId, id: changes.map((change) => change.id) },
                transaction,
            })

            if (items.length !== changes.length) {
                return {
                    status: 404,
                    body: { error: `One or more items were not found in cart ${cartId}` },
                }
            }

            const byId = new Map(items.map((item) => [item.id, item]))

            for (const { id, values } of changes) {
                const item = byId.get(id)
                item.set(values)
                await item.save({ transaction })
            }

            return { status: 204 }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to bulk update cart items: ', error)
        return res.status(500).json({
            error: 'Failed to update cart items'
        })
    }
}

export async function deleteCartItem(req, res) {
    try {
        const cartId = parseId(req.params.id)
        const itemId = parseId(req.params.itemId)

        if (!cartId || !itemId) {
            return res.status(400).json({
                error: 'CartId and item ID must be positive integers'
            })
        }

        const result = await sequelize.transaction(async (transaction) => {
            const { response } = await lockEditableCart(cartId, transaction)

            if (response) {
                return response
            }

            // One DELETE ... WHERE id AND cartId; returns how many rows it removed.
            // Scoped to the cart, like PATCH.
            const deletedCount = await CartItem.destroy({
                where: { id: itemId, cartId },
                transaction,
            })

            if (deletedCount === 0) {
                return {
                    status: 404,
                    body: { error: `Item ${itemId} not found in cart ${cartId}` },
                }
            }

            return { status: 204 }
        })

        return sendResult(res, result)
    } catch (error) {
        console.error('Failed to delete cart item: ', error)
        return res.status(500).json({
            error: 'Failed to delete cart item'
        })
    }
}