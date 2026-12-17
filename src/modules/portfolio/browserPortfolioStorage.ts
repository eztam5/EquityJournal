import type { PortfolioAccount, PortfolioTransaction } from './portfolioLedger'

const STORAGE_KEY = 'equity-journal.portfolio-development.v1'

interface PortfolioData {
  accounts: PortfolioAccount[]
  transactions: PortfolioTransaction[]
}

function readPortfolio(): PortfolioData {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (!stored) return { accounts: [], transactions: [] }
  const { accounts, transactions }: PortfolioData = JSON.parse(stored)
  return { accounts: accounts.map(({ id, name, kind, currencyCode }) => ({ id, name, kind, currencyCode })), transactions }
}

export function isPortfolioSecurityInUse(securityId: string): boolean {
  return readPortfolio().transactions.some((transaction) => transaction.securityId === securityId)
}

export const browserPortfolioStorage = {
  async listAccounts() { return readPortfolio().accounts },
  async listTransactions(securityId?: string) {
    const { transactions } = readPortfolio()
    return securityId === undefined ? transactions : transactions.filter((transaction) => transaction.securityId === securityId)
  },
  async insertAccount(account: PortfolioAccount) {
    const data = readPortfolio()
    data.accounts.push(account)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  },
  async writeTransaction(transaction: PortfolioTransaction, update: boolean) {
    const data = readPortfolio()
    if (update) {
      const index = data.transactions.findIndex((item) => item.id === transaction.id)
      if (index === -1) throw new Error('This transaction no longer exists.')
      data.transactions[index] = transaction
    } else {
      data.transactions.push(transaction)
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  },
}
