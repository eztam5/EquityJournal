import { useEffect, useState } from 'react'
import { useApp } from './AppContext'
import { SettingsDialog } from '../components/SettingsDialog'
import { WorkspaceLayout } from '../components/WorkspaceLayout'
import { SecuritiesView } from '../components/SecuritiesView'
import { SecurityDetailView } from '../components/SecurityDetailView'
import { TaxonomyView } from '../components/TaxonomyView'
import { ResearchModule, ResearchSidebarSection } from '../modules/research/ResearchModule'
import { PortfolioModule, PortfolioSidebarSection } from '../modules/portfolio/PortfolioModule'
import { PortfolioSecurityProvider } from '../modules/portfolio/PortfolioSecurityContext'

export function App(){
  const app=useApp();const[showSettings,setShowSettings]=useState(false)
  useEffect(()=>{
    if(!('__TAURI_INTERNALS__' in window))return
    let unlisten:(()=>void)|undefined
    import('@tauri-apps/api/event').then(({listen})=>Promise.all([listen<string>('theme-requested',(event)=>app.setTheme(event.payload as 'dark'|'light'|'system')),listen<void>('open-settings',()=>setShowSettings(true))])).then((results)=>{const [themeUnlisten,settingsUnlisten]=results;unlisten=()=>{themeUnlisten();settingsUnlisten()}})
    return()=>unlisten?.()
  },[app.setTheme])
  useEffect(()=>{if('__TAURI_INTERNALS__' in window)import('@tauri-apps/api/core').then(({invoke})=>invoke('set_theme_menu',{mode:app.theme}))},[app.theme])
  if(app.error)return <div className="fatal-error"><h1>EquityJournal could not start</h1><p>{app.error}</p></div>
  if(!app.ready)return <div className="loading-screen"><div className="spinner"/>Loading EquityJournal…</div>
  const { view } = app
  return <div className="app-shell">
    <PortfolioSecurityProvider>
      <WorkspaceLayout section={<><ResearchSidebarSection/><PortfolioSidebarSection/></>}>
        {view.type === 'all-securities' && <SecuritiesView/>}
        {view.type === 'watchlist' && <SecuritiesView watchlistId={view.id}/>}
        {view.type === 'taxonomy' && <TaxonomyView id={view.id}/>}
        {view.type === 'security' && <SecurityDetailView id={view.id}/>}
        {(view.type === 'topics' || view.type === 'topic') && <ResearchModule topicId={view.type === 'topic' ? view.id : undefined}/>}
        {view.type === 'accounts' && <PortfolioModule kind={view.kind}/>}
      </WorkspaceLayout>
    </PortfolioSecurityProvider>
    <SettingsDialog isOpen={showSettings} onClose={()=>setShowSettings(false)}/>
  </div>
}
