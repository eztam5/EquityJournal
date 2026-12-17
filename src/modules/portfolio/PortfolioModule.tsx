import { Button, Icon } from '@blueprintjs/core'
import { useApp, WorkspaceNavigationProvider } from '../../app/AppContext'
import { PageHeader } from '../../components/PageHeader'
import { SecuritiesView } from '../../components/SecuritiesView'
import { SecurityPriceChart } from '../../components/SecurityPriceChart'
import { SidebarSectionHeader } from '../../components/Sidebar'
import { TaxonomyView } from '../../components/TaxonomyView'
import { WorkspaceLayout } from '../../components/WorkspaceLayout'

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
    <Button fill alignText="start" variant="minimal" icon="briefcase" className={`nav-item ${view.type === 'accounts' ? 'active' : ''}`} text="All Accounts" onClick={() => app.setView({ type: 'accounts' })}/>
  </div>

  return <WorkspaceLayout active={active} section={accountsSection}>
    {view.type === 'all-securities' && <SecuritiesView/>}
    {view.type === 'watchlist' && <SecuritiesView watchlistId={view.id}/>}
    {view.type === 'taxonomy' && <TaxonomyView id={view.id}/>}
    {security && <main className="content page">
      <PageHeader title={security.symbol} description={security.name}/>
      <SecurityPriceChart key={security.id} security={security}/>
    </main>}
    {view.type === 'accounts' && <AccountsView/>}
  </WorkspaceLayout>
}

function AccountsView() {
  return <main className="content page portfolio-page">
    <PageHeader title="Accounts" className="portfolio-page-header"/>
    <section className="portfolio-empty-state" aria-labelledby="portfolio-welcome-title">
      <Icon icon="briefcase" size={32} aria-hidden="true"/>
      <h2 id="portfolio-welcome-title">No accounts yet</h2>
    </section>
  </main>
}
