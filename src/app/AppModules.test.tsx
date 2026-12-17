import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalRepository } from '../data/localRepository'
import { createPortfolioRepository } from '../modules/portfolio/portfolioRepository'
import { App } from './App'
import { AppProvider } from './AppContext'

vi.mock('../utils/yahooFinance', async (original) => ({ ...await original<typeof import('../utils/yahooFinance')>(), searchYahooSecurities: vi.fn().mockResolvedValue([]) }))

async function fixtures({ legacyVisibility = false } = {}) {
  const repository = new LocalRepository()
  await repository.initialize()
  const apple = await repository.addSecurity({ symbol: 'AAPL', name: 'Apple Inc.', currency: 'USD' })
  const microsoft = await repository.addSecurity({ symbol: 'MSFT', name: 'Microsoft', currency: 'USD' })
  await repository.saveSecurityPrices(apple.id, apple.symbol, apple.currency, [
    { priceDate: '2025-09-18', close: 100, adjustedClose: 100 },
    { priceDate: '2026-09-18', close: 125, adjustedClose: 125 },
  ])
  const watchlist = await repository.addWatchlist('Quality', legacyVisibility ? 'portfolio' : undefined)
  for (const security of [apple, microsoft]) await repository.setWatchlistSecurity(watchlist.id, security.id, true)
  if (legacyVisibility) {
    await repository.addWatchlist('Research watchlist', 'research')
    await repository.addTaxonomy({ name: 'Asset classes', description: '', color: '#6789AB', visibility: 'portfolio' })
  }
  const topic = await repository.addResearchTopic('Cloud infrastructure')
  await repository.setResearchTopicRelations(topic.id, [apple.id], [])
  render(<AppProvider repository={repository}><App/></AppProvider>)
  await screen.findByRole('heading', { name: 'All Securities' })
  await screen.findByText('Apple Inc.')
  return { repository, watchlist, apple }
}

