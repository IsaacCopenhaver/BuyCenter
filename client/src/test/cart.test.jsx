import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import Cart from '@/features/carts/CartPage.jsx'
import Carts from '@/features/carts/CartsPage.jsx'
import NewCart from '@/features/carts/NewCartPage.jsx'
import { installCartApi } from './fakeCartApi.js'
import { renderRoute } from './helpers.jsx'

// Seeded cart 1: a Charizard at NM ($200) and four Pikachu at NM ($9) = $236.
// Cart 3 is completed. Market prices are NM-only, so the suggested offer for
// a card added at NM is half of it (Charizard $200, Pikachu $9, Haywire $1.25).
async function openCart(api, id = 1, heading = /dana whitfield/i) {
  const user = userEvent.setup()
  renderRoute(<Cart />, { path: '/app/carts/:id', route: `/app/carts/${id}` })
  await screen.findByRole('heading', { name: heading })
  return { user, api }
}

const lines = () => screen.getAllByRole('listitem').filter((li) => li.querySelector('.line-name'))
const totalText = () => document.querySelector('.cart-total').textContent
const bodies = (api, method) => api.writes().filter((c) => c.method === method)

describe('opening a cart', () => {
  it('shows the lines and their total from the server', async () => {
    const api = installCartApi()
    await openCart(api)
    expect(lines()).toHaveLength(2)
    expect(totalText()).toBe('$236.00')
    // Each line names its card's set, read from the cart response.
    expect(screen.getAllByText(/vendetta/i, { selector: '.line-meta' })).toHaveLength(2)
  })

  it('says so when the cart does not exist', async () => {
    installCartApi()
    renderRoute(<Cart />, { path: '/app/carts/:id', route: '/app/carts/999' })
    expect(await screen.findByText(/no cart #999/i)).toBeInTheDocument()
  })

  it('shows the server error when the cart cannot be loaded', async () => {
    installCartApi({ failWith: (method, path) => path === '/api/carts/1' })
    renderRoute(<Cart />, { path: '/app/carts/:id', route: '/app/carts/1' })
    expect(await screen.findByText(/couldn't load cart #1/i)).toBeInTheDocument()
    expect(screen.getByText(/something broke/i)).toBeInTheDocument()
  })
})

describe('editing lines', () => {
  it('reprices a line when its printing changes and the offer was still the suggestion', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.selectOptions(screen.getByLabelText(/printing of charizard/i), 'Foil')

    // Foil is $600 market, so half of it is $300 -- and the offer follows.
    await waitFor(() => expect(totalText()).toBe('$336.00'))
    expect(bodies(api, 'PATCH')[0].body).toEqual({ printing: 'Foil', offerPrice: 300 })
  })

  it('keeps a hand-typed offer when the printing changes', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')
    await waitFor(() => expect(totalText()).toBe('$186.00'))

    await user.selectOptions(screen.getByLabelText(/printing of charizard/i), 'Foil')
    await waitFor(() => expect(api.cart(1).items[0].printing).toBe('Foil'))
    expect(api.cart(1).items[0].offerPrice).toBe('150.00')
  })

  it('sends one request for a typed offer, not one per keystroke', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '125.50')

    // The total follows the typing at once; the save follows the pause.
    expect(totalText()).toBe('$161.50')
    await waitFor(() => expect(api.cart(1).items[0].offerPrice).toBe('125.50'))
    expect(bodies(api, 'PATCH')).toHaveLength(1)
    expect(bodies(api, 'PATCH')[0].body).toEqual({ offerPrice: 125.5 })
  })

  it('drops the offer to $0 when a line leaves Near Mint still at its suggestion', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.selectOptions(screen.getByLabelText(/condition of pikachu/i), 'LP')

    // Non-NM defaults to $0 (Isaac), and the $9 offer was just the NM suggestion.
    await waitFor(() => expect(totalText()).toBe('$200.00'))
    expect(api.cart(1).items[1]).toMatchObject({ condition: 'LP', offerPrice: '0.00' })
  })

  it('keeps a hand-typed offer when the condition changes', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for pikachu/i)
    await user.clear(offer)
    await user.type(offer, '7')
    await waitFor(() => expect(api.cart(1).items[1].offerPrice).toBe('7.00'))

    await user.selectOptions(screen.getByLabelText(/condition of pikachu/i), 'LP')
    await waitFor(() => expect(api.cart(1).items[1].condition).toBe('LP'))
    expect(api.cart(1).items[1].offerPrice).toBe('7.00')
  })

  it('removes a line', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.click(screen.getByRole('button', { name: /remove charizard/i }))
    await waitFor(() => expect(lines()).toHaveLength(1))
    expect(totalText()).toBe('$36.00')
  })

  it('shows the server message when an edit is rejected, and re-reads the cart', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    // Completed somewhere else while this page was open.
    api.cart(1).status = 'completed'
    await user.click(screen.getByRole('button', { name: /remove charizard/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/is completed and can't be changed/i)
  })
})

