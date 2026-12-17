import { createContext, useContext, useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Callout, Menu, MenuItem, Spinner, showContextMenu } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import { DraggableDialog } from '../../components/DraggableDialog'
import type { Security } from '../../domain/types'
import { TransactionForm } from './PortfolioForms'
import type { PortfolioAccount, PortfolioTransaction } from './portfolioLedger'
import { createPortfolioRepository, type PortfolioRepository } from './portfolioRepository'

interface PortfolioSecurityActions {
  repository: PortfolioRepository
  revision: number
  openTransaction(securityId: string, transaction?: PortfolioTransaction): void
}

const PortfolioSecurityContext = createContext<PortfolioSecurityActions | null>(null)

export function usePortfolioSecurity() {
  return useContext(PortfolioSecurityContext)
}

export function useSecurityTransactionMenu() {
  const { openSecurity } = useApp()
  const portfolio = usePortfolioSecurity()
  return (event: MouseEvent, securityId: string) => {
    if (!portfolio) return
    event.preventDefault()
    showContextMenu({
      targetOffset: { left: event.clientX, top: event.clientY },
      isDarkTheme: document.documentElement.classList.contains('bp6-dark'),
      content: <Menu>
        <MenuItem icon="chart" text="Open security" onClick={() => openSecurity(securityId)}/>
        <MenuItem icon="add" text="New transaction" onClick={() => portfolio.openTransaction(securityId)}/>
      </Menu>,
    })
  }
}

export function PortfolioSecurityProvider({ children }: { children: ReactNode }) {
  const app = useApp()
  const [repository] = useState(() => createPortfolioRepository(app.repository))
  const [revision, setRevision] = useState(0)
  const [selection, setSelection] = useState<{ securityId: string; transaction?: PortfolioTransaction }>()
  const security = app.securities.find((item) => item.id === selection?.securityId)
  return <PortfolioSecurityContext.Provider value={{ repository, revision, openTransaction: (securityId, transaction) => setSelection({ securityId, transaction }) }}>
    {children}
    {security && <SecurityTransactionDialog key={selection?.transaction?.id ?? security.id} security={security}
      transaction={selection?.transaction} repository={repository} onSaved={() => setRevision((value) => value + 1)}
      onClose={() => setSelection((current) => current === selection ? undefined : current)}/>}
  </PortfolioSecurityContext.Provider>
}

function SecurityTransactionDialog({ security, transaction, repository, onSaved, onClose }: {
  security: Security; transaction?: PortfolioTransaction; repository: PortfolioRepository; onSaved(): void; onClose(): void
}) {
  const [accounts, setAccounts] = useState<PortfolioAccount[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    repository.listAccounts().then((items) => { if (active) setAccounts(items) }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => { active = false }
  }, [repository])

  if (!accounts?.length) return <DraggableDialog title={transaction ? 'Edit transaction' : 'New transaction'} onClose={onClose}>
    {error ? <Callout intent="danger" role="alert" title="Could not load portfolio accounts">{error}</Callout>
      : accounts ? <Callout>Add an account under Cash Accounts or Securities Accounts to record a transaction.</Callout>
      : <div role="status"><Spinner size={20}/>Loading accounts…</div>}
  </DraggableDialog>

  return <TransactionForm kind="securities" securityId={security.id} accounts={accounts} securities={[security]}
    transaction={transaction} onClose={onClose} onSave={async (input, id) => {
      await repository.saveTransaction(input, id)
      onSaved()
    }}/>
}
