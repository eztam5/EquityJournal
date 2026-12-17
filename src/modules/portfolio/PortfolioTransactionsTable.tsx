import { Button, HTMLTable } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import type { Security } from '../../domain/types'
import { useSecurityTransactionMenu } from './PortfolioSecurityContext'
import { transactionType, type PortfolioAccount, type PortfolioTransaction } from './portfolioLedger'

export function PortfolioSecurityLink({ security }: { security: Security }) {
  const { openSecurity } = useApp()
  const openSecurityMenu = useSecurityTransactionMenu()
  return <button type="button" className="portfolio-security-link" onClick={() => openSecurity(security.id)}
    onContextMenu={(event) => openSecurityMenu(event, security.id)}>{security.symbol}</button>
}

export function PortfolioTransactionsTable({ transactions, accounts, securities, onEdit }: {
  transactions: PortfolioTransaction[]; accounts: PortfolioAccount[]; securities: Security[]
  onEdit(transaction: PortfolioTransaction): void
}) {
  const accountsById = new Map(accounts.map((account) => [account.id, account.name]))
  const securitiesById = new Map(securities.map((security) => [security.id, security]))

  function accountNames(transaction: PortfolioTransaction) {
    const names = [transaction.cashAccountId, transaction.securitiesAccountId].flatMap((id) => id ? [accountsById.get(id) ?? id] : [])
    const destination = transaction.destinationAccountId
    return destination ? `${names.join(', ')} → ${accountsById.get(destination) ?? destination}` : names.join(', ')
  }

  return <div className="content-panel portfolio-table-scroll">
    <HTMLTable compact interactive striped className="portfolio-table" aria-label="Transactions">
      <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Accounts</th><th scope="col">Security</th><th scope="col">Quantity</th><th scope="col">Cash amount</th><th scope="col">Fee or tax</th><th scope="col">Note</th><th scope="col" className="portfolio-transaction-actions">Actions</th></tr></thead>
      <tbody>{transactions.map((transaction) => {
        const adjustment = transaction.feeAmount ?? transaction.withholdingAmount
        const label = transactionType(transaction.kind).label
        const security = transaction.securityId ? securitiesById.get(transaction.securityId) : undefined
        return <tr key={transaction.id}>
          <td>{transaction.effectiveDate}</td><td>{label}</td><td>{accountNames(transaction)}</td>
          <td>{security ? <PortfolioSecurityLink security={security}/> : transaction.securityId ?? '—'}</td>
          <td>{transaction.quantity ?? '—'}</td><td>{transaction.cashAmount ? `${transaction.cashCurrency} ${transaction.cashAmount}` : '—'}</td>
          <td>{adjustment ? `${transaction.cashCurrency} ${adjustment}` : '—'}</td><td>{transaction.note ?? '—'}</td>
          <td className="portfolio-transaction-actions"><Button icon="edit" size="small" variant="minimal" aria-label={`Edit ${label.toLowerCase()} on ${transaction.effectiveDate}`} onClick={() => onEdit(transaction)}/></td>
        </tr>
      })}</tbody>
    </HTMLTable>
  </div>
}