describe('adding from the in-cart search', () => {
  it('adds a searched card as a new line at half its market price', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByRole('searchbox'), 'haywire')
    await user.click(await screen.findByRole('button', { name: /^add 1 haywire mite/i }))

    await waitFor(() => expect(lines()).toHaveLength(3))
    expect(bodies(api, 'POST')[0].body).toEqual({
      cardId: '333',
      printing: 'Normal',
      condition: 'NM',
      quantity: 1,
      offerPrice: 1.25,
    })
    expect(totalText()).toBe('$237.25')
  })

  it('adds a card at a condition other than Near Mint at $0', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByRole('searchbox'), 'haywire')
    await user.selectOptions(await screen.findByLabelText(/condition for haywire mite/i), 'LP')
    await user.click(screen.getByRole('button', { name: /^add 1 haywire mite/i }))

    await waitFor(() => expect(lines()).toHaveLength(3))
    expect(bodies(api, 'POST')[0].body).toMatchObject({ condition: 'LP', offerPrice: 0 })
    expect(totalText()).toBe('$236.00')
  })

  it('stacks onto the existing line rather than opening a second one', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByRole('searchbox'), 'pikachu')
    await user.click(await screen.findByRole('button', { name: /^add 1 pikachu/i }))

    // The server merged it: still two lines, the Pikachu line went from 4 to 5.
    await waitFor(() => expect(totalText()).toBe('$245.00'))
    expect(lines()).toHaveLength(2)
  })

  it('adds several at once', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByRole('searchbox'), 'haywire')
    const qty = await screen.findByLabelText(/quantity of haywire mite/i)
    await user.clear(qty)
    await user.type(qty, '4')
    await user.click(screen.getByRole('button', { name: /^add 4 haywire mite/i }))

    await waitFor(() => expect(totalText()).toBe('$241.00')) // 236 + 4 x 1.25
  })

  it('names the offer it actually added the card at', async () => {
    installCartApi()
    const { user } = await openCart()
    await user.type(screen.getByRole('searchbox'), 'haywire')
    await user.click(await screen.findByRole('button', { name: /^add 1 haywire mite/i }))
    expect(document.querySelector('.banner')).toHaveTextContent('$1.25 each')
  })
})

describe('buyers', () => {
  it("lists the real staff and ticks the cart's buyers", async () => {
    const api = installCartApi()
    await openCart(api)
    expect(await screen.findByRole('checkbox', { name: /priya shah/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /bryan kennedy \(you\)/i })).toBeChecked()
  })

  it('adds a buyer', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.click(await screen.findByRole('checkbox', { name: /priya shah/i }))

    await waitFor(() => expect(screen.getByRole('checkbox', { name: /priya shah/i })).toBeChecked())
    expect(api.writes()[0]).toMatchObject({ method: 'PUT', path: '/api/carts/1/buyers/3' })
  })

  it('lets the creator hand the cart to someone else', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.click(await screen.findByRole('checkbox', { name: /priya shah/i }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /priya shah/i })).toBeChecked())

    // Bryan started this cart, but he is not locked onto it.
    await user.click(screen.getByRole('checkbox', { name: /bryan kennedy/i }))
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: /bryan kennedy/i })).not.toBeChecked(),
    )
    expect(api.cart(1).buyerIds).toEqual([3])
  })

  it('will not remove the last buyer, and says why', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.click(await screen.findByRole('checkbox', { name: /bryan kennedy/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least one buyer/i)
    expect(screen.getByRole('checkbox', { name: /bryan kennedy/i })).toBeChecked()
  })
})

