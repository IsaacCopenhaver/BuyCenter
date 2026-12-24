import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CardSearch from '@/features/search/CardSearch.jsx'

const SET = { id: 24698, name: 'Vendetta', Game: { id: 89, name: 'Riftbound' } }

// Cards as GET /api/cards returns them. Haywire Mite has stored buy prices;
// the others only have a market price, which is Near Mint only.
const CARDS = [
  {
    shopifyProductId: '1',
    name: 'Haywire Mite',
    collectorNumber: '9/102',
    rarity: 'Common',
    tcgProductId: 11,
    buyPrice: { Normal: { NM: 3.1, LP: 2.45, MP: 1.9 } },
    marketPrice: { Normal: { market: 6.2 } },
    CardSet: SET,
  },
  {
    shopifyProductId: '2',
    name: 'Charizard',
    collectorNumber: '4/102',
    rarity: 'Rare',
    tcgProductId: 22,
    buyPrice: null,
    marketPrice: { Normal: { market: 260 }, Foil: { market: 4800 } },
    CardSet: SET,
  },
  // Neither a buy price nor a market price: nothing to suggest at NM.
  {
    shopifyProductId: '3',
    name: 'Mystery Token',
    collectorNumber: '1/102',
    rarity: 'Token',
    tcgProductId: 33,
    buyPrice: null,
    marketPrice: null,
    CardSet: SET,
  },
]

const LOOKUPS = {
  '/api/games': {
    data: [
      { id: 3, name: 'Lorcana' },
      { id: 89, name: 'Riftbound' },
    ],
  },
  '/api/sets': {
    data: [
      { id: 500, name: 'The First Chapter', gameId: 3 },
      { id: 24698, name: 'Vendetta', gameId: 89 },
    ],
  },
}

