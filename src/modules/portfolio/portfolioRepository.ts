import Database from '@tauri-apps/plugin-sql'
import { uuid, type EquityRepository } from '../../data/repository'
import { EQUITY_DATABASE_URL } from '../../data/sqlite'
import { browserPortfolioStorage } from './browserPortfolioStorage'
import { prepareAccount, prepareTransaction, type AccountInput, type PortfolioAccount, type PortfolioTransaction, type TransactionInput } from './portfolioLedger'

interface PortfolioStorage {
  listAccounts(): Promise<PortfolioAccount[]>
  listTransactions(securityId?: string): Promise<PortfolioTransaction[]>
  insertAccount(account: PortfolioAccount): Promise<void>
  writeTransaction(transaction: PortfolioTransaction, update: boolean): Promise<void>
}

function sqlitePortfolioStorage(): PortfolioStorage {
  // AppProvider has already loaded and migrated this pool when the Portfolio module mounts.
  const db = Database.get(EQUITY_DATABASE_URL)
  return {
    listAccounts: () => db.select<PortfolioAccount[]>(`
      SELECT id, name, kind, currency_code AS currencyCode
      FROM portfolio_accounts`),
    listTransactions: (securityId) => db.select<PortfolioTransaction[]>(`
      SELECT id, kind, effective_date AS effectiveDate, cash_account_id AS cashAccountId,
        securities_account_id AS securitiesAccountId, destination_account_id AS destinationAccountId,
        security_id AS securityId, cash_currency AS cashCurrency, cash_amount AS cashAmount, quantity,
        fee_amount AS feeAmount, withholding_amount AS withholdingAmount,
        broker_reference AS brokerReference, note
      FROM portfolio_transactions${securityId === undefined ? '' : ' WHERE security_id = $1'}`,
    securityId === undefined ? [] : [securityId]),
    async insertAccount(account) {
      await db.execute(`INSERT INTO portfolio_accounts (id, name, kind, currency_code)
        VALUES ($1, $2, $3, $4)`, [account.id, account.name, account.kind, account.currencyCode])
    },
    async writeTransaction(transaction, update) {
      const values = [transaction.id, transaction.kind, transaction.effectiveDate, transaction.cashAccountId,
        transaction.securitiesAccountId, transaction.destinationAccountId, transaction.securityId,
        transaction.cashCurrency, transaction.cashAmount, transaction.quantity, transaction.feeAmount,
        transaction.withholdingAmount, transaction.brokerReference, transaction.note]
      if (update) {
        const result = await db.execute(`UPDATE portfolio_transactions SET kind = $2, effective_date = $3,
          cash_account_id = $4, securities_account_id = $5, destination_account_id = $6, security_id = $7,
          cash_currency = $8, cash_amount = $9, quantity = $10, fee_amount = $11, withholding_amount = $12,
          broker_reference = $13, note = $14 WHERE id = $1`, values)
        if (!result.rowsAffected) throw new Error('This transaction no longer exists.')
        return
      }
      await db.execute(`INSERT INTO portfolio_transactions (id, kind, effective_date, cash_account_id,
        securities_account_id, destination_account_id, security_id, cash_currency, cash_amount, quantity,
        fee_amount, withholding_amount, broker_reference, note)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`, values)
    },
  }
}

export function createPortfolioRepository(equity: Pick<EquityRepository, 'listSecurities'>) {
  const storage = '__TAURI_INTERNALS__' in window ? sqlitePortfolioStorage() : browserPortfolioStorage
  return {
    async listAccounts() {
      return (await storage.listAccounts()).sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    },
    async listTransactions(securityId?: string) {
      return (await storage.listTransactions(securityId)).sort((left, right) => right.effectiveDate.localeCompare(left.effectiveDate) || left.id.localeCompare(right.id))
    },
    async addAccount(input: AccountInput) {
      const account = prepareAccount(uuid(), input)
      await storage.insertAccount(account)
      return account
    },
    async saveTransaction(input: TransactionInput, id?: string) {
      const transaction = prepareTransaction(id ?? uuid(), input, await storage.listAccounts())
      if (transaction.securityId && !(await equity.listSecurities()).some((security) => security.id === transaction.securityId)) {
        throw new Error('This security no longer exists.')
      }
      await storage.writeTransaction(transaction, id !== undefined)
      return transaction
    },
  }
}

export type PortfolioRepository = ReturnType<typeof createPortfolioRepository>
