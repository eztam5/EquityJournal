import { Button } from '@blueprintjs/core'
import { useApp, WorkspaceNavigationProvider } from '../../app/AppContext'
import { PageHeader } from '../../components/PageHeader'
import { SecuritiesView } from '../../components/SecuritiesView'
import { SecurityPriceChart } from '../../components/SecurityPriceChart'
import { SidebarSectionHeader } from '../../components/Sidebar'
import { TaxonomyView } from '../../components/TaxonomyView'
import { WorkspaceLayout } from '../../components/WorkspaceLayout'
import { AccountsView } from './AccountsView'

export function PortfolioModule({ active }: { active: boolean }) {
  return <WorkspaceNavigationProvider workspace="portfolio">
    <PortfolioWorkspace active={active}/>
  </WorkspaceNavigationProvider>
}

function PortfolioWorkspace({ active }: { active: boolean }) {
  const app = useApp()
  const { view } = app
  const security = view.type === 'security' ? app.securities.find((item) => item.id === view.id) : undefined
  const accountsSection = <div className="sidebar-section">
    <SidebarSectionHeader title="Accounts"/>
    <Button fill alignText="start" variant="minimal" icon="chart" className={`nav-item ${view.type === 'accounts' && view.kind === 'securities' ? 'active' : ''}`} text="Securities Accounts" onClick={() => app.setView({ type: 'accounts', kind: 'securities' })}/>
    <Button fill alignText="start" variant="minimal" icon="dollar" className={`nav-item ${view.type === 'accounts' && view.kind === 'cash' ? 'active' : ''}`} text="Cash Accounts" onClick={() => app.setView({ type: 'accounts', kind: 'cash' })}/>
  </div>

  return <WorkspaceLayout active={active} section={accountsSection}>
    {view.type === 'all-securities' && <SecuritiesView/>}
    {view.type === 'watchlist' && <SecuritiesView watchlistId={view.id}/>}
    {view.type === 'taxonomy' && <TaxonomyView id={view.id}/>}
    {security && <main className="content page">
      <PageHeader title={security.symbol} description={security.name}/>
      <SecurityPriceChart key={security.id} security={security}/>
    </main>}
    {view.type === 'accounts' && <AccountsView key={view.kind} kind={view.kind}/>}
  </WorkspaceLayout>
}
