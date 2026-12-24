import { CardSet, Game } from '../models/index.js'
import { parseId } from '../utils/parseId.js'

// Lookup lists for the search filters. Not paginated on purpose: a dropdown
// needs every option, and these are small reference tables.

export async function getGames(req, res) {
    try {
        const games = await Game.findAll({
            attributes: ['id', 'name'],
            order: [['name', 'ASC'], ['id', 'ASC']],
        })

        return res.json({ data: games })
    } catch (error) {
        console.error('Failed to fetch games:', error)
        return res.status(500).json({
            error: 'Failed to fetch games'
        })
    }
}

export async function getSets(req, res) {
    try {
        const gameId = parseId(req.query.gameId)

        if (gameId === null) {
            return res.status(400).json({
                error: 'gameId must be a positive integer'
            })
        }

        const sets = await CardSet.findAll({
            where: gameId ? { gameId } : {},
            attributes: ['id', 'name', 'gameId'],
            order: [['name', 'ASC'], ['id', 'ASC']],
        })

        return res.json({ data: sets })
    } catch (error) {
        console.error('Failed to fetch sets:', error)
        return res.status(500).json({
            error: 'Failed to fetch sets'
        })
    }
}