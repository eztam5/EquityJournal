import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { Button, Callout, HTMLTable, Icon, InputGroup, Menu, MenuDivider, MenuItem, showContextMenu, type MenuItemProps } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import { PageHeader } from '../../components/PageHeader'
import { currentLocalPriceDate } from '../../utils/priceUpdates'
import { AccountForm, TransactionForm, type TransactionPreset } from './PortfolioForms'
import { portfolioBalances, transactionKinds, transactionType, type AccountKind, type PortfolioAccount, type PortfolioTransaction, type TransactionKind } from './portfolioLedger'
import { createPortfolioRepository } from './portfolioRepository'
import './portfolio.css'

const cashAccountActions = [
  { kind: 'deposit', title: 'Deposit', icon: 'arrow-down' },
  { kind: 'withdrawal', title: 'Withdrawal', icon: 'arrow-up' },
  { kind: 'cash_transfer', title: 'Transfer', icon: 'exchange' },
  { kind: 'interest', title: 'Interest', icon: 'percentage' },
  { kind: 'fee', title: 'Fees', icon: 'dollar' },
] as const

const openingTransactionKinds: TransactionKind[] = ['opening_cash', 'opening_position']
const otherTransactionKinds = transactionKinds.filter((kind) =>
  !cashAccountActions.some((action) => action.kind === kind) && !openingTransactionKinds.includes(kind),
)

type AccountDialog = { type: 'account' } | { type: 'transaction'; transaction?: PortfolioTransaction; preset?: TransactionPreset }

export function AccountsView({ kind }: { kind: AccountKind }) {
  const app = useApp()
  const [repository] = useState(() => createPortfolioRepository(app.repository))
  const [data, setData] = useState<{ accounts: PortfolioAccount[]; transactions: PortfolioTransaction[] }>()
  const [error, setError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [asOf, setAsOf] = useState(currentLocalPriceDate)
  const [dialog, setDialog] = useState<AccountDialog>()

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

  function openCashAccountMenu(event: MouseEvent<HTMLTableRowElement>, cashAccountId: string) {
    event.preventDefault()
    const menuItem = (kind: TransactionKind, title: string, icon: MenuItemProps['icon'] = 'blank') =>
      <MenuItem key={kind} text={title} icon={icon} onClick={() => setDialog({
        type: 'transaction', preset: { kind, title, cashAccountId: transactionType(kind).cash ? cashAccountId : undefined },
      })}/>
    showContextMenu({
      targetOffset: { left: event.clientX, top: event.clientY },
      isDarkTheme: document.documentElement.classList.contains('bp6-dark'),
      content: <Menu>
        {cashAccountActions.map(({ kind, title, icon }) => menuItem(kind, title, icon))}
        <MenuDivider/>
        {otherTransactionKinds.map((kind) => menuItem(kind, transactionType(kind).label))}
        <MenuDivider/>
        {openingTransactionKinds.map((kind) => menuItem(kind, transactionType(kind).label))}
      </Menu>,
    })
  }

  return <main className="content page portfolio-page">
    <PageHeader title={title} className="portfolio-page-header" actions={<>
      <Button icon="add" text="New account" disabled={!data} onClick={() => setDialog({ type: 'account' })}/>
      <Button icon="add" text="New transaction" intent="primary" disabled={!data?.accounts.length} onClick={() => setDialog({ type: 'transaction' })}/>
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
      <div className="content-panel portfolio-table-scroll">
        <HTMLTable compact interactive striped className="portfolio-table" aria-label={title}>
          <thead><tr><th scope="col">Account</th><th scope="col">{kind === 'cash' ? 'Balance' : 'Holdings'}</th></tr></thead>
          <tbody>{accounts.map((account) => {
            const positions = [...(balances.positions.get(account.id) ?? [])].map(([id, quantity]) => ({ id, symbol: securitiesById.get(id)?.symbol ?? id, quantity }))
              .sort((left, right) => left.symbol.localeCompare(right.symbol))
            return <tr key={account.id} onContextMenu={account.kind === 'cash' ? (event) => openCashAccountMenu(event, account.id) : undefined}>
              <td role="rowheader">{account.name}</td>
              <td>{account.kind === 'cash' ? `${account.currencyCode} ${balances.cash.get(account.id) ?? '0'}` : positions.length
                ? <ul className="portfolio-holdings">{positions.map(({ id, symbol, quantity }) => <li key={id}>{symbol} <span>{quantity}</span></li>)}</ul> : '—'}</td>
            </tr>
          })}</tbody>
        </HTMLTable>
      </div>
      <h2>Transactions</h2>
      {transactions.length ? <div className="content-panel portfolio-table-scroll">
        <HTMLTable compact interactive striped className="portfolio-table" aria-label="Transactions">
          <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Accounts</th><th scope="col">Security</th><th scope="col">Quantity</th><th scope="col">Cash amount</th><th scope="col">Fee or tax</th><th scope="col">Note</th><th scope="col" className="portfolio-transaction-actions">Actions</th></tr></thead>
          <tbody>{transactions.map((transaction) => {
            const adjustment = transaction.feeAmount ?? transaction.withholdingAmount
            return <tr key={transaction.id}>
              <td>{transaction.effectiveDate}</td><td>{transactionType(transaction.kind).label}</td><td>{accountNames(transaction)}</td>
              <td>{transaction.securityId ? securitiesById.get(transaction.securityId)?.symbol ?? transaction.securityId : '—'}</td>
              <td>{transaction.quantity ?? '—'}</td><td>{transaction.cashAmount ? `${transaction.cashCurrency} ${transaction.cashAmount}` : '—'}</td>
              <td>{adjustment ? `${transaction.cashCurrency} ${adjustment}` : '—'}</td><td>{transaction.note ?? '—'}</td>
              <td className="portfolio-transaction-actions"><Button icon="edit" size="small" variant="minimal" aria-label={`Edit ${transactionType(transaction.kind).label.toLowerCase()} on ${transaction.effectiveDate}`} onClick={() => setDialog({ type: 'transaction', transaction })}/></td>
            </tr>
          })}</tbody>
        </HTMLTable>
      </div> : <p className="muted">No transactions through {date}.</p>}
    </div>}
    {dialog?.type === 'account' && <AccountForm kind={kind} onClose={() => setDialog(undefined)} onSave={async (input) => {
      const account = await repository.addAccount(input)
      setData((current) => current && { ...current, accounts: [...current.accounts, account].sort((left, right) => left.name.localeCompare(right.name)) })
    }}/>}
    {dialog?.type === 'transaction' && data && <TransactionForm
      key={dialog.transaction?.id ?? (dialog.preset ? `${dialog.preset.kind}:${dialog.preset.cashAccountId}` : 'new')}
      kind={kind} transaction={dialog.transaction} preset={dialog.preset}
      accounts={data.accounts} securities={app.securities} onClose={() => setDialog(undefined)} onSave={async (input, id) => {
        const transaction = await repository.saveTransaction(input, id)
        setData((current) => current && { ...current, transactions: [...current.transactions.filter((item) => item.id !== transaction.id), transaction] })
      }}/>}
  </main>
}
