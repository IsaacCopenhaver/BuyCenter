import { CardSet, Game } from '../models/index.js'

// The set and game a card belongs to, for display. Shared so the card search
// and the cart responses describe a card's set/game in exactly one shape.
// belongsTo joins return one row per card, so counts and limits stay correct.
// `where` narrows on the set (e.g. { gameId }) and, like any required include,
// drops cards that don't match it.
export function cardSetInclude(where) {
    return {
        model: CardSet,
        attributes: ['id', 'name'],
        include: [{ model: Game, attributes: ['id', 'name'] }],
        ...(where && { where }),
    }
}