describe('saving automatically', () => {
  it('sends a typed edit when the page is left before the pause is over', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')
    expect(api.writes()).toHaveLength(0)

    cleanup() // navigating away unmounts the page
    await waitFor(() => expect(api.cart(1).items[0].offerPrice).toBe('150.00'))
  })

  it('sends typed edits first when the tab is hidden', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })

    // Well inside the typing pause, so only the hide can have sent it.
    await waitFor(() => expect(api.writes()).toHaveLength(1), { timeout: 300 })
    expect(api.writes()[0].body).toEqual({ offerPrice: 150 })
  })

  it('asks before the tab is closed while a save is unsent, and not after', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')

    const closing = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(closing)
    expect(closing.defaultPrevented).toBe(true)

    await waitFor(() => expect(api.cart(1).items[0].offerPrice).toBe('150.00'))
    await waitFor(() => {
      const again = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(again)
      expect(again.defaultPrevented).toBe(false)
    })
  })

  it('sends a typed edit before re-pricing the cart, so the re-price sees it', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '100')
    // $100 + 4 x $9 = $136 is what the re-price must start from.
    await user.type(screen.getByLabelText(/new total for the whole cart/i), '272')
    await user.click(screen.getByRole('button', { name: /spread across/i }))

    await waitFor(() => expect(totalText()).toBe('$272.00'))
    expect(api.writes().map((w) => w.path)).toEqual(['/api/carts/1/items/1', '/api/carts/1/items'])
    expect(api.cart(1).items[0].offerPrice).toBe('200.00')
  })

  it('never puts an older number back while a slower save is on its way', async () => {
    const api = installCartApi({ writeDelayMs: 300 })
    const { user } = await openCart(api)
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '12')
    await waitFor(() => expect(api.writes()).toHaveLength(1)) // first save is now in flight

    await user.type(offer, '5') // 125, typed while the 12 is still being saved
    const readsBefore = api.calls.filter((c) => c.method === 'GET').length
    await waitFor(() =>
      expect(api.calls.filter((c) => c.method === 'GET').length).toBeGreaterThan(readsBefore),
    )

    // The refetch for the first save has landed with 12 in it; the screen
    // must still be showing what was typed after it.
    expect(totalText()).toBe('$161.00')
    expect(offer).toHaveValue(125)

    await waitFor(() => expect(api.cart(1).items[0].offerPrice).toBe('125.00'), { timeout: 3000 })
    expect(totalText()).toBe('$161.00')
  })
})

describe('re-pricing the whole cart', () => {
  it('spreads a new total weighted by what each line is worth, in one request', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    // $236 -> $472 is exactly double, so every offer should double.
    await user.type(screen.getByLabelText(/new total for the whole cart/i), '472')
    await user.click(screen.getByRole('button', { name: /spread across/i }))

    await waitFor(() => expect(totalText()).toBe('$472.00'))
    expect(screen.getByLabelText(/offer price for charizard/i)).toHaveValue(400)
    expect(screen.getByLabelText(/offer price for pikachu/i)).toHaveValue(18)
    expect(bodies(api, 'PATCH')).toHaveLength(1)
    expect(bodies(api, 'PATCH')[0].path).toBe('/api/carts/1/items')
  })

  it('says so when a total cannot be hit exactly', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    // Only the four Pikachu remain, at $9 each. One line of four can only
    // make totals that are multiples of four cents, so $36.01 is out of reach.
    await user.click(screen.getByRole('button', { name: /remove charizard/i }))
    await waitFor(() => expect(totalText()).toBe('$36.00'))

    await user.type(screen.getByLabelText(/new total for the whole cart/i), '36.01')
    await user.click(screen.getByRole('button', { name: /spread across/i }))

    expect(await screen.findByText(/closest reachable total/i)).toBeInTheDocument()
    expect(totalText()).toBe('$36.00')
  })
})

