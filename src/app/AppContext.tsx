import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { createRepository, type EquityRepository } from '../data'
import type { SecurityInput } from '../data/repository'
import type { ResearchTopic, Security, SecurityLinkTemplate, Tag, Taxonomy, ThemeMode, View, Watchlist } from '../domain/types'
import { isVisibleInWorkspace, type Workspace, type WorkspaceVisibility } from '../domain/workspaceVisibility'
import { loadSecurityDisplayMode, SECURITY_DISPLAY_MODE_KEY, type SecurityDisplayMode } from '../utils/securityLabels'
import { removeSecurityDocumentDirectory } from '../utils/securityDocumentStorage'
import { cleanupOrphanedEditorImages, removeTopicAttachmentDirectory } from '../utils/editorImageStorage'
import { notifyTaxonomyTreeChanged } from '../utils/taxonomyTreeChanges'
import { isTauriDesktop } from '../utils/yahooFinance'
import { catchUpMissingSecurityPrices, currentLocalPriceDate, ensureSecurityPriceHistory, loadPriceUpdateIntervalMinutes, normalizePriceUpdateIntervalMinutes, notifyPriceHistoryChanged, PRICE_UPDATE_INTERVAL_KEY, updateLatestSecurityPrices } from '../utils/priceUpdates'

interface AppData {
  repository: EquityRepository
  ready: boolean
  error: string
  securities: Security[]
  watchlists: Watchlist[]
  taxonomies: Taxonomy[]
  securityLinkTemplates: SecurityLinkTemplate[]
  researchTopics: ResearchTopic[]
  recent: Security[]
  theme: ThemeMode
  securityDisplayMode: SecurityDisplayMode
  priceUpdateIntervalMinutes: number
  setTheme(theme: ThemeMode): void
  setSecurityDisplayMode(mode: SecurityDisplayMode): void
  setPriceUpdateIntervalMinutes(minutes: number): void
  updateQuotes(watchlistId?: string): Promise<void>
  rememberSecurity(id: string): void
  refresh(): Promise<void>
  addSecurity(input: SecurityInput, watchlistId?: string): Promise<Security>
  updateSecurity(input: Security): Promise<void>
  deleteSecurity(id: string): Promise<void>
  addWatchlist(name: string, visibility?: WorkspaceVisibility): Promise<void>
  updateWatchlist(watchlist: Watchlist): Promise<void>
  moveWatchlist(id: string, offset: -1 | 1, workspace?: Workspace): Promise<void>
  deleteWatchlist(id: string): Promise<void>
  addTaxonomy(input: Pick<Taxonomy, 'name' | 'description' | 'color' | 'visibility'>): Promise<void>
  updateTaxonomy(taxonomy: Pick<Taxonomy, 'id' | 'name' | 'description' | 'color' | 'visibility'>): Promise<void>
  deleteTaxonomy(id: string): Promise<void>
  addResearchTopic(title: string): Promise<ResearchTopic>
  updateResearchTopic(topic: Pick<ResearchTopic, 'id' | 'title'>): Promise<void>
  deleteResearchTopic(id: string): Promise<void>
  listTags(taxonomyId: string): Promise<Tag[]>
}

interface WorkspaceNavigation {
  workspace: Workspace
  view: View
  canGoBack: boolean
  setView(view: View): void
  goBack(): void
  openSecurity(id: string, journalEntryId?: string): void
  openResearchTopic(id: string): void
  addSecurity(input: SecurityInput): Promise<Security>
  addResearchTopic(title: string): Promise<ResearchTopic>
}

