import { useEffect, useMemo, useState } from 'react'
import { Button, Callout, HTMLTable, Icon, InputGroup } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import { PageHeader } from '../../components/PageHeader'
import { currentLocalPriceDate } from '../../utils/priceUpdates'
import { AccountForm, TransactionForm } from './PortfolioForms'
import { portfolioBalances, transactionType, type AccountKind, type PortfolioAccount, type PortfolioTransaction } from './portfolioLedger'
import { createPortfolioRepository } from './portfolioRepository'
import './portfolio.css'

export function AccountsView({ kind }: { kind: AccountKind }) {
  const app = useApp()
  const [repository] = useState(() => createPortfolioRepository(app.repository))
  const [data, setData] = useState<{ accounts: PortfolioAccount[]; transactions: PortfolioTransaction[] }>()
  const [error, setError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [asOf, setAsOf] = useState(currentLocalPriceDate)
  const [dialog, setDialog] = useState<'account' | 'transaction' | PortfolioTransaction>()

  useEffect(() => {
    let current = true
    Promise.all([repository.listAccounts(), repository.listTransactions()]).then(([accounts, transactions]) => {
      if (current) setData({ accounts, transactions })
    }, (reason) => {
      if (current) setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => { current = false }
  }, [repository, loadAttempt])

  const date = asOf || currentLocalPriceDate()
  const balances = useMemo(() => portfolioBalances(data?.transactions ?? [], date), [data?.transactions, date])
  const title = kind === 'cash' ? 'Cash Accounts' : 'Securities Accounts'
  const accounts = data?.accounts.filter((account) => account.kind === kind) ?? []
  const accountsById = new Map(data?.accounts.map((account) => [account.id, account]))
  const securitiesById = new Map(app.securities.map((security) => [security.id, security]))
  const transactions = data?.transactions.filter((transaction) => {
    if (transaction.effectiveDate > date) return false
    return [transaction.cashAccountId, transaction.securitiesAccountId, transaction.destinationAccountId]
      .some((id) => id && accountsById.get(id)?.kind === kind)
  }).toSorted((left, right) => right.effectiveDate.localeCompare(left.effectiveDate) || left.id.localeCompare(right.id)) ?? []

  function accountNames(transaction: PortfolioTransaction) {
    const names = [transaction.cashAccountId, transaction.securitiesAccountId]
      .flatMap((id) => id ? [accountsById.get(id)?.name ?? id] : [])
    const destination = transaction.destinationAccountId
    return destination ? `${names.join(', ')} → ${accountsById.get(destination)?.name ?? destination}` : names.join(', ')
  }

  return <main className="content page portfolio-page">
    <PageHeader title={title} className="portfolio-page-header" actions={<>
      <Button icon="add" text="New account" disabled={!data} onClick={() => setDialog('account')}/>
      <Button icon="add" text="New transaction" intent="primary" disabled={!data?.accounts.length} onClick={() => setDialog('transaction')}/>
    </>}/>
    {error && <Callout intent="danger" role="alert" title="Could not load accounts">
      <p>{error}</p>
      <Button text="Retry" onClick={() => { setError(''); setLoadAttempt((attempt) => attempt + 1) }}/>
    </Callout>}
    {!data && !error && <div className="empty-state" role="status">Loading accounts…</div>}
    {data && !accounts.length && <section className="portfolio-empty-state" aria-labelledby="portfolio-welcome-title">
      <Icon icon={kind === 'cash' ? 'dollar' : 'chart'} size={32} aria-hidden="true"/>
      <h2 id="portfolio-welcome-title">No {kind} accounts yet</h2>
    </section>}
    {data && accounts.length > 0 && <div className="portfolio-ledger">
      <label className="portfolio-as-of">As of <InputGroup type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)}/></label>
      <div className="portfolio-table-scroll">
        <HTMLTable compact striped className="portfolio-table" aria-label={title}>
          <thead><tr><th scope="col">Account</th><th scope="col">{kind === 'cash' ? 'Balance' : 'Holdings'}</th></tr></thead>
          <tbody>{accounts.map((account) => {
            const positions = [...(balances.positions.get(account.id) ?? [])].map(([id, quantity]) => ({ id, symbol: securitiesById.get(id)?.symbol ?? id, quantity }))
              .sort((left, right) => left.symbol.localeCompare(right.symbol))
            return <tr key={account.id}>
              <th scope="row">{account.name}</th>
              <td>{account.kind === 'cash' ? `${account.currencyCode} ${balances.cash.get(account.id) ?? '0'}` : positions.length
                ? <ul className="portfolio-holdings">{positions.map(({ id, symbol, quantity }) => <li key={id}>{symbol} <span>{quantity}</span></li>)}</ul> : '—'}</td>
            </tr>
          })}</tbody>
        </HTMLTable>
      </div>
      <h2>Transactions</h2>
      {transactions.length ? <div className="portfolio-table-scroll">
        <HTMLTable compact striped className="portfolio-table" aria-label="Transactions">
          <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Accounts</th><th scope="col">Security</th><th scope="col">Quantity</th><th scope="col">Cash amount</th><th scope="col">Fee or tax</th><th scope="col">Note</th><th scope="col">Actions</th></tr></thead>
          <tbody>{transactions.map((transaction) => {
            const adjustment = transaction.feeAmount ?? transaction.withholdingAmount
            return <tr key={transaction.id}>
              <td>{transaction.effectiveDate}</td><td>{transactionType(transaction.kind).label}</td><td>{accountNames(transaction)}</td>
              <td>{transaction.securityId ? securitiesById.get(transaction.securityId)?.symbol ?? transaction.securityId : '—'}</td>
              <td>{transaction.quantity ?? '—'}</td><td>{transaction.cashAmount ? `${transaction.cashCurrency} ${transaction.cashAmount}` : '—'}</td>
              <td>{adjustment ? `${transaction.cashCurrency} ${adjustment}` : '—'}</td><td>{transaction.note ?? '—'}</td>
              <td><Button icon="edit" size="small" variant="minimal" aria-label={`Edit ${transactionType(transaction.kind).label.toLowerCase()} on ${transaction.effectiveDate}`} onClick={() => setDialog(transaction)}/></td>
            </tr>
          })}</tbody>
        </HTMLTable>
      </div> : <p className="muted">No transactions through {date}.</p>}
    </div>}
    {dialog === 'account' && <AccountForm kind={kind} onClose={() => setDialog(undefined)} onSave={async (input) => {
      const account = await repository.addAccount(input)
      setData((current) => current && { ...current, accounts: [...current.accounts, account].sort((left, right) => left.name.localeCompare(right.name)) })
    }}/>}
    {dialog && dialog !== 'account' && data && <TransactionForm kind={kind} transaction={dialog === 'transaction' ? undefined : dialog}
      accounts={data.accounts} securities={app.securities} onClose={() => setDialog(undefined)} onSave={async (input, id) => {
        const transaction = await repository.saveTransaction(input, id)
        setData((current) => current && { ...current, transactions: [...current.transactions.filter((item) => item.id !== transaction.id), transaction] })
      }}/>}
  </main>
}