describe('undo', () => {
  it('is unavailable until a price actually changes', async () => {
    const api = installCartApi()
    await openCart(api)
    expect(screen.getByRole('button', { name: /undo price change/i })).toBeDisabled()
  })

  it('steps back a retotal', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByLabelText(/new total for the whole cart/i), '472')
    await user.click(screen.getByRole('button', { name: /spread across/i }))
    await waitFor(() => expect(totalText()).toBe('$472.00'))

    await user.click(screen.getByRole('button', { name: /undo price change/i }))
    await waitFor(() => expect(totalText()).toBe('$236.00'))
    expect(screen.getByRole('button', { name: /undo price change/i })).toBeDisabled()
  })

  it('leaves a quantity typed after the price change alone', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByLabelText(/new total for the whole cart/i), '472')
    await user.click(screen.getByRole('button', { name: /spread across/i }))
    await waitFor(() => expect(totalText()).toBe('$472.00'))

    const qty = screen.getByLabelText(/quantity of pikachu/i)
    await user.clear(qty)
    await user.type(qty, '6')
    await waitFor(() => expect(api.cart(1).items[1].quantity).toBe(6))
    await user.click(screen.getByRole('button', { name: /undo price change/i }))

    await waitFor(() => expect(screen.getByLabelText(/offer price for pikachu/i)).toHaveValue(9))
    expect(screen.getByLabelText(/quantity of pikachu/i)).toHaveValue(6)
  })
})

describe('undo after the cart has moved on', () => {
  it('does not bring back a line that was removed since', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await user.type(screen.getByLabelText(/new total for the whole cart/i), '472')
    await user.click(screen.getByRole('button', { name: /spread across/i }))
    await waitFor(() => expect(totalText()).toBe('$472.00'))

    await user.click(screen.getByRole('button', { name: /remove charizard/i }))
    await waitFor(() => expect(lines()).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: /undo price change/i }))

    // Pikachu goes back to $9; the Charizard line stays gone.
    await waitFor(() => expect(totalText()).toBe('$36.00'))
    expect(lines()).toHaveLength(1)
  })
})

const completeButton = () => screen.getByRole('button', { name: /complete buy|completing/i })
const checkouts = (api) => api.writes().filter((w) => w.path.endsWith('/transaction'))

async function allocate(user, { bank, credit }) {
  if (bank !== undefined)
    await user.type(screen.getByLabelText(/amount paid by bank transfer/i), String(bank))
  if (credit !== undefined)
    await user.type(screen.getByLabelText(/amount paid by store credit/i), String(credit))
}