const Context = createContext<AppData | null>(null)
const NavigationContext = createContext<WorkspaceNavigation | null>(null)
const THEME_KEY = 'equity-journal.theme'
const RECENT_KEY = 'equity-journal.recent-securities'
type NavigationState={view:View;history:View[]}
type NavigationAction={type:'navigate';view:View}|{type:'back'}|{type:'restore';state:NavigationState}
function sameView(left: View, right: View) {
  if (left.type !== right.type) return false
  if (left.type === 'accounts' && right.type === 'accounts') return left.kind === right.kind
  if (left.type === 'security' && right.type === 'security') return left.id === right.id && left.journalEntryId === right.journalEntryId
  return !('id' in left) || !('id' in right) || left.id === right.id
}
function navigationReducer(state:NavigationState,action:NavigationAction):NavigationState {
  if(action.type==='restore')return action.state
  if(action.type==='back'){const previous=state.history.at(-1);return previous?{view:previous,history:state.history.slice(0,-1)}:state}
  if(sameView(state.view,action.view))return state
  return {view:action.view,history:[...state.history,state.view].slice(-50)}
}

export function AppProvider({ children, repository: suppliedRepository }: { children: ReactNode; repository?: EquityRepository }) {
  const [repository] = useState(() => suppliedRepository ?? createRepository())
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [securities, setSecurities] = useState<Security[]>([])
  const [watchlists, setWatchlists] = useState<Watchlist[]>([])
  const [taxonomies, setTaxonomies] = useState<Taxonomy[]>([])
  const [securityLinkTemplates, setSecurityLinkTemplates] = useState<SecurityLinkTemplate[]>([])
  const [researchTopics, setResearchTopics] = useState<ResearchTopic[]>([])
  const [theme, setThemeState] = useState<ThemeMode>(() => (localStorage.getItem(THEME_KEY) as ThemeMode | null) ?? 'dark')
  const [securityDisplayMode, setSecurityDisplayModeState] = useState<SecurityDisplayMode>(loadSecurityDisplayMode)
  const [priceUpdateIntervalMinutes, setPriceUpdateIntervalMinutesState] = useState(loadPriceUpdateIntervalMinutes)
  const priceUpdateRunning=useRef(false)
  const startupPriceCatchUp=useRef<Promise<void>|null>(null)
  const securitiesRef=useRef(securities)
  securitiesRef.current=securities
  const priceUpdateKey=useMemo(()=>securities.map((security)=>`${security.id}:${security.symbol}:${security.currency}`).sort().join('|'),[securities])
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') }
    catch { return [] }
  })

  const refresh = useCallback(async () => {
    const [nextSecurities, nextWatchlists, nextTaxonomies, nextSecurityLinkTemplates, nextResearchTopics] = await Promise.all([
      repository.listSecurities(), repository.listWatchlists(), repository.listTaxonomies(), repository.listSecurityLinkTemplates(), repository.listResearchTopics(),
    ])
    setSecurities(nextSecurities); setWatchlists(nextWatchlists); setTaxonomies(nextTaxonomies); setSecurityLinkTemplates(nextSecurityLinkTemplates);setResearchTopics(nextResearchTopics)
    setRecentIds((ids) => ids.filter((id) => nextSecurities.some((security) => security.id === id)).slice(0, 5))
  }, [repository])

  useEffect(() => {
    repository.initialize().then(()=>cleanupOrphanedEditorImages(repository)).then(refresh).then(() => setReady(true)).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
  }, [refresh, repository])

  const updateQuotes=useCallback(async(watchlistId?:string)=>{
    if(priceUpdateRunning.current)return
    priceUpdateRunning.current=true
    try{
      const targets=watchlistId?await repository.listSecurities(watchlistId):securitiesRef.current
      const result=await updateLatestSecurityPrices(repository,targets)
      notifyPriceHistoryChanged(result.updatedSecurityIds)
    }finally{priceUpdateRunning.current=false}
  },[repository])

  useEffect(()=>{
    if(!ready||!isTauriDesktop()||securities.length===0)return
    let active=true
    if(!startupPriceCatchUp.current){
      startupPriceCatchUp.current=(async()=>{
        priceUpdateRunning.current=true
        try{
          const result=await catchUpMissingSecurityPrices(repository,securitiesRef.current,currentLocalPriceDate())
          notifyPriceHistoryChanged(result.updatedSecurityIds)
        }finally{priceUpdateRunning.current=false}
      })()
    }
    void startupPriceCatchUp.current.then(()=>{if(active)return updateQuotes()})
    const timer=window.setInterval(()=>void updateQuotes(),priceUpdateIntervalMinutes*60*1000)
    return()=>{active=false;window.clearInterval(timer)}
  },[ready,repository,priceUpdateKey,priceUpdateIntervalMinutes,updateQuotes])

  useEffect(() => {
    const systemTheme = theme === 'system' ? matchMedia('(prefers-color-scheme: dark)') : null
    const applyTheme = () => {
      const actual = theme === 'system' ? (systemTheme?.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = actual
      document.documentElement.style.colorScheme = actual
      document.documentElement.classList.toggle('bp6-dark', actual === 'dark')
    }
    applyTheme()
    systemTheme?.addEventListener('change', applyTheme)
    localStorage.setItem(THEME_KEY, theme)
    return () => systemTheme?.removeEventListener('change', applyTheme)
  }, [theme])

  useEffect(() => { localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds)) }, [recentIds])
  useEffect(() => { localStorage.setItem(SECURITY_DISPLAY_MODE_KEY, securityDisplayMode) }, [securityDisplayMode])
  useEffect(() => { localStorage.setItem(PRICE_UPDATE_INTERVAL_KEY, String(priceUpdateIntervalMinutes)) }, [priceUpdateIntervalMinutes])

  const setTheme = (next: ThemeMode) => setThemeState(next)
  const setSecurityDisplayMode = (next: SecurityDisplayMode) => setSecurityDisplayModeState(next)
  const setPriceUpdateIntervalMinutes = (minutes: number) => setPriceUpdateIntervalMinutesState(normalizePriceUpdateIntervalMinutes(minutes))
  const rememberSecurity = (id: string) => {
    setRecentIds((ids) => [id, ...ids.filter((value) => value !== id)].slice(0, 5))
  }
  const ensurePriceHistory=async(security:Security)=>{
    if(!isTauriDesktop())return
    try{if(await ensureSecurityPriceHistory(repository,security))notifyPriceHistoryChanged([security.id])}catch{/* A quote failure must not prevent saving the security itself. */}
  }
  const addSecurity = async (input: SecurityInput, watchlistId?: string) => {
    const result = await repository.addSecurity(input)
    if (watchlistId) await repository.setWatchlistSecurity(watchlistId, result.id, true)
    await ensurePriceHistory(result)
    await refresh()
    return result
  }
  const updateSecurity = async (input: Security) => { await repository.updateSecurity(input);await ensurePriceHistory({...input,symbol:input.symbol.trim().toUpperCase(),currency:input.currency.trim().toUpperCase()});await refresh() }
  const deleteSecurity = async (id: string) => {
    await repository.deleteSecurity(id); await removeSecurityDocumentDirectory(id).catch(()=>{}); setRecentIds((ids) => ids.filter((value) => value !== id))
    await refresh()
  }
  const addWatchlist = async (name: string, visibility?: WorkspaceVisibility) => { await repository.addWatchlist(name, visibility); await refresh() }
  const updateWatchlist = async (watchlist: Watchlist) => { await repository.updateWatchlist(watchlist); await refresh() }
  const moveWatchlist = async (id: string, offset: -1 | 1, workspace?: Workspace) => {
    await repository.moveWatchlist(id, offset, workspace)
    await refresh()
  }
  const deleteWatchlist = async (id: string) => {
    await repository.deleteWatchlist(id)
    await refresh()
  }
  const addTaxonomy: AppData['addTaxonomy'] = async (input) => { await repository.addTaxonomy(input); await refresh() }
  const updateTaxonomy: AppData['updateTaxonomy'] = async (taxonomy) => { await repository.updateTaxonomy(taxonomy); await refresh(); notifyTaxonomyTreeChanged(taxonomy.id) }
  const deleteTaxonomy = async (id: string) => {
    await repository.deleteTaxonomy(id)
    await refresh()
  }
  const addResearchTopic=async(title:string)=>{const result=await repository.addResearchTopic(title);await refresh();return result}
  const updateResearchTopic=async(topic:Pick<ResearchTopic,'id'|'title'>)=>{await repository.updateResearchTopic(topic);await refresh()}
  const deleteResearchTopic=async(id:string)=>{await repository.deleteResearchTopic(id);await removeTopicAttachmentDirectory(id).catch(()=>{});await refresh()}

  const recent = recentIds.map((id) => securities.find((security) => security.id === id)).filter((value): value is Security => Boolean(value))
  const value: AppData = { repository, ready, error, securities, watchlists, taxonomies, securityLinkTemplates, researchTopics, recent, theme, securityDisplayMode, priceUpdateIntervalMinutes, setTheme, setSecurityDisplayMode, setPriceUpdateIntervalMinutes, updateQuotes, rememberSecurity, refresh, addSecurity, updateSecurity, deleteSecurity, addWatchlist, updateWatchlist, moveWatchlist, deleteWatchlist, addTaxonomy, updateTaxonomy, deleteTaxonomy, addResearchTopic, updateResearchTopic, deleteResearchTopic, listTags: (id) => repository.listTags(id) }
  return <Context.Provider value={value}><WorkspaceNavigationProvider workspace="research">{children}</WorkspaceNavigationProvider></Context.Provider>
}