// The lookups always succeed. A card search answers from CARDS by name,
// unless `override` is given (a fixed body and status).
function stubApi(override) {
  const fetchMock = vi.fn(async (url) => {
    const path = String(url).split('?')[0]
    if (LOOKUPS[path]) return { ok: true, status: 200, json: async () => LOOKUPS[path] }
    if (override) {
      return { ok: override.status < 300, status: override.status, json: async () => override.body }
    }
    const q = (new URL(url, 'http://x').searchParams.get('q') ?? '').toLowerCase()
    const data = CARDS.filter((c) => c.name.toLowerCase().includes(q))
    return {
      ok: true,
      status: 200,
      json: async () => ({ data, pagination: { total: data.length } }),
    }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function setup({ onAdd, override } = {}) {
  const fetchMock = stubApi(override)
  const user = userEvent.setup()
  render(<CardSearch onAdd={onAdd} />)
  return { user, input: screen.getByRole('searchbox'), fetchMock }
}

// Types a name and waits for that card's row, since results arrive after a
// debounce and a request.
async function find(user, input, text, name) {
  await user.type(input, text)
  await screen.findAllByText(name)
}

const rows = () => screen.queryAllByRole('listitem')
const addMite = () => screen.findByRole('button', { name: /^add 1 haywire mite/i })

afterEach(() => vi.unstubAllGlobals())

describe('search results', () => {
  it('shows nothing until something is typed', () => {
    setup()
    expect(screen.getByText(/type to search/i)).toBeInTheDocument()
    expect(rows()).toHaveLength(0)
  })

  it('collapses printings into one result per card', async () => {
    const { user, input } = setup()
    await find(user, input, 'charizard', 'Charizard')
    // Normal and Foil are one row with a printing picker.
    expect(rows()).toHaveLength(1)
  })

  it('offers every printing of the grouped card', async () => {
    const { user, input } = setup()
    await find(user, input, 'charizard', 'Charizard')
    const picker = screen.getByLabelText(/printing of charizard/i)
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Normal', 'Foil'])
  })

  it('shows the market price of the selected printing, Near Mint only', async () => {
    const { user, input } = setup()
    await find(user, input, 'charizard', 'Charizard')
    expect(screen.getByText('market $260.00')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText(/printing of charizard/i), 'Foil')
    expect(screen.getByText('market $4,800.00')).toBeInTheDocument()

    // The market price is a Near Mint price, so no other condition has one.
    await user.selectOptions(screen.getByLabelText(/condition for charizard/i), 'LP')
    expect(screen.getByText('market —')).toBeInTheDocument()
  })

  it('reprices the buy price when the condition changes', async () => {
    const { user, input } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    expect(screen.getByText('$3.10')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText(/condition for haywire mite/i), 'LP')
    expect(screen.getByText('$2.45')).toBeInTheDocument()
  })

  it('marks a suggested offer, and leaves a stored buy price unmarked', async () => {
    const { user, input } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    // Stored: shown as is, no tag.
    expect(screen.getByText('$3.10')).toBeInTheDocument()
    expect(screen.queryByText(/suggested/i)).not.toBeInTheDocument()

    await user.clear(input)
    await find(user, input, 'charizard', 'Charizard')
    // No buy price: half of the $260.00 market, tagged as a suggestion.
    const offer = screen.getByText(/\$130\.00/)
    expect(offer).toHaveTextContent('$130.00 suggested')
    expect(offer).toHaveAttribute('title', expect.stringMatching(/half the near mint market/i))
  })

  it('suggests $0 for another condition, and still says it is a suggestion', async () => {
    const { user, input } = setup()
    await find(user, input, 'charizard', 'Charizard')
    await user.selectOptions(screen.getByLabelText(/condition for charizard/i), 'LP')
    const offer = screen.getByText(/\$0\.00/, { selector: '.result-buy' })
    expect(offer).toHaveTextContent('$0.00 suggested')
    expect(offer).toHaveAttribute('title', expect.stringMatching(/other than near mint/i))
  })

  it('shows a dash when there is nothing to suggest at Near Mint', async () => {
    const { user, input } = setup()
    await find(user, input, 'mystery', 'Mystery Token')
    expect(document.querySelector('.result-buy')).toHaveTextContent('—')
    expect(screen.queryByText(/suggested/i)).not.toBeInTheDocument()
  })

  it('names the set and game on each result', async () => {
    const { user, input } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    expect(screen.getByText(/riftbound · vendetta/i)).toBeInTheDocument()
  })

  it('does not show an on-hand count, because there is no inventory data yet', async () => {
    const { user, input } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    expect(screen.queryByText(/on hand/i)).not.toBeInTheDocument()
  })
})

describe('adding to a cart', () => {
  it('adds one at the shown printing and condition', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(await addMite())

    expect(onAdd).toHaveBeenCalledTimes(1)
    const [card, options] = onAdd.mock.calls[0]
    expect(card).toMatchObject({ name: 'Haywire Mite', printing: 'Normal', shopifyProductId: '1' })
    expect(options).toMatchObject({ condition: 'NM', quantity: 1 })
  })

  it('adds the quantity that was typed', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')

    const qty = screen.getByLabelText(/quantity of haywire mite/i)
    await user.clear(qty)
    await user.type(qty, '4')
    await user.click(screen.getByRole('button', { name: /^add 4 haywire mite/i }))

    expect(onAdd.mock.calls[0][1]).toMatchObject({ quantity: 4 })
  })

  it('resets the quantity after adding, so the next card is not multiplied', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')

    const qty = screen.getByLabelText(/quantity of haywire mite/i)
    await user.clear(qty)
    await user.type(qty, '3')
    await user.click(screen.getByRole('button', { name: /^add 3 haywire mite/i }))

    expect(screen.getByLabelText(/quantity of haywire mite/i)).toHaveValue(1)
  })

  it('adds the chosen condition', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.selectOptions(screen.getByLabelText(/condition for haywire mite/i), 'MP')
    await user.click(screen.getByRole('button', { name: /^add 1 haywire mite/i }))

    expect(onAdd.mock.calls[0][1]).toMatchObject({ condition: 'MP' })
  })

  it('adds the chosen printing', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'charizard', 'Charizard')
    await user.selectOptions(screen.getByLabelText(/printing of charizard/i), 'Foil')
    await user.click(screen.getByRole('button', { name: /^add 1 charizard/i }))

    expect(onAdd.mock.calls[0][0]).toMatchObject({ printing: 'Foil', shopifyProductId: '2' })
  })

  it('adds on a double-click anywhere on the row', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.dblClick(screen.getByText('Haywire Mite'))
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('confirms what went in', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(await addMite())
    expect(screen.getByRole('status')).toHaveTextContent(/added/i)
    expect(screen.getByRole('status')).toHaveTextContent(/haywire mite/i)
  })

  it('returns focus to the search box so the next card is one keystroke away', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(await addMite())
    expect(input).toHaveFocus()
  })

  it('shows no add controls when there is no cart to add to', async () => {
    const { user, input } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    expect(screen.queryByRole('button', { name: /^add/i })).not.toBeInTheDocument()
    // but the display controls that drive the price are still there
    expect(screen.getByLabelText(/condition for haywire mite/i)).toBeInTheDocument()
  })
})