describe('completing a buy', () => {
  it('offers only bank transfer and store credit', async () => {
    const api = installCartApi()
    await openCart(api)
    expect(screen.getByLabelText(/amount paid by bank transfer/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/amount paid by store credit/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/amount paid by (cash|check)/i)).not.toBeInTheDocument()
  })

  it('flags an allocation that overshoots the cart', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 300 })
    expect(await screen.findByText(/over the cart total/i)).toBeInTheDocument()
    expect(completeButton()).toBeDisabled()
  })

  it('stays off until the amounts add up, and says how much is left', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    expect(completeButton()).toBeDisabled()
    await allocate(user, { bank: 100 })
    expect(screen.getByText(/\$136\.00 still to allocate/i)).toBeInTheDocument()
    expect(completeButton()).toBeDisabled()
  })

  it('previews the bonus on the store credit portion only', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 136, credit: 100 })

    // $100 of credit becomes $115, so the customer receives 136 + 115 = $251.
    expect(await screen.findByText(/\$115\.00/)).toBeInTheDocument()
    expect(screen.getByText('$251.00')).toBeInTheDocument()
  })

  it('rounds the preview to the cent', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 235.9, credit: 0.1 })

    // 15% of $0.10 is 1.5 cents, which rounds up to 2.
    expect(await screen.findByText('$236.02')).toBeInTheDocument()
  })

  it('refuses amounts with more than two decimals', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: '236.001' })
    expect(await screen.findByText(/at most 2 decimals/i)).toBeInTheDocument()
    expect(completeButton()).toBeDisabled()
  })

  it('completes a split payment, sending the figures the page worked out', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 136, credit: 100 })
    await user.click(completeButton())

    expect(await screen.findByRole('heading', { name: /transaction/i })).toBeInTheDocument()
    // The page works out the total, the split and the payout (with the bonus
    // on the $100 of credit only); the server stores them as sent.
    expect(checkouts(api)[0].body).toEqual({
      totalPrice: 236,
      bankTransferAmount: 136,
      storeCreditAmount: 100,
      payoutAmount: 251,
    })
    expect(api.cart(1).status).toBe('completed')
    expect(api.cart(1).transaction).toMatchObject({
      totalPrice: '236.00',
      bankTransferAmount: '136.00',
      storeCreditAmount: '100.00',
      payoutAmount: '251.00',
    })
    expect(screen.getByText('Bank transfer')).toBeInTheDocument()
    expect(screen.getByText('Customer received').nextSibling).toHaveTextContent('$251.00')
    expect(screen.queryByRole('button', { name: /complete buy/i })).not.toBeInTheDocument()
  })

  it('completes a bank-only payment with no bonus', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 236 })
    await user.click(completeButton())

    await screen.findByRole('heading', { name: /transaction/i })
    expect(checkouts(api)[0].body).toEqual({
      totalPrice: 236,
      bankTransferAmount: 236,
      storeCreditAmount: 0,
      payoutAmount: 236,
    })
    expect(api.cart(1).transaction.payoutAmount).toBe('236.00')
    expect(screen.queryByText('Store credit')).not.toBeInTheDocument()
  })

  it('completes a store-credit-only payment with the bonus on all of it', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { credit: 236 })
    await user.click(completeButton())

    await screen.findByRole('heading', { name: /transaction/i })
    expect(checkouts(api)[0].body).toEqual({
      totalPrice: 236,
      bankTransferAmount: 0,
      storeCreditAmount: 236,
      payoutAmount: 271.4,
    })
    // 15% of $236 is $35.40.
    expect(api.cart(1).transaction.payoutAmount).toBe('271.40')
    expect(screen.queryByText('Bank transfer')).not.toBeInTheDocument()
    expect(screen.getByText('Customer received').nextSibling).toHaveTextContent('$271.40')
  })

  it('sends a typed edit first, then checks out against the cart the person sees', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 186 })

    // Typed, not yet sent: the total on screen is already $186.
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')
    expect(api.writes()).toHaveLength(0)
    await user.click(completeButton())

    await screen.findByRole('heading', { name: /transaction/i })
    expect(api.writes().map((w) => w.path)).toEqual([
      '/api/carts/1/items/1',
      '/api/carts/1/transaction',
    ])
    expect(api.cart(1).transaction.totalPrice).toBe('186.00')
  })

  // The figures sent at checkout are the ones on screen, and the lines are
  // saved first so they match. If saving a line is refused, the screen is
  // showing a price the server never accepted, so the buy must not be
  // recorded against it.
  it('does not check out when the typed edit sent just before it is rejected', async () => {
    const api = installCartApi({
      failWith: (method, path) => method === 'PATCH' && path.includes('/items/'),
    })
    const { user } = await openCart(api)
    await allocate(user, { bank: 186 })

    // Typed, not yet sent: the total on screen is already $186.
    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')
    await user.click(completeButton())

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/something broke/i)
    expect(alert).toHaveTextContent(/buy was not completed/i)
    expect(checkouts(api)).toHaveLength(0)
    expect(api.cart(1).status).toBe('in_progress')
    expect(api.cart(1).transaction).toBeNull()
    // The page went back to what the server holds, and Complete buy is off
    // again until the amounts add up to that.
    await waitFor(() => expect(totalText()).toBe('$236.00'))
    expect(completeButton()).toBeDisabled()
  })

  it('checks out normally after an earlier edit failed and the page was corrected', async () => {
    let broken = true
    const api = installCartApi({
      failWith: (method, path) => broken && method === 'PATCH' && path.includes('/items/'),
    })
    const { user } = await openCart(api)

    const offer = screen.getByLabelText(/offer price for charizard/i)
    await user.clear(offer)
    await user.type(offer, '150')
    expect(await screen.findByRole('alert')).toHaveTextContent(/something broke/i)
    await waitFor(() => expect(totalText()).toBe('$236.00'))

    broken = false
    await allocate(user, { bank: 236 })
    await user.click(completeButton())

    await screen.findByRole('heading', { name: /transaction/i })
    expect(checkouts(api)).toHaveLength(1)
    expect(api.cart(1).transaction.totalPrice).toBe('236.00')
  })

  it('sends one checkout even if the button is pressed twice', async () => {
    const api = installCartApi({ writeDelayMs: 100 })
    const { user } = await openCart(api)
    await allocate(user, { bank: 236 })
    await user.dblClick(completeButton())

    await screen.findByRole('heading', { name: /transaction/i })
    expect(checkouts(api)).toHaveLength(1)
  })

  // The page is the authority for the figures (buyers negotiate, and the
  // total they agree to is final), so the server does not total the saved
  // lines or compare them with what it is sent. This pins that down: the
  // record is the page's figures, not a figure the server recomputed.
  it('records the negotiated figures as the page sent them, not a recomputed total', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 236 })

    // Another screen has since cut the Charizard to $100: the saved lines now
    // add up to $136, but this page's agreed total is still $236.
    api.cart(1).items[0].offerPrice = '100.00'
    await user.click(completeButton())

    expect(await screen.findByRole('heading', { name: /transaction/i })).toBeInTheDocument()
    expect(api.cart(1).transaction).toMatchObject({
      totalPrice: '236.00',
      bankTransferAmount: '236.00',
      payoutAmount: '236.00',
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends a negotiated total typed over the whole cart', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)

    const retotal = screen.getByLabelText(/new total for the whole cart/i)
    await user.type(retotal, '200')
    await user.click(screen.getByRole('button', { name: /spread across/i }))
    await waitFor(() => expect(totalText()).toBe('$200.00'))

    await allocate(user, { bank: 100, credit: 100 })
    await user.click(completeButton())

    await screen.findByRole('heading', { name: /transaction/i })
    expect(checkouts(api)[0].body).toEqual({
      totalPrice: 200,
      bankTransferAmount: 100,
      storeCreditAmount: 100,
      payoutAmount: 215,
    })
  })

  it('a second checkout from another screen is refused and the page shows the record', async () => {
    const api = installCartApi()
    const { user } = await openCart(api)
    await allocate(user, { bank: 236 })

    // Another counter completes the same cart first.
    await fetch('/api/carts/1/transaction', {
      method: 'POST',
      body: JSON.stringify({
        totalPrice: 236,
        bankTransferAmount: 0,
        storeCreditAmount: 236,
        payoutAmount: 271.4,
      }),
    })
    await user.click(completeButton())

    expect(await screen.findByRole('heading', { name: /transaction/i })).toBeInTheDocument()
    expect(api.db.carts.filter((c) => c.transaction).length).toBe(2) // cart 3 + cart 1
    expect(api.cart(1).transaction.storeCreditAmount).toBe('236.00')
    expect(api.writes().filter((w) => w.path === '/api/carts/1/transaction')).toHaveLength(2)
  })

  it('shows the server message when checkout fails, and stays open', async () => {
    const api = installCartApi({
      failWith: (method, path) => method === 'POST' && path.endsWith('/transaction'),
    })
    const { user } = await openCart(api)
    await allocate(user, { bank: 236 })
    await user.click(completeButton())

    expect(await screen.findByRole('alert')).toHaveTextContent(/something broke/i)
    expect(completeButton()).toBeEnabled()
  })
})

