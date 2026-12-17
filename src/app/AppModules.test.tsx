import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalRepository } from '../data/localRepository'
import { createPortfolioRepository } from '../modules/portfolio/portfolioRepository'
import { App } from './App'
import { AppProvider } from './AppContext'

vi.mock('../utils/yahooFinance', async (original) => ({ ...await original<typeof import('../utils/yahooFinance')>(), searchYahooSecurities: vi.fn().mockResolvedValue([]) }))

async function fixtures() {
  const repository = new LocalRepository()
  await repository.initialize()
  const apple = await repository.addSecurity({ symbol: 'AAPL', name: 'Apple Inc.', currency: 'USD' })
  const microsoft = await repository.addSecurity({ symbol: 'MSFT', name: 'Microsoft', currency: 'USD' })
  await repository.saveSecurityPrices(apple.id, apple.symbol, apple.currency, [
    { priceDate: '2025-09-18', close: 100, adjustedClose: 100 },
    { priceDate: '2026-09-18', close: 125, adjustedClose: 125 },
  ])
  const watchlist = await repository.addWatchlist('Quality')
  for (const security of [apple, microsoft]) await repository.setWatchlistSecurity(watchlist.id, security.id, true)
  render(<AppProvider repository={repository}><App/></AppProvider>)
  await screen.findByRole('heading', { name: 'All Securities' })
  await screen.findByText('Apple Inc.')
  return { repository, watchlist }
}

