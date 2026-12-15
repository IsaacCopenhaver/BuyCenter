import { Router } from 'express'
import authRouter from './auth.js'
import { requireAuth } from '../middleware/requireAuth.js'
import cardsRouter from './cards.js'
import gamesRouter from './games.js'
import setsRouter from './sets.js'
import cartsRouter from './carts.js'
import usersRouter from './users.js'
import customersRouter from './customers.js'

// Every API endpoint hangs off this router.
const router = Router()

// Public. Login has to answer someone who isn't signed in yet, so this is
// mounted above the guard -- the auth router protects its own routes.
router.use('/auth', authRouter)

// --- everything below this line requires a session ---
// To add a resource: create routes/<thing>.js, then mount it *under* this
// line. It's guarded by default; a new router only reaches an anonymous
// caller if someone deliberately moves it above the guard.
router.use(requireAuth)

// Protected catalog lookup routes
router.use('/games', gamesRouter)
router.use('/sets', setsRouter)

// Protected card routes
router.use('/cards', cardsRouter)

// Protected cart routes
router.use('/carts', cartsRouter)

// Protected user routes
router.use('/users', usersRouter)

// Protected customer routes
router.use('/customers', customersRouter)

export default router