describe('a completed cart', () => {
  it('is read-only and shows what was paid', async () => {
    const api = installCartApi()
    await openCart(api, 3, /marcus reyes/i)

    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /transaction/i })).toBeInTheDocument()
    expect(screen.getByText(/by priya shah/i)).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /complete buy/i })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /priya shah/i })).toBeDisabled()
  })

  it('shows both methods of a split payment from the stored amounts', async () => {
    const api = installCartApi()
    Object.assign(api.cart(3).transaction, {
      totalPrice: '18.00',
      bankTransferAmount: '8.00',
      storeCreditAmount: '10.00',
      payoutAmount: '19.50',
    })
    await openCart(api, 3, /marcus reyes/i)

    expect(screen.getByText('Bank transfer').nextSibling).toHaveTextContent('$8.00')
    expect(screen.getByText('Store credit').nextSibling).toHaveTextContent('$10.00 → $11.50 credit')
    expect(screen.getByText('Customer received').nextSibling).toHaveTextContent('$19.50')
  })

  it('shows the payout that was stored, even if the bonus rate would give a different one', async () => {
    const api = installCartApi()
    // Stored at a 10% bonus ($18.00 -> $19.80), not today's 15% ($20.70).
    api.cart(3).transaction.payoutAmount = '19.80'
    await openCart(api, 3, /marcus reyes/i)

    expect(screen.getByText('Customer received').nextSibling).toHaveTextContent('$19.80')
    expect(screen.queryByText('$20.70')).not.toBeInTheDocument()
  })
})

