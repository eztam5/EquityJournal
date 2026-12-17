import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { Button, HTMLTable, Icon, InputGroup, Menu, MenuItem, PopoverNext, showContextMenu } from '@blueprintjs/core'
import { useApp } from '../app/AppContext'
import { resolveSecurityLink } from '../data/repository'
import type { Security, SecurityPrice } from '../domain/types'
import { usePortfolioSecurity } from '../modules/portfolio/PortfolioSecurityContext'
import { openExternalUrl } from '../utils/externalLinks'
import { copyHtmlTableToClipboard, copyTextToClipboard, csvFileName, exportTableAsCsv, exportTableAsHtml, saveCsvExport, type ExportTable } from '../utils/tableExport'
import { announceClassificationDragHover, classificationDropTargetAt, announceWatchlistDragHover, isAdditiveSelectionModifier, watchlistDropTargetAt } from '../utils/watchlistSecurityDrag'
import { notifyTaxonomyTreeChanged } from '../utils/taxonomyTreeChanges'
import { PRICE_HISTORY_CHANGED_EVENT } from '../utils/priceUpdates'
import { WatchlistPriceSparkline } from './WatchlistPriceSparkline'
import { WatchlistChartWorkspace } from './WatchlistChartWorkspace'
import { PRICE_RANGES, priceRangeStart, pricesInRange, type PriceRange } from './SecurityPriceChart'
import { SecurityLinkIcon } from './SecurityLinkIcon'
import { ConfirmDialog, SecurityForm } from './Forms'
import { PageHeader, PageToolbarIconBar, PageToolbarIconButton } from './PageHeader'

export type SecuritySortKey = 'symbol'|'alternativeId'|'name'|'currency'|'todayChange'|'periodChange'
export type SecurityColumnKey = SecuritySortKey|'links'|'priceChart'
export type SortDirection = 'asc'|'desc'

export interface SecurityColumnPreferences {
  order: SecurityColumnKey[]
  visible: SecurityColumnKey[]
  version: number
  changeRange?: ChangeRange
  chartRange?: PriceRange
  widths?: Partial<Record<SecurityColumnKey|'actions',number>>
}

interface SecurityColumnDefinition {
  key: SecurityColumnKey
  label: string
  sortKey?: SecuritySortKey
}

const COLUMN_PREFERENCES_KEY = 'equity-journal.visible-security-columns'
const COLUMN_PREFERENCES_VERSION = 5
const DEFAULT_COLUMN_WIDTHS={symbol:140,alternativeId:180,name:280,currency:110,todayChange:110,periodChange:155,links:140,priceChart:130,actions:68}
const MIN_COLUMN_WIDTH=60
const BUILTIN_COLUMNS: SecurityColumnDefinition[] = [
  {key:'symbol',label:'Symbol',sortKey:'symbol'},
  {key:'alternativeId',label:'Alternative ID',sortKey:'alternativeId'},
  {key:'name',label:'Company',sortKey:'name'},
  {key:'priceChart',label:'Price chart (6M)'},
  {key:'currency',label:'Currency',sortKey:'currency'},
  {key:'todayChange',label:'Today %',sortKey:'todayChange'},
  {key:'periodChange',label:'Price change (52W)',sortKey:'periodChange'},
  {key:'links',label:'Links'},
]

const isColumnKey = (value: unknown): value is SecurityColumnKey => typeof value==='string'&&BUILTIN_COLUMNS.some((column)=>column.key===value)
const isSecuritySortKey = (value: SecurityColumnKey): value is SecuritySortKey => value==='symbol'||value==='alternativeId'||value==='name'||value==='currency'||value==='todayChange'||value==='periodChange'
const uniqueColumnKeys = (values: unknown[]): SecurityColumnKey[] => [...new Set(values.map((value)=>typeof value==='string'&&value.startsWith('link:')?'links':value).filter(isColumnKey))]