describe('unified application workspace', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

  it('starts with one sidebar for securities, research, and accounts', async () => {
    await fixtures()
    const sidebar = within(screen.getByRole('complementary'))
    expect(screen.queryByRole('tab', { name: /^(Research|Portfolio)$/ })).not.toBeInTheDocument()
    for (const name of ['All Securities', 'Quality', 'Topics', 'Securities Accounts', 'Cash Accounts', 'Add Taxonomies']) {
      expect(sidebar.getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(sidebar.getByRole('button', { name: 'Topics' }))
    expect(screen.getByRole('heading', { name: 'Research Topics' })).toBeInTheDocument()
    fireEvent.click(sidebar.getByRole('button', { name: 'Securities Accounts' }))
    expect(screen.getByRole('heading', { name: 'Securities Accounts' })).toBeInTheDocument()
    expect(sidebar.getByRole('button', { name: 'Securities Accounts' })).toHaveClass('active')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'Research Topics' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'All Securities' })).toBeInTheDocument()
  })

  it('books a transaction from a watchlist and shows its holdings and history on the security page', async () => {
    const { repository, apple } = await fixtures()
    const portfolio = createPortfolioRepository(repository)
    const cash = await portfolio.addAccount({ name: 'Broker cash', kind: 'cash', currencyCode: 'USD' })
    const custody = await portfolio.addAccount({ name: 'Custody', kind: 'securities' })
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }))
    await screen.findByRole('heading', { name: 'Quality' })
    const search = screen.getByRole('searchbox', { name: 'Search securities' })
    fireEvent.change(search, { target: { value: 'Apple' } })
    const row = screen.getByText('Apple Inc.').closest('tr')!
    fireEvent.click(row)
    const chart = screen.getByRole('region', { name: 'AAPL — Apple Inc.' })
    await within(chart).findByRole('img', { name: /adjusted closing price in USD/i })
    fireEvent.click(within(chart).getByRole('button', { name: '2Y' }))

    fireEvent.contextMenu(row, { clientX: 30, clientY: 70 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New transaction' }))
    await screen.findByLabelText('Gross amount')
    const form = within(screen.getByRole('dialog', { name: 'New transaction' }))
    expect(form.getByLabelText('Security')).toHaveValue(apple.id)
    expect(form.getByLabelText('Security')).toBeDisabled()
    fireEvent.change(form.getByLabelText('Transaction type'), { target: { value: 'sell' } })
    fireEvent.change(form.getByLabelText('Transaction type'), { target: { value: 'buy' } })
    expect(form.getByLabelText('Security')).toHaveValue(apple.id)
    fireEvent.change(form.getByLabelText('Cash account'), { target: { value: cash.id } })
    fireEvent.change(form.getByLabelText('Securities account'), { target: { value: custody.id } })
    fireEvent.change(form.getByLabelText('Quantity'), { target: { value: '1.5' } })
    fireEvent.change(form.getByLabelText('Gross amount'), { target: { value: '150' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New transaction' })).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Quality' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search securities' })).toBe(search)
    expect(search).toHaveValue('Apple')
    expect(screen.queryByText('Microsoft')).not.toBeInTheDocument()
    expect(row).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'AAPL — Apple Inc.' })).toBe(chart)
    expect(within(chart).getByRole('button', { name: '2Y' })).toHaveClass('bp6-active')

    fireEvent.doubleClick(row)
    expect(await screen.findByRole('heading', { name: 'AAPL' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Journal' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Documents/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Price history' })).toBeInTheDocument()
    expect(await within(await screen.findByRole('table', { name: 'Holdings' })).findByText('1.5')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Transactions' })).getByText('Buy')).toBeInTheDocument()
  })

  it('creates accounts and records a trade across the two Portfolio account views', async () => {
    const { repository } = await fixtures()
    const [apple] = await repository.listSecurities()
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
    const transactions = within(screen.getByRole('table', { name: 'Transactions' }))
    expect(transactions.getByText('Buy')).toBeInTheDocument()
    const security = transactions.getByRole('button', { name: 'AAPL' })
    fireEvent.contextMenu(security, { clientX: 30, clientY: 70 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New transaction' }))
    expect(await screen.findByLabelText('Security', { exact: true })).toHaveValue(apple.id)
    const transactionForm = within(screen.getByRole('dialog', { name: 'New transaction' }))
    fireEvent.change(transactionForm.getByLabelText('Transaction type'), { target: { value: 'dividend' } })
    fireEvent.change(transactionForm.getByLabelText('Cash account', { exact: true }), { target: { value: cashChoice.value } })
    fireEvent.change(transactionForm.getByLabelText('Gross amount'), { target: { value: '1' } })
    fireEvent.click(transactionForm.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('USD -50.37')).toBeInTheDocument()
    fireEvent.click(security)
    expect(await screen.findByRole('heading', { name: 'AAPL' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Journal' })).toBeInTheDocument()
  })

  it('books cash account context menu actions to the selected account', async () => {
    const { repository } = await fixtures()
    const portfolio = createPortfolioRepository(repository)
    const source = await portfolio.addAccount({ name: 'Broker cash', kind: 'cash', currencyCode: 'USD' })
    const destination = await portfolio.addAccount({ name: 'Savings', kind: 'cash', currencyCode: 'USD' })
    await portfolio.addAccount({ name: 'Francs', kind: 'cash', currencyCode: 'CHF' })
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

  it('opens a research topic from accounts and offers the transaction action on its related securities', async () => {
    await fixtures()
    fireEvent.click(screen.getByRole('button', { name: 'Cash Accounts' }))
    fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cloud infrastructure' }))
    expect(await screen.findByRole('heading', { name: 'Cloud infrastructure' })).toBeInTheDocument()
    const related = within(screen.getByRole('list', { name: 'Related securities' }))
    const security = related.getByRole('button', { name: /AAPL|Apple/ })
    fireEvent.contextMenu(security, { clientX: 30, clientY: 70 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New transaction' }))
    const dialog = within(screen.getByRole('dialog', { name: 'New transaction' }))
    expect(await dialog.findByText(/Add an account/)).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }))
    fireEvent.click(security)
    expect(await screen.findByRole('heading', { name: 'AAPL' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Journal' })).toBeInTheDocument()
  })

  it('shows watchlists and taxonomies with legacy visibility settings and lets users edit them', async () => {
    const { repository, watchlist } = await fixtures({ legacyVisibility: true })
    const sidebar = within(screen.getByRole('complementary'))
    expect(sidebar.getByRole('button', { name: 'Research watchlist' })).toBeInTheDocument()
    fireEvent.click(sidebar.getByRole('button', { name: 'Asset classes' }))
    expect(screen.getByRole('heading', { name: 'Asset classes' })).toBeInTheDocument()

    fireEvent.click(sidebar.getByRole('button', { name: 'Add Taxonomies' }))
    const newTaxonomy = within(screen.getByRole('dialog', { name: 'New taxonomy' }))
    fireEvent.change(newTaxonomy.getByLabelText('Name'), { target: { value: 'Industries' } })
    expect(newTaxonomy.queryByLabelText('Show in')).not.toBeInTheDocument()
    fireEvent.click(newTaxonomy.getByRole('button', { name: 'Save' }))
    expect(await sidebar.findByRole('button', { name: 'Industries' })).toBeInTheDocument()

    fireEvent.click(sidebar.getByRole('button', { name: 'Quality' }))
    expect(await screen.findByText('Apple Inc.')).toBeInTheDocument()
    fireEvent.contextMenu(sidebar.getByRole('button', { name: 'Quality' }), { clientX: 40, clientY: 70 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const editWatchlist = within(screen.getByRole('dialog', { name: 'Edit watchlist' }))
    expect(editWatchlist.queryByLabelText('Show in')).not.toBeInTheDocument()
    fireEvent.change(editWatchlist.getByLabelText('List name'), { target: { value: 'Quality companies' } })
    fireEvent.click(editWatchlist.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { name: 'Quality companies' })).toBeInTheDocument()
    expect(await repository.listWatchlists()).toContainEqual({ ...watchlist, name: 'Quality companies' })
    expect(await repository.listSecurities(watchlist.id)).toHaveLength(2)
  })

  it('updates the watchlist when a security is removed from it', async () => {
    await fixtures()
    fireEvent.click(screen.getByRole('button', { name: 'Quality' }))
    expect(await screen.findByRole('button', { name: 'Actions for Apple Inc.' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Apple Inc.' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove from watchlist' }))
    await expect.poll(() => screen.queryByRole('button', { name: 'Actions for Apple Inc.' })).toBeNull()

    expect(screen.getByRole('heading', { name: 'Quality' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for Apple Inc.' })).not.toBeInTheDocument()
  })
})