describe('the cart list', () => {
  async function openList(route = '/app/carts') {
    const user = userEvent.setup()
    renderRoute(<Carts />, { path: '/app/carts', route })
    await screen.findByRole('heading', { name: /^carts$/i })
    return { user }
  }

  it('lists carts with their buyers, card count and total from the server', async () => {
    installCartApi()
    await openList()
    const row = await screen.findByRole('link', { name: /dana whitfield/i })
    expect(row).toHaveTextContent('Bryan Kennedy')
    expect(row).toHaveTextContent('$236.00')
    expect(row).toHaveTextContent('5 cards')
    expect(screen.getByText('2 carts')).toBeInTheDocument()
  })

  it('filters by status on the server', async () => {
    const api = installCartApi()
    const { user } = await openList()
    await user.click(screen.getByRole('button', { name: /^completed$/i }))

    await waitFor(() => expect(screen.getByText('1 cart')).toBeInTheDocument())
    expect(screen.queryByRole('link', { name: /dana whitfield/i })).not.toBeInTheDocument()
    expect(api.calls.at(-1).query.get('status')).toBe('completed')
  })

  it('filters by buyer and names them', async () => {
    const api = installCartApi()
    await openList('/app/carts?buyer=3')
    expect(await screen.findByText(/assigned to priya shah/i)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /marcus reyes/i })).toBeInTheDocument()
    expect(api.calls.some((c) => c.query.get('buyerId') === '3')).toBe(true)
  })
})

