import CardImage from '@/shared/ui/CardImage.jsx'
import NumberField from '@/shared/ui/NumberField.jsx'
import {
  CONDITIONS,
  conditionLabel,
  gradeLabel,
  isGraded,
  money,
  setFor,
} from '@/shared/data/catalog.js'
import { suggestedOffer } from '@/shared/data/offers.js'
import { lineTotal } from '@/shared/data/store.jsx'
import './CartLine.css'

/**
 * One line of a cart: a card at a printing and condition, with the quantity
 * and the offer actually agreed.
 *
 * `locked` is a completed cart -- a historical record rather than something
 * still being negotiated -- so every control is read-only.
 *
 * `item` arrives already joined to its card (`item.card` is the printing the
 * line is on, `item.printings` every printing the card has), and
 * `updateItem(itemId, patch)` / `removeItem(itemId)` are the cart's actions.
 */
export default function CartLine({ item, locked, flashed, updateItem, removeItem }) {
  const { card, printings } = item
  const graded = isGraded(card)
  const suggested = suggestedOffer(card, item.condition)

  return (
    <li key={item.id} className={`line${flashed ? ' is-flash' : ''}`}>
      {/* Same hover preview as the search rows: this is where a
                buyer checks the line is the card actually in hand. */}
      <span className="thumb">
        <CardImage card={card} width="28" height="39" />
        <span className="thumb-preview" aria-hidden="true">
          <CardImage card={card} width="240" height="336" />
        </span>
      </span>

      <div className="line-main">
        <span className="line-name">
          {card.name}
          {card.collectorNumber && <span className="muted"> · {card.collectorNumber}</span>}
        </span>
        <span className="muted line-meta">
          {setFor(card)?.name}
          {graded && ` · ${gradeLabel(card)}`}
        </span>
      </div>

      <label className="line-control line-printing">
        <span className="muted">Printing</span>
        {/* The line stores its printing by name. A slab's printing is
                  fixed by the grade on it, so graded lines read it back
                  instead of offering a choice. */}
        {graded || printings.length < 2 ? (
          <input type="text" value={card.printing} disabled readOnly />
        ) : (
          <select
            value={item.printing}
            disabled={locked}
            onChange={(e) => updateItem(item.id, { printing: e.target.value })}
            aria-label={`Printing of ${card.name}`}
          >
            {printings.map((option) => (
              <option key={option.printing} value={option.printing}>
                {option.printing}
              </option>
            ))}
          </select>
        )}
      </label>

      <label className="line-control">
        <span className="muted">Qty</span>
        <NumberField
          min={1}
          // A graded card is one slab with one cert number, so the
          // quantity is not a number anyone gets to pick.
          max={graded ? 1 : undefined}
          value={item.quantity}
          disabled={locked || graded}
          onCommit={(quantity) => updateItem(item.id, { quantity })}
          aria-label={`Quantity of ${card.name}`}
        />
      </label>

      <label className="line-control line-condition">
        <span className="muted">Condition</span>
        {graded ? (
          <input type="text" value={conditionLabel(item.condition)} disabled readOnly />
        ) : (
          <select
            value={item.condition}
            disabled={locked}
            onChange={(e) => updateItem(item.id, { condition: e.target.value })}
            aria-label={`Condition of ${card.name}`}
          >
            {CONDITIONS.map((condition) => (
              <option key={condition.code} value={condition.code}>
                {condition.label}
              </option>
            ))}
          </select>
        )}
      </label>

      <label className="line-control">
        <span className="muted">Offer</span>
        <NumberField
          min={0}
          step="0.01"
          value={item.offerPrice}
          disabled={locked}
          onCommit={(offerPrice) => updateItem(item.id, { offerPrice })}
          aria-label={`Offer price for ${card.name}`}
        />
      </label>

      <div className="line-figures">
        <span className="line-total">{money(lineTotal(item))}</span>
        {/* The suggested price is the reference the offer was
                  negotiated against, so it stays visible once the offer
                  moves away from it. */}
        {suggested != null && item.offerPrice !== suggested && (
          <span className="muted">suggested {money(suggested)}</span>
        )}
      </div>

      {!locked && (
        <button
          type="button"
          className="line-remove"
          onClick={() => removeItem(item.id)}
          aria-label={`Remove ${card.name}`}
        >
          &times;
        </button>
      )}
    </li>
  )
}