export function loadSecurityColumnPreferences(): SecurityColumnPreferences {
  const defaults=BUILTIN_COLUMNS.map((column)=>column.key)
  try {
    const stored:unknown=JSON.parse(localStorage.getItem(COLUMN_PREFERENCES_KEY)??'null')
    if(stored&&typeof stored==='object'){
      const value=stored as {order?:unknown;visible?:unknown;version?:unknown;widths?:unknown;chartRange?:unknown;changeRange?:unknown}
      if(Array.isArray(value.order)&&Array.isArray(value.visible)){
        const visible=uniqueColumnKeys(value.visible)
        const order=uniqueColumnKeys([...value.order,...visible,...defaults])
        if(visible.length){
          const migratedVisible:SecurityColumnKey[]=(typeof value.version==='number'&&value.version>=2)||visible.includes('todayChange')?visible:[...visible,'todayChange']
          if(!(typeof value.version==='number'&&value.version>=4)&&!migratedVisible.includes('priceChart'))migratedVisible.push('priceChart')
          if(!(typeof value.version==='number'&&value.version>=5)&&!migratedVisible.includes('periodChange'))migratedVisible.push('periodChange')
          const widths:NonNullable<SecurityColumnPreferences['widths']>={}
          if(value.widths&&typeof value.widths==='object')for(const [key,width] of Object.entries(value.widths)){
            if((isColumnKey(key)||key==='actions')&&typeof width==='number'&&Number.isFinite(width)&&width>=MIN_COLUMN_WIDTH)widths[key]=width
          }
          return{order,visible:migratedVisible,version:COLUMN_PREFERENCES_VERSION,...(CHANGE_RANGES.includes(value.changeRange as ChangeRange)?{changeRange:value.changeRange as ChangeRange}:{}),...(PRICE_RANGES.includes(value.chartRange as PriceRange)?{chartRange:value.chartRange as PriceRange}:{}),...(Object.keys(widths).length?{widths}:{})}
        }
      }
    }
  }catch{/* Use the default layout when a stored preference is malformed. */}
  return{order:defaults,visible:defaults,version:COLUMN_PREFERENCES_VERSION}
}

export function loadVisibleSecurityColumns(): SecurityColumnKey[] {
  return loadSecurityColumnPreferences().visible
}

export const CHANGE_RANGES=[...PRICE_RANGES,'52W'] as const
export type ChangeRange=typeof CHANGE_RANGES[number]

