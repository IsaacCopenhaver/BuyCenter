import { Router } from 'express'
import { getSets } from '../controllers/catalogController.js'

const router = Router()

router.get('/', getSets)

export default router