function useAppData() {
  const context = useContext(Context)
  if (!context) throw new Error('useApp must be used inside AppProvider')
  return context
}

export function WorkspaceNavigationProvider({ workspace, children }: { workspace: Workspace; children: ReactNode }) {
  const app = useAppData()
  const home: View = workspace === 'portfolio' ? { type: 'accounts', kind: 'securities' } : { type: 'all-securities' }
  const [navigation, dispatch] = useReducer(navigationReducer, { view: home, history: [] })
  const setView = useCallback((view: View) => dispatch({ type: 'navigate', view }), [])
  const goBack = useCallback(() => dispatch({ type: 'back' }), [])

  const isAvailable = (view: View) => {
    if (view.type === 'accounts') return workspace === 'portfolio'
    if (view.type === 'topics' || view.type === 'topic') {
      return workspace === 'research' && (view.type === 'topics' || app.researchTopics.some((topic) => topic.id === view.id))
    }
    if (view.type === 'watchlist') return app.watchlists.some((item) => item.id === view.id && isVisibleInWorkspace(item.visibility, workspace))
    if (view.type === 'taxonomy') return app.taxonomies.some((item) => item.id === view.id && isVisibleInWorkspace(item.visibility, workspace))
    if (view.type === 'security') return app.securities.some((item) => item.id === view.id)
    return true
  }

  let { view, history } = navigation
  if (app.ready) {
    if (!isAvailable(view)) view = view.type === 'topic' ? { type: 'topics' } : home
    history = history.filter(isAvailable)
    if (view !== navigation.view || history.length !== navigation.history.length) {
      dispatch({ type: 'restore', state: { view, history } })
    }
  }

  const value: WorkspaceNavigation = {
    workspace, view, canGoBack: history.length > 0, setView, goBack,
    openSecurity(id, journalEntryId) {
      if (!app.securities.some((item) => item.id === id)) return
      app.rememberSecurity(id)
      setView({ type: 'security', id, ...(workspace === 'research' && journalEntryId ? { journalEntryId } : {}) })
    },
    openResearchTopic(id) {
      if (workspace === 'research' && app.researchTopics.some((item) => item.id === id)) setView({ type: 'topic', id })
    },
    addSecurity: (input) => app.addSecurity(input, view.type === 'watchlist' ? view.id : undefined),
    async addResearchTopic(title) {
      const topic = await app.addResearchTopic(title)
      setView({ type: 'topic', id: topic.id })
      return topic
    },
  }
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>
}

export function useApp() {
  const app = useAppData()
  const navigation = useContext(NavigationContext)
  if (!navigation) throw new Error('useApp must be used inside a workspace')
  return useMemo(() => ({ ...app, ...navigation }), [app, navigation])
}