export function periodPriceChange(prices:SecurityPrice[],range:ChangeRange):number|null {
  const ordered=prices.filter((price)=>Number.isFinite(price.adjustedClose)&&price.adjustedClose>0).toSorted((a,b)=>a.priceDate.localeCompare(b.priceDate))
  const latest=ordered.at(-1)
  if(!latest)return null
  let start:string
  if(range==='52W'){
    const date=new Date(`${latest.priceDate}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate()-364)
    start=date.toISOString().slice(0,10)
  }else start=priceRangeStart(latest.priceDate,range)
  const baseline=ordered.findLast((price)=>price.priceDate<=start)
  if(!baseline||baseline===latest)return null
  return (latest.adjustedClose/baseline.adjustedClose-1)*100
}

export function sortSecurities(rows:Security[],key:SecuritySortKey,direction:SortDirection,todayChanges:Record<string,number>={},periodChanges:Record<string,number|null>={}) {
  return rows.toSorted((left,right)=>{
    if(key==='periodChange'){const a=periodChanges[left.id],b=periodChanges[right.id];if(a==null||b==null)return a==null&&b==null?left.id.localeCompare(right.id):a==null?1:-1;return (direction==='asc'?a-b:b-a)||left.id.localeCompare(right.id)}
    const comparison=key==='todayChange'?(todayChanges[left.id]??0)-(todayChanges[right.id]??0):left[key].localeCompare(right[key],undefined,{numeric:true,sensitivity:'base'})
    return comparison===0?left.id.localeCompare(right.id):direction==='asc'?comparison:-comparison
  })
}

export function localPriceDate(now=new Date()):string {
  const pad=(value:number)=>String(value).padStart(2,'0')
  return `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`
}

export function todayPriceChange(prices:SecurityPrice[],today=localPriceDate()):number {
  const ordered=prices.toSorted((left,right)=>left.priceDate.localeCompare(right.priceDate)),latest=ordered.at(-1),previous=ordered.at(-2)
  if(!latest||!previous||latest.priceDate!==today||previous.close<=0)return 0
  return (latest.close/previous.close-1)*100
}

export function formatTodayPriceChange(change:number):string {
  return `${change>0?'+':''}${change.toFixed(2)}%`
}

function ColumnChooserRow({column,index,count,visible,lastVisible,onToggle,onMove,rangeControl}:{column:SecurityColumnDefinition;index:number;count:number;visible:boolean;lastVisible:boolean;onToggle():void;onMove(offset:number):void;rangeControl?:React.ReactNode}) {
  return <li role="none" className={`column-chooser-row ${rangeControl?'has-range-control':''}`}>
    <button type="button" className="column-visibility-toggle" role="menuitemcheckbox" aria-checked={visible} aria-disabled={lastVisible} onClick={onToggle}>
      <span className="column-check">{visible&&<Icon icon="tick" size={13}/>}</span><span>{column.label}</span>
    </button>
    {rangeControl}
    <Button variant="minimal" size="small" icon="arrow-up" aria-label={`Move ${column.label} up`} disabled={index===0} onClick={()=>onMove(-1)}/>
    <Button variant="minimal" size="small" icon="arrow-down" aria-label={`Move ${column.label} down`} disabled={index===count-1} onClick={()=>onMove(1)}/>
  </li>
}

export function SecuritiesView({ watchlistId }: { watchlistId?: string }) {
  const page=useRef<HTMLElement>(null)
  const app=useApp()
  const portfolio = usePortfolioSecurity()
  const[rows,setRows]=useState<Security[]>([])
  const[priceHistories,setPriceHistories]=useState<Record<string,SecurityPrice[]>>({})
  const[todayChanges,setTodayChanges]=useState<Record<string,number>>({})
  const[creating,setCreating]=useState(false)
  const[editing,setEditing]=useState<Security>()
  const[deleting,setDeleting]=useState<Security>()
  const[preferences,setPreferences]=useState<SecurityColumnPreferences>(loadSecurityColumnPreferences)
  const chartRange=preferences.chartRange??'6M'
  const changeRange=preferences.changeRange??'52W'
  const periodChanges=useMemo(()=>Object.fromEntries(Object.entries(priceHistories).map(([id,prices])=>[id,periodPriceChange(prices,changeRange)])),[priceHistories,changeRange])
  const[sortKey,setSortKey]=useState<SecuritySortKey>(()=>loadVisibleSecurityColumns().find(isSecuritySortKey)??'symbol')
  const[direction,setDirection]=useState<SortDirection>('asc')
  const[searchQuery,setSearchQuery]=useState('')
  const[exportStatus,setExportStatus]=useState('')
  const[selectedSecurityIds,setSelectedSecurityIds]=useState<Set<string>>(()=>new Set())
  const[chartSelection,setChartSelection]=useState<{watchlistId?:string}|null>(null)
  const columnResize=useRef<{key:SecurityColumnKey|'actions';x:number;width:number;pointerId:number}|null>(null)
  const pendingDrag=useRef<{securities:Security[];pointerId:number;x:number;y:number}|null>(null)
  const draggingSecurities=useRef<Security[]>([])
  const hoveredWatchlistId=useRef<string|null>(null)
  const suppressSelectionClick=useRef(false)
  const selectionAnchorId=useRef<string|null>(null)

  useEffect(()=>{let active=true;app.repository.listSecurities(watchlistId).then((next)=>{if(active)setRows(next)});return()=>{active=false}},[app.repository,app.securities,watchlistId])
  useEffect(()=>{
    let active=true,request=0
    const load=async()=>{
      const current=++request
      const values=await Promise.all(rows.map(async(security)=>[security.id,(await app.repository.listSecurityPrices(security.id)).filter((price)=>price.sourceSymbol.toUpperCase()===security.symbol.toUpperCase())] as const))
      if(active&&current===request){setTodayChanges(Object.fromEntries(values.map(([id,prices])=>[id,todayPriceChange(prices)])));setPriceHistories(Object.fromEntries(values.map(([id,prices])=>[id,prices])))}
    }
    void load()
    const refresh=()=>void load()
    window.addEventListener(PRICE_HISTORY_CHANGED_EVENT,refresh)
    return()=>{active=false;window.removeEventListener(PRICE_HISTORY_CHANGED_EVENT,refresh)}
  },[app.repository,rows])
  useEffect(()=>{selectionAnchorId.current=null;setSelectedSecurityIds(new Set());setSearchQuery('');setChartSelection(null)},[watchlistId])
  useEffect(()=>setSelectedSecurityIds((current)=>{const visibleIds=new Set(rows.map((row)=>row.id));if(selectionAnchorId.current&&!visibleIds.has(selectionAnchorId.current))selectionAnchorId.current=null;const next=new Set([...current].filter((id)=>visibleIds.has(id)));return next.size===current.size?current:next}),[rows])
  useEffect(()=>{const clear=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!page.current?.closest('[aria-hidden="true"]')){selectionAnchorId.current=null;setSelectedSecurityIds(new Set())}};document.addEventListener('keydown',clear);return()=>document.removeEventListener('keydown',clear)},[])
  useEffect(()=>{localStorage.setItem(COLUMN_PREFERENCES_KEY,JSON.stringify(preferences))},[preferences])

  const availableColumns=BUILTIN_COLUMNS.map((column)=>column.key==='priceChart'?{...column,label:`Price chart (${chartRange})`}:column.key==='periodChange'?{...column,label:`Price change (${changeRange})`}:column).filter((column)=>column.key!=='links'||app.securityLinkTemplates.length>0)
  const availableKeys=availableColumns.map((column)=>column.key)
  const orderedColumns=[...availableColumns].toSorted((left,right)=>{
    const leftIndex=preferences.order.indexOf(left.key),rightIndex=preferences.order.indexOf(right.key)
    return (leftIndex<0?Number.MAX_SAFE_INTEGER:leftIndex)-(rightIndex<0?Number.MAX_SAFE_INTEGER:rightIndex)||availableKeys.indexOf(left.key)-availableKeys.indexOf(right.key)
  })
  const visibleColumns=orderedColumns.filter((column)=>preferences.visible.includes(column.key))

  useEffect(()=>{
    setPreferences((current)=>{
      const missing=availableKeys.filter((key)=>!current.order.includes(key))
      const hasVisible=availableKeys.some((key)=>current.visible.includes(key))
      if(!missing.length&&hasVisible)return current
      return{...current,order:[...current.order,...missing],visible:hasVisible?current.visible:[...current.visible,'symbol']}
    })
  },[availableKeys.join('|')])

  useEffect(()=>{
    if(preferences.visible.includes(sortKey))return
    const next=visibleColumns.find((column)=>column.sortKey)?.sortKey
    if(next){setSortKey(next);setDirection('asc')}
  },[preferences.visible,sortKey,visibleColumns])

  const filteredRows=useMemo(()=>{const query=searchQuery.trim().toLocaleLowerCase();return query?rows.filter((security)=>security.symbol.toLocaleLowerCase().includes(query)||security.name.toLocaleLowerCase().includes(query)):rows},[rows,searchQuery])
  const sortedRows=useMemo(()=>sortSecurities(filteredRows,sortKey,direction,todayChanges,periodChanges),[filteredRows,sortKey,direction,todayChanges,periodChanges])
  const tabbableSecurityId=sortedRows.find((security)=>selectedSecurityIds.has(security.id))?.id??sortedRows[0]?.id
  const chartSecurities=useMemo(()=>chartSelection&&chartSelection.watchlistId===watchlistId?filteredRows.filter((security)=>selectedSecurityIds.has(security.id)):[],[chartSelection,filteredRows,selectedSecurityIds,watchlistId])
  useEffect(()=>{setChartSelection((current)=>current&&current.watchlistId===watchlistId&&!filteredRows.some((security)=>selectedSecurityIds.has(security.id))?null:current)},[filteredRows,selectedSecurityIds,watchlistId])
  const sort=(column:SecuritySortKey)=>{if(column===sortKey)setDirection((current)=>current==='asc'?'desc':'asc');else{setSortKey(column);setDirection('asc')}}
  const toggleColumn=(column:SecurityColumnKey)=>setPreferences((current)=>{const visible=current.visible.includes(column);if(visible&&visibleColumns.length===1)return current;return{...current,visible:visible?current.visible.filter((key)=>key!==column):[...current.visible,column]}})
  const reorderColumn=(source:SecurityColumnKey,target:SecurityColumnKey)=>setPreferences((current)=>{const order=orderedColumns.map((column)=>column.key),sourceIndex=order.indexOf(source),targetIndex=order.indexOf(target);if(sourceIndex<0||targetIndex<0||sourceIndex===targetIndex)return current;order.splice(sourceIndex,1);order.splice(targetIndex,0,source);return{...current,order:[...order,...current.order.filter((key)=>!order.includes(key))]}})
  const moveColumn=(column:SecurityColumnKey,offset:number)=>{const index=orderedColumns.findIndex((item)=>item.key===column),target=orderedColumns[index+offset];if(target)reorderColumn(column,target.key)}
  const title=watchlistId?app.watchlists.find((watchlist)=>watchlist.id===watchlistId)?.name??'Watchlist':'All Securities'
  const tableForExport:ExportTable={headers:visibleColumns.map((column)=>column.label),rows:sortedRows.map((security)=>visibleColumns.map((column)=>{
    if(column.key==='symbol')return{text:security.symbol}
    if(column.key==='alternativeId')return{text:security.alternativeId}
    if(column.key==='name')return{text:security.name}
    if(column.key==='priceChart')return{text:''}
    if(column.key==='currency')return{text:security.currency}
    if(column.key==='periodChange')return{text:periodChanges[security.id]==null?'—':formatTodayPriceChange(periodChanges[security.id]!)}
    if(column.key==='todayChange')return{text:formatTodayPriceChange(todayChanges[security.id]??0)}
    return{text:app.securityLinkTemplates.map((template)=>resolveSecurityLink(template,security)).filter(Boolean).join(' | ')}
  }))}
  const csvExport=exportTableAsCsv(tableForExport)
  const runExport=async(action:()=>Promise<void|boolean>,success:string)=>{setExportStatus('');try{if(await action()!==false)setExportStatus(success)}catch(reason){setExportStatus(`Export failed: ${reason instanceof Error?reason.message:String(reason)}`)}}
  const removeFromWatchlist = async (security: Security) => {
    if (!watchlistId) return
    await app.repository.setWatchlistSecurity(watchlistId, security.id, false)
    await app.refresh()
  }
  const securityMenu=(security:Security)=><Menu>
    <MenuItem icon="chart" text="Open security" onClick={()=>app.openSecurity(security.id)}/>
    {portfolio&&<MenuItem icon="add" text="New transaction" onClick={()=>portfolio.openTransaction(security.id)}/>}
    <MenuItem icon="edit" text={watchlistId?'Edit':'Edit security'} onClick={()=>setEditing(security)}/>
    {watchlistId&&<MenuItem icon="remove" text="Remove from watchlist" onClick={()=>void removeFromWatchlist(security)}/>}
    <MenuItem icon="trash" intent="danger" text="Delete security" onClick={()=>setDeleting(security)}/>
  </Menu>
  const openMenu=(event:MouseEvent,security:Security)=>{event.preventDefault();showContextMenu({targetOffset:{left:event.clientX,top:event.clientY},isDarkTheme:document.documentElement.classList.contains('bp6-dark'),content:securityMenu(security)})}
  const selectSecurity=(event:MouseEvent<HTMLTableRowElement>,security:Security)=>{if((event.target as Element).closest('button,a,input')||suppressSelectionClick.current){suppressSelectionClick.current=false;return}event.currentTarget.focus({preventScroll:true});const additive=isAdditiveSelectionModifier(event);setChartSelection({watchlistId});const anchorIndex=selectionAnchorId.current?sortedRows.findIndex((row)=>row.id===selectionAnchorId.current):-1;const targetIndex=sortedRows.findIndex((row)=>row.id===security.id);if(event.shiftKey&&anchorIndex>=0&&targetIndex>=0){const [start,end]=anchorIndex<targetIndex?[anchorIndex,targetIndex]:[targetIndex,anchorIndex];const rangeIds=sortedRows.slice(start,end+1).map((row)=>row.id);setSelectedSecurityIds((current)=>additive?new Set([...current,...rangeIds]):new Set(rangeIds));return}selectionAnchorId.current=security.id;setSelectedSecurityIds((current)=>{if(!additive)return new Set([security.id]);const next=new Set(current);if(next.has(security.id))next.delete(security.id);else next.add(security.id);return next})}
  const navigateSecurity=(event:ReactKeyboardEvent<HTMLTableRowElement>,security:Security)=>{
    if(event.target!==event.currentTarget||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||draggingSecurities.current.length)return
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return
    const index=sortedRows.findIndex((row)=>row.id===security.id)
    if(index<0)return
    event.preventDefault()
    const nextIndex=Math.max(0,Math.min(sortedRows.length-1,index+(event.key==='ArrowDown'?1:-1)))
    const next=sortedRows[nextIndex]
    selectionAnchorId.current=next.id
    setSelectedSecurityIds(new Set([next.id]))
    setChartSelection({watchlistId})
    const nextRow=event.currentTarget.parentElement?.children.item(nextIndex) as HTMLTableRowElement|null
    nextRow?.focus({preventScroll:true})
    nextRow?.scrollIntoView?.({block:'nearest',inline:'nearest'})
  }
  const resetSecurityDrag=()=>{pendingDrag.current=null;draggingSecurities.current=[];hoveredWatchlistId.current=null;document.documentElement.classList.remove('watchlist-security-dragging');document.documentElement.removeAttribute('data-watchlist-drag-count');announceWatchlistDragHover(null);announceClassificationDragHover(null)}
  const startSecurityDrag=(event:PointerEvent<HTMLTableRowElement>,security:Security)=>{if(event.button!==0||(event.target as Element).closest('button,a,input'))return;const securities=selectedSecurityIds.has(security.id)?sortedRows.filter((row)=>selectedSecurityIds.has(row.id)):[security];pendingDrag.current={securities,pointerId:event.pointerId,x:event.clientX,y:event.clientY};event.currentTarget.setPointerCapture?.(event.pointerId)}
  const moveSecurityDrag=(event:PointerEvent<HTMLTableRowElement>)=>{const pending=pendingDrag.current;if(!draggingSecurities.current.length&&pending&&pending.pointerId===event.pointerId){if(Math.hypot(event.clientX-pending.x,event.clientY-pending.y)<5)return;draggingSecurities.current=pending.securities;document.documentElement.classList.add('watchlist-security-dragging');document.documentElement.dataset.watchlistDragCount=String(pending.securities.length)}if(!draggingSecurities.current.length)return;event.preventDefault();announceClassificationDragHover(classificationDropTargetAt(event.clientX,event.clientY)?.tagId??null);const target=watchlistDropTargetAt(event.clientX,event.clientY);if(target!==hoveredWatchlistId.current){hoveredWatchlistId.current=target;announceWatchlistDragHover(target)}}
  const finishSecurityDrag=async(event:PointerEvent<HTMLTableRowElement>)=>{const securities=draggingSecurities.current;const classificationTarget=classificationDropTargetAt(event.clientX,event.clientY);const targetWatchlistId=watchlistDropTargetAt(event.clientX,event.clientY)??hoveredWatchlistId.current;event.currentTarget.releasePointerCapture?.(event.pointerId);if(!securities.length){pendingDrag.current=null;return}event.preventDefault();event.stopPropagation();suppressSelectionClick.current=true;window.setTimeout(()=>{suppressSelectionClick.current=false},0);resetSecurityDrag();if(classificationTarget){for(const security of securities)await app.repository.copySecurityTag(security.id,classificationTarget.tagId);notifyTaxonomyTreeChanged(classificationTarget.taxonomyId)}else if(targetWatchlistId){for(const security of securities)await app.repository.setWatchlistSecurity(targetWatchlistId,security.id,true);await app.refresh()}}
  const columnMenu=<Menu aria-label="Visible columns" className="column-chooser">{orderedColumns.map((column,index)=><ColumnChooserRow key={column.key} column={column} index={index} count={orderedColumns.length} visible={preferences.visible.includes(column.key)} lastVisible={preferences.visible.includes(column.key)&&visibleColumns.length===1} onToggle={()=>toggleColumn(column.key)} onMove={(offset)=>moveColumn(column.key,offset)} rangeControl={column.key==='priceChart'?<PopoverNext placement="right-start" animation="minimal" arrow={false} content={<Menu aria-label="Price chart time range">{PRICE_RANGES.map((range)=><MenuItem key={range} text={range} role="menuitemradio" aria-checked={chartRange===range} icon={chartRange===range?'tick':'blank'} onClick={()=>setPreferences((current)=>({...current,chartRange:range}))}/>)}</Menu>}><Button variant="minimal" size="small" icon="cog" aria-label="Price chart time range" title="Price chart time range"/></PopoverNext>:column.key==='periodChange'?<PopoverNext placement="right-start" animation="minimal" arrow={false} content={<Menu aria-label="Price change time range">{CHANGE_RANGES.map((range)=><MenuItem key={range} text={range==='52W'?'52 weeks':range} role="menuitemradio" aria-checked={changeRange===range} icon={changeRange===range?'tick':'blank'} onClick={()=>setPreferences((current)=>({...current,changeRange:range}))}/>)}</Menu>}><Button variant="minimal" size="small" icon="cog" aria-label="Price change time range" title="Price change time range"/></PopoverNext>:undefined}/>)}</Menu>
  const exportMenu=<Menu aria-label="Export table" className="table-export-menu"><MenuItem icon="clipboard" text="Export as CSV to Clipboard" onClick={()=>void runExport(()=>copyTextToClipboard(csvExport),'CSV copied to clipboard')}/><MenuItem icon="th" text="Export as HTML table to Clipboard" onClick={()=>void runExport(()=>copyHtmlTableToClipboard(exportTableAsHtml(tableForExport),csvExport),'HTML table copied to clipboard')}/><MenuItem icon="floppy-disk" text="Export as CSV to File" onClick={()=>void runExport(()=>saveCsvExport(csvExport,csvFileName(title)),'CSV file saved')}/></Menu>

  const startColumnResize=(event:PointerEvent<HTMLSpanElement>,key:SecurityColumnKey|'actions')=>{
    if(event.button!==0)return
    event.preventDefault();event.stopPropagation()
    const table=event.currentTarget.closest('table')!
    const widths={...preferences.widths}
    table.querySelectorAll<HTMLElement>('thead th[data-column-key]').forEach((header)=>{
      const column=header.dataset.columnKey as SecurityColumnKey|'actions'
      widths[column]=Math.max(MIN_COLUMN_WIDTH,header.getBoundingClientRect().width||DEFAULT_COLUMN_WIDTHS[column])
    })
    columnResize.current={key,x:event.clientX,width:widths[key]!,pointerId:event.pointerId}
    setPreferences((current)=>({...current,widths}))
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const resizeHandle=(key:SecurityColumnKey|'actions',label:string)=><span className="security-column-resizer" role="separator" aria-label={`Resize ${label} column`} aria-orientation="vertical" tabIndex={0}
    onClick={(event)=>{event.preventDefault();event.stopPropagation()}}
    onPointerDown={(event)=>startColumnResize(event,key)}
    onPointerMove={(event)=>{const resize=columnResize.current;if(!resize||resize.pointerId!==event.pointerId)return;event.preventDefault();setPreferences((current)=>({...current,widths:{...current.widths,[key]:Math.max(MIN_COLUMN_WIDTH,resize.width+event.clientX-resize.x)}}))}}
    onPointerUp={(event)=>{columnResize.current=null;event.currentTarget.releasePointerCapture?.(event.pointerId)}}
    onPointerCancel={()=>{columnResize.current=null}}
    onKeyDown={(event)=>{if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;event.preventDefault();setPreferences((current)=>({...current,widths:{...current.widths,[key]:Math.max(MIN_COLUMN_WIDTH,(current.widths?.[key]??DEFAULT_COLUMN_WIDTHS[key])+(event.key==='ArrowRight'?10:-10))}}))}}/>
  const renderHeader=(column:SecurityColumnDefinition)=>{
    const headerLabel=column.key==='priceChart'?`Chart (${chartRange})`:column.key==='periodChange'?`Change (${changeRange})`:column.label
    const active=column.sortKey===sortKey
    return <th key={column.key} data-column-key={column.key} aria-label={headerLabel} aria-sort={column.sortKey?(active?(direction==='asc'?'ascending':'descending'):'none'):undefined}>{column.sortKey?<Button className="sort-header" variant="minimal" size="small" alignText="start" text={headerLabel} rightIcon={active?(direction==='asc'?'sort-asc':'sort-desc'):undefined} onClick={()=>sort(column.sortKey!)}/>:headerLabel}{resizeHandle(column.key,column.label)}</th>
  }
  const sizedColumns=[...visibleColumns.map((column)=>column.key),'actions'] as Array<SecurityColumnKey|'actions'>
  const tableWidth=preferences.widths?sizedColumns.reduce((sum,key)=>sum+(preferences.widths?.[key]??DEFAULT_COLUMN_WIDTHS[key]),0):undefined
  const renderCell=(column:SecurityColumnDefinition,security:Security)=>{
    if(column.key==='symbol')return <td className="symbol" key={column.key}>{security.symbol}</td>
    if(column.key==='alternativeId')return <td key={column.key}>{security.alternativeId||'—'}</td>
    if(column.key==='name')return <td key={column.key}>{security.name}</td>
    if(column.key==='priceChart')return <td className="watchlist-chart-cell" key={column.key}><WatchlistPriceSparkline prices={pricesInRange(priceHistories[security.id]??[],chartRange)} name={security.name} range={chartRange}/></td>
    if(column.key==='currency')return <td key={column.key}>{security.currency}</td>
    if(column.key==='periodChange'){const change=periodChanges[security.id];return <td key={column.key} className={`security-daily-change${change!=null&&change>0?' positive':change!=null&&change<0?' negative':''}`} title={change==null?'Not enough cached price history for this range':'Adjusted closing price change'}>{change==null?'—':formatTodayPriceChange(change)}</td>}
    if(column.key==='todayChange'){
      const change=todayChanges[security.id]??0
      return <td className={`security-daily-change${change>0?' positive':change<0?' negative':''}`} key={column.key} aria-label={formatTodayPriceChange(change)}><span className="security-change-display"><span aria-hidden="true">{change>0?'▲':change<0?'▼':'—'}</span><span className="security-change-value">{Math.abs(change).toFixed(2)}%</span></span></td>
    }
    const links=app.securityLinkTemplates.flatMap((template)=>{const url=resolveSecurityLink(template,security);return url?[{...template,url}]:[]})
    return <td className="security-link-cell" key={column.key}><div className="security-table-links">{links.length?links.map((link)=><Button key={link.id} variant="minimal" size="small" icon={<SecurityLinkIcon path={link.faviconPath}/>} aria-label={`Open ${link.linkText}`} title={link.url} onDoubleClick={(event)=>event.stopPropagation()} onClick={(event)=>{event.stopPropagation();void openExternalUrl(link.url)}}/>):'—'}</div></td>
  }

  const searching=searchQuery.trim().length>0
  const description=searching?`${filteredRows.length} of ${rows.length} ${rows.length===1?'security':'securities'}`:`${rows.length} ${rows.length===1?'security':'securities'}`
  return <main ref={page} className="content page securities-page"><PageHeader className="securities-page-header" title={title} description={<>{description}{exportStatus&&<span className="export-status" role="status"> · {exportStatus}</span>}</>} actions={<PageToolbarIconBar label="Security controls"><InputGroup className="security-search" type="search" autoCorrect="off" autoComplete="off" autoCapitalize="none" spellCheck={false} leftIcon="search" placeholder="Search securities" aria-label="Search securities" value={searchQuery} onChange={(event)=>setSearchQuery(event.target.value)} rightElement={searchQuery?<Button variant="minimal" icon="cross" aria-label="Clear search" onClick={()=>setSearchQuery('')}/>:undefined}/><PageToolbarIconButton icon="add" label="New security" onClick={()=>setCreating(true)}/><PopoverNext content={exportMenu} placement="bottom-end" animation="minimal" arrow={false} shouldReturnFocusOnClose={false}><PageToolbarIconButton icon="export" label="Export"/></PopoverNext><PopoverNext content={columnMenu} placement="bottom-end" animation="minimal" arrow={false} shouldReturnFocusOnClose={false}><PageToolbarIconButton icon="properties" label="Columns"/></PopoverNext></PageToolbarIconBar>}/>
    <WatchlistChartWorkspace securities={chartSecurities} onClose={()=>setChartSelection(null)}>
    <div className="content-panel data-card"><HTMLTable className={`security-table ${preferences.widths?'security-table-resized':''}`} style={tableWidth?{width:tableWidth,tableLayout:'fixed'}:undefined} compact interactive striped><colgroup>{sizedColumns.map((key)=><col key={key} style={preferences.widths?{width:preferences.widths[key]??DEFAULT_COLUMN_WIDTHS[key]}:undefined}/>)}</colgroup><thead><tr>{visibleColumns.map(renderHeader)}<th aria-label="Actions" data-column-key="actions">{resizeHandle('actions','Actions')}</th></tr></thead><tbody>{sortedRows.map((security)=>{const selected=selectedSecurityIds.has(security.id);return <tr key={security.id} className={`security-draggable-row ${selected?'security-selected':''}`} aria-selected={selected} tabIndex={security.id===tabbableSecurityId?0:-1} onClick={(event)=>selectSecurity(event,security)} onKeyDown={(event)=>navigateSecurity(event,security)} onPointerDown={(event)=>startSecurityDrag(event,security)} onPointerMove={moveSecurityDrag} onPointerUp={(event)=>void finishSecurityDrag(event)} onPointerCancel={resetSecurityDrag} onDoubleClick={()=>app.openSecurity(security.id)} onContextMenu={(event)=>openMenu(event,security)}>{visibleColumns.map((column)=>renderCell(column,security))}<td><PopoverNext content={securityMenu(security)} placement="bottom-end" animation="minimal" arrow={false} shouldReturnFocusOnClose={false}><Button variant="minimal" size="small" icon="more" aria-label={`Actions for ${security.name}`}/></PopoverNext></td></tr>})}</tbody></HTMLTable>{rows.length===0?<div className="empty-state">No securities yet.</div>:searching&&filteredRows.length===0?<div className="empty-state">No securities match “{searchQuery.trim()}”.</div>:null}</div>
    </WatchlistChartWorkspace>
    {creating&&<SecurityForm onClose={()=>setCreating(false)}/>} {editing&&<SecurityForm security={editing} onClose={()=>setEditing(undefined)}/>} {deleting&&<ConfirmDialog title="Delete security" message={`Permanently delete ${deleting.name} from the database?`} confirmLabel="Delete" onClose={()=>setDeleting(undefined)} onConfirm={()=>app.deleteSecurity(deleting.id)}/>}
  </main>
}
