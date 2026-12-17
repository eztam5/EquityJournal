import { beforeEach, describe, expect, it } from 'vitest'
import { LocalRepository } from '../../data/localRepository'
import { portfolioBalances } from './portfolioLedger'
import { createPortfolioRepository } from './portfolioRepository'

async function setup() {
  const equity = new LocalRepository()
  await equity.initialize()
  const security = await equity.addSecurity({ name: 'Apple Inc.', symbol: 'AAPL', currency: 'USD' })
  const portfolio = createPortfolioRepository(equity)
  const cash = await portfolio.addAccount({ name: 'Cash', kind: 'cash', currencyCode: 'usd' })
  const savings = await portfolio.addAccount({ name: 'Savings', kind: 'cash', currencyCode: 'USD' })
  const securities = await portfolio.addAccount({ name: 'Custody', kind: 'securities' })
  return { equity, portfolio, security, cash, savings, securities }
}

describe('Portfolio ledger', () => {
  beforeEach(() => localStorage.clear())

  it('derives exact, dated balances and positions from saved events and preserves referenced securities', async () => {
    const { equity, portfolio, security, cash, savings, securities } = await setup()
    const effectiveDate = '2026-12-15'
    await portfolio.saveTransaction({ kind: 'opening_cash', effectiveDate, cashAccountId: cash.id, cashAmount: '100.10' })
    const trade = await portfolio.saveTransaction({
      kind: 'buy', effectiveDate, cashAccountId: cash.id, securitiesAccountId: securities.id,
      securityId: security.id, cashAmount: '30.10', feeAmount: '0.20', quantity: '0.125',
    })
    await portfolio.saveTransaction({ kind: 'dividend', effectiveDate, cashAccountId: cash.id, securityId: security.id, cashAmount: '0.4', withholdingAmount: '0.1' })
    await portfolio.saveTransaction({ kind: 'cash_transfer', effectiveDate: '2026-12-16', cashAccountId: cash.id, destinationAccountId: savings.id, cashAmount: '10' })
    const secondCustody = await portfolio.addAccount({ name: 'Second custody', kind: 'securities' })
    await portfolio.saveTransaction({ kind: 'securities_transfer', effectiveDate: '2026-12-16', securitiesAccountId: securities.id, destinationAccountId: secondCustody.id, securityId: security.id, quantity: '0.025' })

    const reopened = createPortfolioRepository(equity)
    const transactions = await reopened.listTransactions()
    const beforeTransfer = portfolioBalances(transactions, effectiveDate)
    expect(beforeTransfer.cash.get(cash.id)).toBe('70.1')
    expect(beforeTransfer.positions.get(securities.id)?.get(security.id)).toBe('0.125')
    const afterTransfer = portfolioBalances(transactions, '2026-12-16')
    expect(afterTransfer.cash.get(cash.id)).toBe('60.1')
    expect(afterTransfer.cash.get(savings.id)).toBe('10')
    expect(afterTransfer.positions.get(securities.id)?.get(security.id)).toBe('0.1')
    expect(afterTransfer.positions.get(secondCustody.id)?.get(security.id)).toBe('0.025')
    await expect(equity.deleteSecurity(security.id)).rejects.toThrow('used in a portfolio transaction')

    await reopened.saveTransaction({ ...trade, quantity: '0.25' }, trade.id)
    const edited = await reopened.listTransactions()
    expect(edited).toHaveLength(5)
    expect(portfolioBalances(edited, effectiveDate).positions.get(securities.id)?.get(security.id)).toBe('0.25')
  })

  it('rejects wrong account kinds, mismatched currencies, invalid decimals and absent securities', async () => {
    const { portfolio, cash, securities } = await setup()
    const franc = await portfolio.addAccount({ name: 'Francs', kind: 'cash', currencyCode: 'CHF' })
    const effectiveDate = '2026-12-15'
    await expect(portfolio.saveTransaction({ kind: 'deposit', effectiveDate, cashAccountId: securities.id, cashAmount: '3' })).rejects.toThrow('cash account')
    await expect(portfolio.saveTransaction({ kind: 'cash_transfer', effectiveDate, cashAccountId: cash.id, destinationAccountId: franc.id, cashAmount: '3' })).rejects.toThrow('same currency')
    await expect(portfolio.saveTransaction({ kind: 'deposit', effectiveDate, cashAccountId: cash.id, cashAmount: 'NaN' })).rejects.toThrow('valid cash amount')
    await expect(portfolio.saveTransaction({ kind: 'opening_position', effectiveDate, securitiesAccountId: securities.id, quantity: '1', securityId: 'absent' })).rejects.toThrow('no longer exists')
    expect(await portfolio.listTransactions()).toEqual([])
  })

  it('stores interest credits, interest charges, fees and taxes as distinct cash events', async () => {
    const { portfolio, cash } = await setup()
    const input = { cashAccountId: cash.id, effectiveDate: '2026-12-15' }
    await portfolio.saveTransaction({ ...input, kind: 'interest', cashAmount: '0.45' })
    await portfolio.saveTransaction({ ...input, kind: 'interest', cashAmount: '-0.10' })
    await portfolio.saveTransaction({ ...input, kind: 'fee', cashAmount: '0.05' })
    await portfolio.saveTransaction({ ...input, kind: 'tax', cashAmount: '0.05' })
    const transactions = await portfolio.listTransactions()
    expect(transactions.map(({ kind }) => kind).sort()).toEqual(['fee', 'interest', 'interest', 'tax'])
    expect(portfolioBalances(transactions, input.effectiveDate).cash.get(cash.id)).toBe('0.25')
  })
})
