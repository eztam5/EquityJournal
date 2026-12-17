import { useEffect, useState } from 'react'
import { Tab, Tabs } from '@blueprintjs/core'
import { useApp } from './AppContext'
import { SettingsDialog } from '../components/SettingsDialog'
import { ResearchModule } from '../modules/research/ResearchModule'
import { PortfolioModule } from '../modules/portfolio/PortfolioModule'

type AppModule = 'research' | 'portfolio'
export function App(){
  const app=useApp();const[activeModule,setActiveModule]=useState<AppModule>('research');const[showSettings,setShowSettings]=useState(false)
  useEffect(()=>{
    if(!('__TAURI_INTERNALS__' in window))return
    let unlisten:(()=>void)|undefined
    import('@tauri-apps/api/event').then(({listen})=>Promise.all([listen<string>('theme-requested',(event)=>app.setTheme(event.payload as 'dark'|'light'|'system')),listen<void>('open-settings',()=>setShowSettings(true))])).then((results)=>{const [themeUnlisten,settingsUnlisten]=results;unlisten=()=>{themeUnlisten();settingsUnlisten()}})
    return()=>unlisten?.()
  },[app.setTheme])
  useEffect(()=>{if('__TAURI_INTERNALS__' in window)import('@tauri-apps/api/core').then(({invoke})=>invoke('set_theme_menu',{mode:app.theme}))},[app.theme])
  if(app.error)return <div className="fatal-error"><h1>EquityJournal could not start</h1><p>{app.error}</p></div>
  if(!app.ready)return <div className="loading-screen"><div className="spinner"/>Loading EquityJournal…</div>
  return <div className="app-shell">
    <Tabs id="application-modules" className="app-module-tabs" animate={false} selectedTabId={activeModule} renderActiveTabPanelOnly={false} onChange={(id)=>{if(id==='research'||id==='portfolio')setActiveModule(id)}}>
      <Tab id="research" title="Research" icon="series-search" disabled={false} panelClassName="app-module-panel" panel={<ResearchModule active={activeModule==='research'}/>}/>
      <Tab id="portfolio" title="Portfolio" icon="chart" disabled={false} panelClassName="app-module-panel" panel={<PortfolioModule active={activeModule==='portfolio'}/>}/>
    </Tabs>
    <SettingsDialog isOpen={showSettings} onClose={()=>setShowSettings(false)}/>
  </div>
}
