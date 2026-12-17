import { useEffect, useId, useState } from 'react'
import { Callout, HTMLTable } from '@blueprintjs/core'
import type { Security } from '../../domain/types'
import { currentLocalPriceDate } from '../../utils/priceUpdates'
import { usePortfolioSecurity } from './PortfolioSecurityContext'
import { portfolioBalances, type PortfolioAccount, type PortfolioTransaction } from './portfolioLedger'
import { PortfolioTransactionsTable } from './PortfolioTransactionsTable'

export function SecurityPortfolioDetails({ security }: { security: Security }) {
  const portfolio = usePortfolioSecurity()
  const repository = portfolio?.repository
  const headingId = useId()
  const [data, setData] = useState<{ accounts: PortfolioAccount[]; transactions: PortfolioTransaction[] }>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!repository) return
    let active = true
    Promise.all([repository.listAccounts(), repository.listTransactions(security.id)]).then(([accounts, transactions]) => {
      if (!active) return
      setData({ accounts, transactions })
      setError('')
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)) })
    return () => { active = false }
  }, [repository, security.id, portfolio?.revision])

  if (!portfolio) return null
  const { positions } = portfolioBalances(data?.transactions ?? [], currentLocalPriceDate())
  const holdings = data?.accounts.flatMap((account) => {
    const quantity = positions.get(account.id)?.get(security.id)
    return quantity ? [{ account, quantity }] : []
  }) ?? []
  return <section className="content-panel security-portfolio-details" aria-labelledby={headingId}>
    <h2 id={headingId}>Portfolio</h2>
    {error && <Callout intent="danger" role="alert" title="Could not load portfolio activity">{error}</Callout>}
    {!data && !error && <p role="status" className="muted">Loading portfolio activity…</p>}
    {data && <>
      <h3>Holdings</h3>
      {holdings.length ? <HTMLTable compact striped className="portfolio-table" aria-label="Holdings">
        <thead><tr><th scope="col">Securities account</th><th scope="col">Quantity</th></tr></thead>
        <tbody>{holdings.map(({ account, quantity }) => <tr key={account.id}><td role="rowheader">{account.name}</td><td>{quantity}</td></tr>)}</tbody>
      </HTMLTable> : <p className="muted">No current holdings.</p>}
      <h3>Transactions</h3>
      {data.transactions.length ? <PortfolioTransactionsTable transactions={data.transactions} accounts={data.accounts}
        securities={[security]} onEdit={(transaction) => portfolio.openTransaction(security.id, transaction)}/>
        : <p className="muted">No transactions for this security.</p>}
    </>}
  </section>
}
