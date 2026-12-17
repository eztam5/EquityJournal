import { Button } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import { SidebarSectionHeader } from '../../components/Sidebar'
import { AccountsView } from './AccountsView'
import type { AccountKind } from './portfolioLedger'

export function PortfolioModule({ kind }: { kind: AccountKind }) {
  return <AccountsView key={kind} kind={kind}/>
}

export function PortfolioSidebarSection() {
  const app = useApp()
  const { view } = app
  return <div className="sidebar-section">
    <SidebarSectionHeader title="Accounts"/>
    <Button fill alignText="start" variant="minimal" icon="chart" className={`nav-item ${view.type === 'accounts' && view.kind === 'securities' ? 'active' : ''}`} text="Securities Accounts" onClick={() => app.setView({ type: 'accounts', kind: 'securities' })}/>
    <Button fill alignText="start" variant="minimal" icon="dollar" className={`nav-item ${view.type === 'accounts' && view.kind === 'cash' ? 'active' : ''}`} text="Cash Accounts" onClick={() => app.setView({ type: 'accounts', kind: 'cash' })}/>
  </div>

}