describe('application modules', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

  it('starts in Research and switches to the separate Portfolio workspace', async () => {
    await fixtures()
    const researchTab = screen.getByRole('tab', { name: 'Research' })
    const portfolioTab = screen.getByRole('tab', { name: 'Portfolio' })
    const researchPanel = screen.getByRole('tabpanel', { name: 'Research' })
    expect(researchTab).toHaveAttribute('aria-selected', 'true')
    expect(researchTab).toHaveAttribute('aria-controls', researchPanel.id)
    expect(portfolioTab).toHaveAttribute('aria-selected', 'false')
    expect(screen.queryByRole('tabpanel', { name: 'Portfolio' })).not.toBeInTheDocument()

    fireEvent.click(portfolioTab)
    const portfolioPanel = screen.getByRole('tabpanel', { name: 'Portfolio' })
    expect(portfolioTab).toHaveAttribute('aria-selected', 'true')
    expect(portfolioTab).toHaveAttribute('aria-controls', portfolioPanel.id)
    expect(within(portfolioPanel).getByRole('heading', { name: 'Securities Accounts' })).toBeInTheDocument()
    expect(within(portfolioPanel).getByRole('button', { name: 'Securities Accounts' })).toHaveClass('active')
    expect(within(portfolioPanel).getByRole('button', { name: 'Cash Accounts' })).toBeInTheDocument()
    expect(within(portfolioPanel).queryByRole('button', { name: 'All Accounts' })).not.toBeInTheDocument()
    expect(within(portfolioPanel).getByRole('button', { name: 'All Securities' })).toBeInTheDocument()
    expect(within(portfolioPanel).getByRole('button', { name: 'Quality' })).toBeInTheDocument()
    expect(within(portfolioPanel).queryByRole('button', { name: 'Topics' })).not.toBeInTheDocument()
    expect(researchPanel).toHaveAttribute('aria-hidden', 'true')
    expect(researchPanel.querySelector('.research-workspace')).toHaveAttribute('inert')

    fireEvent.click(researchTab)
    expect(screen.getByRole('heading', { name: 'All Securities' })).toBeInTheDocument()
    expect(screen.getByRole('tabpanel', { name: 'Research' })).toBe(researchPanel)
  })

  it('preserves Research navigation, filtering, selection, and chart state across module switches', async () => {
    await fixtures()
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }))
    await screen.findByRole('heading', { name: 'Quality' })
    const search = screen.getByRole('searchbox', { name: 'Search securities' })
    fireEvent.change(search, { target: { value: 'Apple' } })
    const row = screen.getByText('Apple Inc.').closest('tr')!
    fireEvent.click(row)
    const chart = screen.getByRole('region', { name: 'AAPL — Apple Inc.' })
    await within(chart).findByRole('img', { name: /adjusted closing price in USD/i })
    fireEvent.click(within(chart).getByRole('button', { name: '2Y' }))

    const portfolioTab = screen.getByRole('tab', { name: 'Portfolio' })
    fireEvent.click(portfolioTab)
    portfolioTab.focus()
    const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
    const find = new KeyboardEvent('keydown', { key: 'f', ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true })
    dispatchEvent(find)
    expect(find.defaultPrevented).toBe(false)
    expect(portfolioTab).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })

    fireEvent.click(screen.getByRole('tab', { name: 'Research' }))
    expect(screen.getByRole('heading', { name: 'Quality' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search securities' })).toBe(search)
    expect(search).toHaveValue('Apple')
    expect(screen.queryByText('Microsoft')).not.toBeInTheDocument()
    expect(row).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'AAPL — Apple Inc.' })).toBe(chart)
    expect(within(chart).getByRole('button', { name: '2Y' })).toHaveClass('bp6-active')
  })

  it('creates accounts and records a trade across the two Portfolio account views', async () => {
    const { repository } = await fixtures()
    const [apple] = await repository.listSecurities()
    fireEvent.click(screen.getByRole('tab', { name: 'Portfolio' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cash Accounts' }))
    await screen.findByRole('heading', { name: 'No cash accounts yet' })
    fireEvent.click(screen.getByRole('button', { name: 'New account' }))
    let dialog = within(screen.getByRole('dialog', { name: 'New account' }))
    expect(dialog.queryByLabelText(/institution|closing date/i)).not.toBeInTheDocument()
    fireEvent.change(dialog.getByLabelText('Account name'), { target: { value: 'Broker cash' } })
    fireEvent.change(dialog.getByLabelText('Currency'), { target: { value: 'USD' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('USD 0')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Cash Accounts' })).queryByRole('columnheader', { name: 'Institution' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Securities Accounts' }))
    expect(await screen.findByRole('heading', { name: 'No securities accounts yet' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'New account' }))
    dialog = within(screen.getByRole('dialog', { name: 'New account' }))
    fireEvent.change(dialog.getByLabelText('Account name'), { target: { value: 'Broker custody' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Broker custody')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'New transaction' }))
    dialog = within(screen.getByRole('dialog', { name: 'New transaction' }))
    fireEvent.change(dialog.getByLabelText('Transaction type'), { target: { value: 'buy' } })
    const cashChoice = dialog.getByRole('option', { name: 'Broker cash · USD' }) as HTMLOptionElement
    const custodyChoice = dialog.getByRole('option', { name: 'Broker custody' }) as HTMLOptionElement
    fireEvent.change(dialog.getByLabelText('Cash account', { exact: true }), { target: { value: cashChoice.value } })
    fireEvent.change(dialog.getByLabelText('Securities account', { exact: true }), { target: { value: custodyChoice.value } })
    fireEvent.change(dialog.getByLabelText('Security', { exact: true }), { target: { value: apple.id } })
    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '0.25' } })
    fireEvent.change(dialog.getByLabelText('Gross amount'), { target: { value: '51.25' } })
    fireEvent.change(dialog.getByLabelText(/Fee/), { target: { value: '0.12' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
    expect(await within(screen.getByRole('table', { name: 'Securities Accounts' })).findByText('0.25')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cash Accounts' }))
    expect(await screen.findByText('USD -51.37')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Transactions' })).getByText('Buy')).toBeInTheDocument()
  })

  it('supports keyboard tab navigation and activation', async () => {
    await fixtures()
    const researchTab = screen.getByRole('tab', { name: 'Research' })
    const portfolioTab = screen.getByRole('tab', { name: 'Portfolio' })
    researchTab.focus()
    fireEvent.keyDown(researchTab, { key: 'ArrowRight' })
    expect(portfolioTab).toHaveFocus()
    fireEvent.keyPress(portfolioTab, { key: 'Enter', charCode: 13 })
    expect(portfolioTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { name: 'Securities Accounts' })).toBeInTheDocument()
    fireEvent.keyDown(portfolioTab, { key: 'ArrowLeft' })
    expect(researchTab).toHaveFocus()
    fireEvent.keyPress(researchTab, { key: ' ', charCode: 32 })
    expect(researchTab).toHaveAttribute('aria-selected', 'true')
  })

  it('books cash account context menu actions to the selected account', async () => {
    const { repository } = await fixtures()
    const portfolio = createPortfolioRepository(repository)
    const source = await portfolio.addAccount({ name: 'Broker cash', kind: 'cash', currencyCode: 'USD' })
    const destination = await portfolio.addAccount({ name: 'Savings', kind: 'cash', currencyCode: 'USD' })
    await portfolio.addAccount({ name: 'Francs', kind: 'cash', currencyCode: 'CHF' })
    fireEvent.click(screen.getByRole('tab', { name: 'Portfolio' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cash Accounts' }))
    const row = await screen.findByRole('row', { name: /^Broker cash/ })
    const actions = [
      { title: 'Deposit', kind: 'deposit', amount: '100' },
      { title: 'Withdrawal', kind: 'withdrawal', amount: '10' },
      { title: 'Transfer', kind: 'cash_transfer', amount: '15' },
      { title: 'Interest', kind: 'interest', amount: '1.25' },
      { title: 'Fees', kind: 'fee', amount: '0.25' },
    ]
    const otherActions = [
      { title: 'Buy', field: 'Quantity', cash: true },
      { title: 'Sell', field: 'Quantity', cash: true },
      { title: 'Dividend', field: 'Withholding tax', cash: true },
      { title: 'Tax', field: 'Amount', cash: true },
      { title: 'Securities transfer', field: 'Destination account', cash: false },
      { title: 'Opening cash balance', field: 'Amount', cash: true },
      { title: 'Opening position', field: 'Quantity', cash: false },
    ]

    for (const { title, kind, amount } of actions) {
      fireEvent.contextMenu(row, { clientX: 30, clientY: 70 })
      const action = await screen.findByRole('menuitem', { name: title })
      if (kind === 'deposit') {
        const items = screen.getAllByRole('menuitem')
        const dividers = screen.getAllByRole('separator')
        expect(dividers).toHaveLength(2)
        const [otherDivider, openingDivider] = dividers
        expect(items.map((item) => item.textContent)).toEqual([...actions, ...otherActions].map((item) => item.title))
        expect(items[actions.length - 1].compareDocumentPosition(otherDivider)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(otherDivider.compareDocumentPosition(items[actions.length])).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(items[items.length - 3].compareDocumentPosition(openingDivider)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(openingDivider.compareDocumentPosition(items[items.length - 2])).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      }
      fireEvent.click(action)
      const form = within(screen.getByRole('dialog', { name: title }))
      const account = form.getByLabelText(kind === 'cash_transfer' ? 'Source cash account' : 'Cash account')
      expect(account).toHaveValue(source.id)
      expect(account).toBeDisabled()
      if (kind === 'cash_transfer') {
        const destinationField = form.getByLabelText('Destination account')
        expect(within(destinationField).queryByRole('option', { name: /Francs|Broker cash/ })).not.toBeInTheDocument()
        fireEvent.change(destinationField, { target: { value: destination.id } })
      }
      fireEvent.change(form.getByLabelText('Amount'), { target: { value: amount } })
      fireEvent.click(form.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).not.toBeInTheDocument())
    }

    expect(within(row).getByText('USD 76')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /^Savings/ })).getByText('USD 15')).toBeInTheDocument()
    const transactions = await portfolio.listTransactions()
    expect(transactions).toHaveLength(actions.length)
    for (const { kind, amount } of actions) {
      expect(transactions).toContainEqual(expect.objectContaining({ kind, cashAccountId: source.id, cashAmount: amount }))
    }

    for (const { title, field, cash } of otherActions) {
      fireEvent.contextMenu(row, { clientX: 30, clientY: 70 })
      fireEvent.click(await screen.findByRole('menuitem', { name: title }))
      const form = within(screen.getByRole('dialog', { name: title }))
      expect(form.getByLabelText(new RegExp(`^${field}`))).toBeInTheDocument()
      const account = form.queryByLabelText('Cash account', { exact: true })
      if (cash) {
        expect(account).toHaveValue(source.id)
        expect(account).toBeDisabled()
      } else {
        expect(account).not.toBeInTheDocument()
        expect(form.getByLabelText(/^(Source )?securities account$/i)).toBeInTheDocument()
      }
      fireEvent.click(form.getByRole('button', { name: 'Cancel' }))
    }
  })

  it('keeps a Research form draft when visiting Portfolio and ignores Escape in the inactive form', async () => {
    await fixtures()
    fireEvent.click(screen.getByRole('button', { name: 'New security' }))
    const dialog = screen.getByRole('dialog', { name: 'New security' })
    fireEvent.change(within(dialog).getByLabelText('Company name'), { target: { value: 'Draft company' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Portfolio' }))
    expect(screen.queryByRole('dialog', { name: 'New security' })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByRole('tab', { name: 'Research' }))
    expect(screen.getByRole('dialog', { name: 'New security' })).toBe(dialog)
    expect(within(dialog).getByLabelText('Company name')).toHaveValue('Draft company')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'New security' })).not.toBeInTheDocument()
  })

  it('shares watchlists and taxonomies while keeping navigation and sidebar visibility scoped to each workspace', async () => {
    const { repository, watchlist } = await fixtures()
    const research = () => within(screen.getByRole('tabpanel', { name: 'Research' }))
    const portfolio = () => within(screen.getByRole('tabpanel', { name: 'Portfolio' }))

    fireEvent.click(research().getByRole('button', { name: 'Add Taxonomies' }))
    const newTaxonomy = within(screen.getByRole('dialog', { name: 'New taxonomy' }))
    fireEvent.change(newTaxonomy.getByLabelText('Name'), { target: { value: 'Asset classes' } })
    fireEvent.change(newTaxonomy.getByLabelText('Show in'), { target: { value: 'portfolio' } })
    fireEvent.click(newTaxonomy.getByRole('button', { name: 'Save' }))
    await expect.poll(async () => (await repository.listTaxonomies())[0]?.visibility).toBe('portfolio')
    expect(research().queryByRole('button', { name: 'Asset classes' })).not.toBeInTheDocument()
    fireEvent.click(research().getByRole('button', { name: 'Topics' }))

    fireEvent.click(screen.getByRole('tab', { name: 'Portfolio' }))
    fireEvent.click(portfolio().getByRole('button', { name: 'Asset classes' }))
    expect(portfolio().getByRole('heading', { name: 'Asset classes' })).toBeInTheDocument()
    fireEvent.click(portfolio().getByRole('button', { name: 'Quality' }))
    expect(await portfolio().findByText('Apple Inc.')).toBeInTheDocument()
    fireEvent.contextMenu(portfolio().getByRole('button', { name: 'Quality' }), { clientX: 40, clientY: 70 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const editWatchlist = within(screen.getByRole('dialog', { name: 'Edit watchlist' }))
    expect(editWatchlist.getByLabelText('Show in')).toHaveValue('both')
    fireEvent.change(editWatchlist.getByLabelText('Show in'), { target: { value: 'research' } })
    fireEvent.click(editWatchlist.getByRole('button', { name: 'Save' }))
    expect(await portfolio().findByRole('heading', { name: 'Securities Accounts' })).toBeInTheDocument()
    expect(portfolio().queryByRole('button', { name: 'Quality' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Research' }))
    expect(research().getByRole('button', { name: 'Topics' })).toHaveClass('active')
    expect(research().getByRole('button', { name: 'Quality' })).toBeInTheDocument()
    expect(research().queryByRole('button', { name: 'Asset classes' })).not.toBeInTheDocument()
    const restored = new LocalRepository()
    await restored.initialize()
    expect(await restored.listWatchlists()).toEqual([{ ...watchlist, visibility: 'research' }])
    expect(await restored.listSecurities(watchlist.id)).toHaveLength(2)
    expect(await restored.listTaxonomies()).toEqual([expect.objectContaining({ name: 'Asset classes', visibility: 'portfolio' })])
  })

  it('updates an open Research watchlist when a security is removed from it in Portfolio', async () => {
    await fixtures()
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }))
    expect(await screen.findByRole('button', { name: 'Actions for Apple Inc.' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Portfolio' }))
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Apple Inc.' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove from watchlist' }))
    await expect.poll(() => screen.queryByRole('button', { name: 'Actions for Apple Inc.' })).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Research' }))
    expect(screen.getByRole('heading', { name: 'Quality' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for Apple Inc.' })).not.toBeInTheDocument()
  })
})
