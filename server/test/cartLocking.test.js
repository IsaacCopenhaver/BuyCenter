import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

// Every request that changes a cart, its lines, its buyers, or its customer
// must take the cart row lock first (lockEditableCart). The lock is what makes
// checkout's total trustworthy: nothing can change the items between "read
// them" and "mark the cart completed". This reads the source of each cart
// mutation and fails if a new one forgets the lock, or takes it after it has
// already read or written something.

const read = (file) => readFileSync(new URL(`../controllers/${file}`, import.meta.url), 'utf8')

// The text of `export async function name(...) { ... }` up to the next
// top-level export or function.
function handlerSource(source, name) {
    const start = source.indexOf(`export async function ${name}(`)
    assert.notEqual(start, -1, `${name} not found`)
    const rest = source.slice(start + 1)
    const next = rest.search(/\n(export )?(async )?function /)
    return next === -1 ? rest : rest.slice(0, next)
}

// The text of a call from its opening parenthesis to the matching one.
function callText(source, openIndex) {
    let depth = 0

    for (let i = openIndex; i < source.length; i++) {
        if (source[i] === '(') depth++
        if (source[i] === ')' && --depth === 0) return source.slice(openIndex, i + 1)
    }

    return source.slice(openIndex)
}

const MUTATIONS = [
    ['cartController.js', 'addCartBuyer'],
    ['cartController.js', 'removeCartBuyer'],
    ['cartController.js', 'updateCart'],
    ['cartController.js', 'deleteCart'],
    ['cartItemController.js', 'addCartItem'],
    ['cartItemController.js', 'updateCartItem'],
    ['cartItemController.js', 'bulkUpdateCartItems'],
    ['cartItemController.js', 'deleteCartItem'],
    ['checkoutController.js', 'checkoutCart'],
]

describe('cart locking', () => {
    for (const [file, name] of MUTATIONS) {
        it(`${name} locks the cart before touching anything else`, () => {
            const source = handlerSource(read(file), name)
            const body = source.slice(source.indexOf('sequelize.transaction('))

            assert.ok(body.includes('lockEditableCart('), `${name} never calls lockEditableCart`)

            const lock = body.indexOf('lockEditableCart(')
            const before = body.slice(0, lock).search(/\b(findByPk|findAll|findOne|count\w*|create|destroy|save|update)\(/)

            assert.equal(before, -1, `${name} reads or writes before it takes the lock`)
        })

        it(`${name} passes its transaction to every query after the lock`, () => {
            const source = handlerSource(read(file), name)
            const body = source.slice(source.indexOf('lockEditableCart('))
            const queries = /\b(Customer|User|Card|CartItem|BuyTransaction|cart|item|duplicate|existing)\.(findByPk|findAll|findOne|count\w*|create|destroy|save|has\w+|add\w+|remove\w+)\(/g

            for (const match of body.matchAll(queries)) {
                const call = callText(body, match.index + match[0].length - 1)
                assert.match(call, /transaction/, `${name}: ${match[0]}...) runs outside the transaction`)
            }
        })
    }

    it('lists every route that changes a cart', () => {
        const routes = readFileSync(new URL('../routes/carts.js', import.meta.url), 'utf8')
        const mutating = [...routes.matchAll(/router\.(post|put|patch|delete)\('([^']*)',\s*(\w+)/g)].map((m) => m[3])
        const covered = new Set(MUTATIONS.map(([, name]) => name))

        // createCart makes a new cart nobody else can hold yet: nothing to lock.
        for (const handler of mutating.filter((h) => h !== 'createCart')) {
            assert.ok(covered.has(handler), `${handler} changes a cart but is not in the locking audit`)
        }
    })
})
