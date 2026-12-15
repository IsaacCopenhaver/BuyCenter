import { Router } from 'express'
import { getGames } from '../controllers/catalogController.js'

const router = Router()

router.get('/', getGames)

export default router