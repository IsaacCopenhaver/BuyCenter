import { conditionLabel, money, priceGrid } from '@/shared/data/catalog.js'
import { offerFor, suggestionNote } from '@/shared/data/offers.js'
import './PriceGrid.css'

/**
 * Buy price and on-hand count for every printing and condition of one card.
 *
 * This is the table a buyer reads to find the row and column the card in
 * their hand actually sits in, so each cell is also the fastest way to add
 * that exact combination -- clicking one adds at that printing and condition
 * rather than making them add the default and correct it twice.
 *
 * A cell shows the stored buy price when there is one. Where there isn't, it
 * shows the default offer (half of Near Mint market, $0 otherwise) in italics,
 * so a price someone set and a price the app worked out look different.
 */
function PriceGrid({ card, printings, quantity, onAdd }) {
  const { conditions, rows } = priceGrid(card, printings)

  return (
    <div className="grid-wrap">
      <table className="price-grid">
        <caption className="muted">
          Buy price and on-hand count, by printing and condition
          {onAdd &&
            ` — click a price to add ${quantity > 1 ? `${quantity} of ` : ''}that combination`}
          . Italic prices are suggested offers, not stored buy prices.
        </caption>
        <thead>
          <tr>
            <th scope="col">Printing</th>
            {conditions.map((condition) => (
              <th key={condition.code} scope="col" title={condition.label}>
                {condition.code === 'GRADED' ? 'Graded' : condition.code}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.card.printing}
              className={row.card.printing === card.printing ? 'is-current' : ''}
            >
              <th scope="row">{row.card.printing}</th>
              {row.cells.map((cell) => {
                const offer = offerFor(row.card, cell.condition)
                const stockText = cell.stock != null ? `, ${cell.stock} on hand` : ''
                const priceText = `${money(offer.amount)}${offer.suggested ? ' suggested' : ''}`
                const label = `${row.card.name}, ${row.card.printing}, ${conditionLabel(cell.condition)}: ${priceText}${stockText}`
                const priceClass = `grid-price${offer.suggested ? ' is-suggested' : ''}`
                const note = offer.suggested ? suggestionNote(cell.condition) : undefined

                return (
                  <td key={cell.condition} className={cell.stock === 0 ? 'is-empty' : ''}>
                    {onAdd && offer.amount != null ? (
                      <button
                        type="button"
                        className="grid-cell"
                        onClick={() => onAdd(row.card, { condition: cell.condition })}
                        aria-label={`Add ${quantity} — ${label}`}
                        title={note}
                      >
                        <span className={priceClass}>{money(offer.amount)}</span>
                        <span className="grid-stock">{cell.stock}</span>
                      </button>
                    ) : (
                      <span className="grid-cell is-static" aria-label={label} title={note}>
                        <span className={priceClass}>{money(offer.amount)}</span>
                        <span className="grid-stock">{cell.stock}</span>
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default PriceGrid