describe('the printing x condition grid', () => {
  it('opens and closes', async () => {
    const { user, input } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(screen.getByRole('button', { name: /show stock and prices/i }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /hide stock and prices/i }))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('lists a row per printing and a column per condition', async () => {
    const { user, input } = setup()
    await find(user, input, 'charizard', 'Charizard')
    await user.click(screen.getByRole('button', { name: /show stock and prices for charizard/i }))
    const table = screen.getByRole('table')
    // header row + Normal and Foil
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(within(table).getAllByRole('columnheader')).toHaveLength(6)
  })

  it('adds the exact printing and condition of the cell clicked', async () => {
    const onAdd = vi.fn()
    const { user, input } = setup({ onAdd })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(
      screen.getByRole('button', { name: /show stock and prices for haywire mite/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /add 1 — haywire mite, normal, lightly played/i }),
    )

    const [card, options] = onAdd.mock.calls[0]
    expect(card.printing).toBe('Normal')
    expect(options).toMatchObject({ condition: 'LP' })
  })
})

describe('the price grid for a card with no stored buy price', () => {
  async function openGrid(onAdd, text = 'charizard', name = 'Charizard') {
    const { user, input } = setup({ onAdd })
    await find(user, input, text, name)
    await user.click(
      screen.getByRole('button', { name: new RegExp(`show stock and prices for ${text}`, 'i') }),
    )
    return user
  }

  it('shows the default offers, marked, instead of dashes', async () => {
    await openGrid(vi.fn())
    const table = screen.getByRole('table')
    // Half of each printing's Near Mint market price.
    expect(
      within(table).getByRole('button', {
        name: /charizard, normal, near mint: \$130\.00 suggested/i,
      }),
    ).toBeInTheDocument()
    expect(
      within(table).getByRole('button', {
        name: /charizard, foil, near mint: \$2,400\.00 suggested/i,
      }),
    ).toBeInTheDocument()
    // $0 everywhere else.
    expect(
      within(table).getByRole('button', {
        name: /charizard, normal, lightly played: \$0\.00 suggested/i,
      }),
    ).toBeInTheDocument()
    expect(within(table).queryByText('—')).not.toBeInTheDocument()
    expect(table.querySelectorAll('.grid-price.is-suggested')).toHaveLength(10)
  })

  it('adds at the clicked printing and condition', async () => {
    const onAdd = vi.fn()
    const user = await openGrid(onAdd)
    await user.click(screen.getByRole('button', { name: /add 1 — charizard, foil, near mint/i }))

    const [card, options] = onAdd.mock.calls[0]
    expect(card.printing).toBe('Foil')
    expect(options).toMatchObject({ condition: 'NM' })
  })

  it('leaves a stored buy price unmarked', async () => {
    await openGrid(vi.fn(), 'haywire', 'Haywire Mite')
    const stored = screen.getByRole('button', {
      name: /haywire mite, normal, near mint: \$3\.10$/i,
    })
    expect(stored.querySelector('.grid-price')).not.toHaveClass('is-suggested')
    // MP is stored; HP and DMG have no stored price, so they fall back to $0.
    expect(
      screen.getByRole('button', {
        name: /haywire mite, normal, heavily played: \$0\.00 suggested/i,
      }),
    ).toBeInTheDocument()
  })

  it('shows a dash, not a button, where there is nothing to suggest', async () => {
    await openGrid(vi.fn(), 'mystery', 'Mystery Token')
    const table = screen.getByRole('table')
    const nm = within(table).getByLabelText(/mystery token, normal, near mint: —/i)
    expect(nm.tagName).toBe('SPAN')
    expect(within(table).queryByRole('button', { name: /near mint/i })).not.toBeInTheDocument()
    // Other conditions still default to $0.
    expect(
      within(table).getByRole('button', { name: /lightly played: \$0\.00 suggested/i }),
    ).toBeInTheDocument()
  })

  it('says what italics mean', async () => {
    await openGrid(vi.fn())
    expect(screen.getByRole('table').querySelector('caption')).toHaveTextContent(
      /italic prices are suggested offers/i,
    )
  })
})

describe('the add banner', () => {
  it('is an empty live region until something is added', () => {
    setup({ onAdd: vi.fn() })
    // Mounted from the start so a screen reader is already watching it; a
    // region that appears with its text is frequently missed.
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(document.querySelector('.banner')).not.toBeInTheDocument()
  })

  it('names the card, printing, condition and the offer it was added at', async () => {
    const { user, input } = setup({ onAdd: vi.fn() })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(await addMite())

    const banner = document.querySelector('.banner')
    expect(banner).toBeInTheDocument()
    expect(banner).toHaveTextContent(/added haywire mite/i)
    expect(banner).toHaveTextContent(/normal/i)
    expect(banner).toHaveTextContent(/near mint/i)
    expect(banner).toHaveTextContent('$3.10')
  })

  it('uses half the market price when the card has no buy price', async () => {
    const { user, input } = setup({ onAdd: vi.fn() })
    await find(user, input, 'charizard', 'Charizard')
    await user.click(screen.getByRole('button', { name: /^add 1 charizard/i }))
    expect(document.querySelector('.banner')).toHaveTextContent('$130.00 each')
  })

  it('shows $0 for a condition with no buy price', async () => {
    const { user, input } = setup({ onAdd: vi.fn() })
    await find(user, input, 'charizard', 'Charizard')
    await user.selectOptions(screen.getByLabelText(/condition for charizard/i), 'LP')
    await user.click(screen.getByRole('button', { name: /^add 1 charizard/i }))
    expect(document.querySelector('.banner')).toHaveTextContent('$0.00 each')
  })

  it('shows the quantity when more than one went in', async () => {
    const { user, input } = setup({ onAdd: vi.fn() })
    await find(user, input, 'haywire', 'Haywire Mite')
    const qty = screen.getByLabelText(/quantity of haywire mite/i)
    await user.clear(qty)
    await user.type(qty, '3')
    await user.click(screen.getByRole('button', { name: /^add 3 haywire mite/i }))

    expect(document.querySelector('.banner-count')).toHaveTextContent('3')
    expect(document.querySelector('.banner')).toHaveTextContent(/haywire mite ×3/i)
  })

  it('can be dismissed', async () => {
    const { user, input } = setup({ onAdd: vi.fn() })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(await addMite())
    await user.click(screen.getByRole('button', { name: /dismiss message/i }))
    expect(document.querySelector('.banner')).not.toBeInTheDocument()
  })

  it('escapes the panel it was rendered inside', async () => {
    const { user, input } = setup({ onAdd: vi.fn() })
    await find(user, input, 'haywire', 'Haywire Mite')
    await user.click(await addMite())

    // .panel sets container-type, which makes it the containing block for
    // fixed descendants -- so the banner has to be portalled out of it.
    const banner = document.querySelector('.banner-region')
    expect(banner.parentElement).toBe(document.body)
  })
})

describe('the filters and the request', () => {
  it('shows the server total', async () => {
    const { user, input } = setup({
      override: { status: 200, body: { data: [CARDS[0]], pagination: { total: 40 } } },
    })
    await user.type(input, 'ahri')
    expect(await screen.findByText('40 cards — showing the first 25')).toBeInTheDocument()
    expect(rows()).toHaveLength(1)
  })

  it('offers the real games and narrows sets to the chosen game', async () => {
    const { user } = setup()
    await screen.findByRole('option', { name: 'Riftbound' })
    const [game, set] = screen.getAllByRole('combobox')

    await user.selectOptions(game, '89')
    expect(
      within(set)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All sets', 'Vendetta'])
  })

  it('sends the chosen game and set with the search', async () => {
    const { user, input, fetchMock } = setup()
    await screen.findByRole('option', { name: 'Riftbound' })
    const [game, set] = screen.getAllByRole('combobox')

    await user.selectOptions(game, '89')
    await user.selectOptions(set, '24698')
    await user.type(input, 'haywire')
    await screen.findAllByText('Haywire Mite')
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
      '/api/cards?q=haywire&limit=25&gameId=89&setId=24698',
    )
  })

  it('shows the Type filter disabled, as raw only, and says why', async () => {
    const { user, input, fetchMock } = setup()
    await find(user, input, 'haywire', 'Haywire Mite')
    const before = fetchMock.mock.calls.length

    // Graded cards are not served yet, so the filter cannot be changed: it
    // shows what a search actually returns, and explains itself on hover.
    const type = screen.getByLabelText('Type')
    expect(type).toBeDisabled()
    expect(type).toHaveValue('raw')
    expect(type).toHaveAttribute(
      'title',
      expect.stringMatching(/graded cards aren't supported yet/i),
    )
    await user.click(type)
    expect(fetchMock.mock.calls.length).toBe(before)
    expect(rows()).toHaveLength(1)
  })

  it('says so when the search fails', async () => {
    const { user, input } = setup({
      override: { status: 500, body: { error: 'Failed to fetch cards' } },
    })
    await user.type(input, 'ahri')
    expect(await screen.findByText('Search failed: Failed to fetch cards')).toBeInTheDocument()
  })
})