describe('starting a cart', () => {
  async function openNewCart(api = installCartApi()) {
    const user = userEvent.setup()
    renderRoute(<NewCart />, { path: '/app/carts/new', route: '/app/carts/new' })
    await screen.findByRole('heading', { name: /new cart/i })
    await screen.findByRole('option', { name: /dana whitfield/i })
    return { user, api }
  }

  it('offers the real customers', async () => {
    await openNewCart()
    const picker = screen.getByLabelText('Customer')
    expect(within(picker).getByRole('option', { name: /marcus reyes/i })).toBeInTheDocument()
  })

  it('requires a customer', async () => {
    const { user } = await openNewCart()
    await user.click(screen.getByRole('button', { name: /create cart/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/pick a customer/i)
  })

  it('adds the signed-in buyer automatically, and says the cart can be handed off', async () => {
    await openNewCart()
    const you = await screen.findByRole('checkbox', { name: /bryan kennedy \(you\)/i })
    // The server always adds the creator, so the box can't be unticked here.
    expect(you).toBeChecked()
    expect(you).toBeDisabled()
    expect(screen.getByText(/hand it off later/i)).toBeInTheDocument()
  })

  it('creates the cart with numeric ids', async () => {
    const { user, api } = await openNewCart()
    await user.selectOptions(screen.getByLabelText('Customer'), 'Marcus Reyes')
    await user.click(await screen.findByRole('checkbox', { name: /priya shah/i }))
    await user.click(screen.getByRole('button', { name: /create cart/i }))

    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0]).toMatchObject({
      method: 'POST',
      path: '/api/carts',
      body: { customerId: 2, buyerIds: [2, 3] },
    })
  })

  it('needs a name on a new customer', async () => {
    const { user } = await openNewCart()
    await user.click(screen.getByRole('button', { name: /new customer/i }))
    await user.click(screen.getByRole('button', { name: /save customer/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/first and last name/i)
  })

  it('needs a phone or an email on a new customer', async () => {
    const { user } = await openNewCart()
    await user.click(screen.getByRole('button', { name: /new customer/i }))
    await user.type(screen.getByLabelText(/first name/i), 'Ada')
    await user.type(screen.getByLabelText(/last name/i), 'Lovelace')
    await user.click(screen.getByRole('button', { name: /save customer/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/phone number or an email/i)
  })

  it('saves a new customer with only an email and selects them', async () => {
    const { user, api } = await openNewCart()
    await user.click(screen.getByRole('button', { name: /new customer/i }))
    await user.type(screen.getByLabelText(/first name/i), 'Ada')
    await user.type(screen.getByLabelText(/last name/i), 'Lovelace')
    await user.type(screen.getByLabelText(/email/i), 'ada@example.com')
    await user.click(screen.getByRole('button', { name: /save customer/i }))

    const picker = screen.getByLabelText('Customer')
    await waitFor(() =>
      expect(within(picker).getByRole('option', { name: /ada lovelace/i }).selected).toBe(true),
    )
    // No Shopify id is invented for a customer made here.
    expect(api.db.customers.at(-1).shopifyCustomerId).toBeNull()
  })

  it("shows the server's reason when a customer is refused", async () => {
    const { user } = await openNewCart()
    await user.click(screen.getByRole('button', { name: /new customer/i }))
    await user.type(screen.getByLabelText(/first name/i), 'Dana')
    await user.type(screen.getByLabelText(/last name/i), 'Again')
    await user.type(screen.getByLabelText(/email/i), 'dana@example.com')
    await user.click(screen.getByRole('button', { name: /save customer/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/already has this email/i)
  })
})

describe('page shell', () => {
  // The bar used to render inside <main>, which left a band of page
  // background above it and forced a full-bleed break-out using vw -- and vw
  // counts the scrollbar, so every page scrolled sideways by its width.
  it('renders the app bar as a sibling of main, not inside it', async () => {
    installCartApi()
    renderRoute(<Cart />, { path: '/app/carts/:id', route: '/app/carts/1' })
    await screen.findByRole('heading', { name: /dana whitfield/i })

    const bar = document.querySelector('.app-bar')
    const main = document.querySelector('main')
    expect(bar).toBeInTheDocument()
    expect(main).toBeInTheDocument()
    expect(main.contains(bar)).toBe(false)
    expect(bar.parentElement).toBe(main.parentElement)
  })

  it('keeps exactly one h1 on the page', async () => {
    installCartApi()
    renderRoute(<Cart />, { path: '/app/carts/:id', route: '/app/carts/1' })
    await screen.findByRole('heading', { name: /dana whitfield/i })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})
