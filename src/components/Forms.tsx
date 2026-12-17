import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button, Callout, FormGroup, HTMLSelect, InputGroup, TextArea, Tooltip } from '@blueprintjs/core'
import type { ResearchTopic, Security, Tag, Taxonomy, Watchlist } from '../domain/types'
import { normalizeWorkspaceVisibility, type WorkspaceVisibility } from '../domain/workspaceVisibility'
import { useApp } from '../app/AppContext'
import { DialogActions, DraggableDialog } from './DraggableDialog'
import { notifyTaxonomyTreeChanged } from '../utils/taxonomyTreeChanges'
import { fetchYahooPriceHistory, searchYahooSecurities, type YahooPriceHistory, type YahooSecuritySearchResult } from '../utils/yahooFinance'
import { PriceSparkline } from './SecurityPriceChart'

const COLORS = ['#4F7CAC','#2E8B78','#7A5AF8','#C47F17','#C25555','#9B5C8F','#667085','#3478C9']
function ErrorText({ error }: { error: string }) { return error ? <Callout className="form-error" intent="danger" role="alert">{error}</Callout> : null }
function ColorPicker({ value, onChange }: { value: string; onChange(value: string): void }) { return <div className="color-picker">{COLORS.map((color) => <Tooltip key={color} content={color}><Button type="button" aria-label={`Select color ${color}`} className={value === color ? 'selected':''} style={{background:color}} onClick={()=>onChange(color)} icon={value===color?'tick':undefined}/></Tooltip>)}</div> }

export function SecurityForm({ security, onClose }: { security?: Security; onClose(): void }) {
  const app=useApp(),[symbol,setSymbol]=useState(security?.symbol??''),[alternativeId,setAlternativeId]=useState(security?.alternativeId??''),[currency,setCurrency]=useState(security?.currency??''),[name,setName]=useState(security?.name??''),[error,setError]=useState(''),[priceTest,setPriceTest]=useState<YahooPriceHistory>(),[priceError,setPriceError]=useState(''),[testingPrices,setTestingPrices]=useState(false),[saving,setSaving]=useState(false),[searchTerm,setSearchTerm]=useState(''),[searchSource,setSearchSource]=useState<'name'|'symbol'>('name'),[searchResults,setSearchResults]=useState<YahooSecuritySearchResult[]>([]),[searching,setSearching]=useState(false),[searchError,setSearchError]=useState('')
  useEffect(()=>{
    const query=searchTerm.trim()
    if(query.length<2){setSearchResults([]);setSearching(false);setSearchError('');return}
    let active=true
    setSearching(true);setSearchError('')
    const timer=window.setTimeout(()=>{void searchYahooSecurities(query).then((results)=>{if(active)setSearchResults(results)}).catch((reason)=>{if(active){setSearchResults([]);setSearchError(reason instanceof Error?reason.message:String(reason))}}).finally(()=>{if(active)setSearching(false)})},350)
    return()=>{active=false;window.clearTimeout(timer)}
  },[searchTerm])
  const testPrices=async(selectedSymbol=symbol,fillFields=false)=>{setTestingPrices(true);setPriceError('');setPriceTest(undefined);try{const history=await fetchYahooPriceHistory(selectedSymbol,'1mo');setPriceTest(history);if(fillFields){if(history.currency)setCurrency(history.currency);if(history.companyName)setName(history.companyName)}}catch(reason){setPriceError(reason instanceof Error?reason.message:String(reason))}finally{setTestingPrices(false)}}
  const selectSearchResult=(result:YahooSecuritySearchResult)=>{setSymbol(result.symbol);setName(result.name);setSearchTerm('');setSearchResults([]);void testPrices(result.symbol,true)}
  const submit=async(event:FormEvent)=>{event.preventDefault();setError('');setSaving(true);try{if(security)await app.updateSecurity({...security,symbol,alternativeId,currency,name});else await app.addSecurity({symbol,alternativeId,currency,name});onClose()}catch(reason){setError(reason instanceof Error?reason.message:String(reason))}finally{setSaving(false)}}
  const searchPanel=(source:'name'|'symbol')=>searchSource===source&&searchTerm.trim().length>=2?<div className="security-search-results" role="listbox" aria-label="Yahoo Finance security results">{searching?<div className="security-search-status">Searching Yahoo Finance…</div>:searchError?<div className="security-search-status error">Search unavailable. You can still enter the security manually.</div>:searchResults.length?searchResults.map((result)=><button type="button" role="option" aria-selected="false" key={result.symbol} onClick={()=>selectSearchResult(result)}><span><strong>{result.symbol}</strong><span>{result.name}</span></span><small>{result.exchangeName||result.exchange}{result.quoteType?` · ${result.quoteType}`:''}</small></button>):<div className="security-search-status">No matching securities.</div>}</div>:null
  return <DraggableDialog title={security?'Edit security':'New security'} onClose={onClose}><form onSubmit={submit} className="form-grid">
    <FormGroup label="Company name" helperText="Type a company name or enter it manually." labelFor="security-name"><InputGroup id="security-name" autoCorrect="off" autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus maxLength={160} value={name} onChange={(event)=>{setName(event.target.value);setSearchSource('name');setSearchTerm(event.target.value)}} placeholder="For example, Apple Inc."/></FormGroup>{searchPanel('name')}
    <FormGroup label="Symbol" labelFor="security-symbol" helperText="Search by ticker or use Test prices to validate an exact Yahoo symbol."><InputGroup id="security-symbol" autoCorrect="off" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} value={symbol} onChange={(event)=>{setSymbol(event.target.value);setSearchSource('symbol');setSearchTerm(event.target.value);setPriceTest(undefined);setPriceError('')}} placeholder="For example, AAPL" rightElement={<Button type="button" variant="minimal" text="Test prices" loading={testingPrices} disabled={!symbol.trim()} onClick={()=>void testPrices()}/>} /></FormGroup>{searchPanel('symbol')}
    {priceTest&&<div className="security-price-preview" aria-label="Yahoo Finance price preview"><div><strong>{priceTest.companyName||priceTest.symbol}</strong><span>{priceTest.symbol}{priceTest.exchangeName?` · ${priceTest.exchangeName}`:''}{priceTest.currency?` · ${priceTest.currency}`:''}</span></div><PriceSparkline prices={priceTest.prices}/><small>{priceTest.prices.length} recent daily prices loaded successfully</small></div>}
    {priceError&&<Callout className="form-error" intent="warning" role="alert">{priceError}</Callout>}
    <FormGroup label="Alternative ID" labelInfo="(optional)" labelFor="security-alternative-id"><InputGroup id="security-alternative-id" autoCorrect="off" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={80} value={alternativeId} onChange={(event)=>setAlternativeId(event.target.value)} placeholder="For example, US0378331005"/></FormGroup>
    <FormGroup label="Currency" labelFor="security-currency"><InputGroup id="security-currency" autoCorrect="off" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={8} value={currency} onChange={(event)=>setCurrency(event.target.value)} placeholder="For example, USD"/></FormGroup>
    <ErrorText error={error}/><DialogActions><Button text="Cancel" onClick={onClose} disabled={saving}/><Button type="submit" intent="primary" text="Save" loading={saving} disabled={!symbol.trim()||!currency.trim()||!name.trim()}/></DialogActions>
  </form></DraggableDialog>
}

function WorkspaceVisibilityField({ value, onChange }: { value: WorkspaceVisibility; onChange(value: WorkspaceVisibility): void }) {
  const id = useId()
  return <FormGroup label="Show in" labelFor={id}>
    <HTMLSelect id={id} fill value={value} onChange={(event) => onChange(normalizeWorkspaceVisibility(event.target.value))}
      options={[
        { value: 'both', label: 'Research and Portfolio' },
        { value: 'research', label: 'Research only' },
        { value: 'portfolio', label: 'Portfolio only' },
      ]}
    />
  </FormGroup>
}

export function WatchlistForm({ watchlist, onClose }: { watchlist?: Watchlist; onClose(): void }) {
  const app = useApp()
  const id = useId()
  const [name, setName] = useState(watchlist?.name ?? '')
  const [visibility, setVisibility] = useState<WorkspaceVisibility>(watchlist?.visibility ?? 'both')
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    try {
      if (watchlist) await app.updateWatchlist({ ...watchlist, name, visibility })
      else await app.addWatchlist(name, visibility)
      onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }

  return <DraggableDialog title={watchlist ? 'Edit watchlist' : 'New watchlist'} onClose={onClose} width={420}>
    <form onSubmit={submit} className="form-grid">
      <FormGroup label="List name" labelFor={id}>
        <InputGroup id={id} autoCorrect="off" autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="For example, Watchlist"/>
      </FormGroup>
      <WorkspaceVisibilityField value={visibility} onChange={setVisibility}/>
      <ErrorText error={error}/>
      <DialogActions><Button text="Cancel" onClick={onClose}/><Button type="submit" intent="primary" text="Save" disabled={!name.trim()}/></DialogActions>
    </form>
  </DraggableDialog>
}

export function TaxonomyForm({ taxonomy, onClose }: { taxonomy?: Taxonomy; onClose(): void }) {
  const app = useApp()
  const id = useId()
  const [name, setName] = useState(taxonomy?.name ?? '')
  const [description, setDescription] = useState(taxonomy?.description ?? '')
  const [color, setColor] = useState(taxonomy?.color ?? COLORS[0])
  const [visibility, setVisibility] = useState<WorkspaceVisibility>(taxonomy?.visibility ?? 'both')
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const input = { name, description, color, visibility }
    try {
      if (taxonomy) await app.updateTaxonomy({ ...input, id: taxonomy.id })
      else await app.addTaxonomy(input)
      onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }

  return <DraggableDialog title={taxonomy ? 'Edit taxonomy' : 'New taxonomy'} onClose={onClose}>
    <form onSubmit={submit} className="form-grid">
      <FormGroup label="Name" labelFor={`${id}-name`}>
        <InputGroup id={`${id}-name`} autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="For example, Investment Thesis"/>
      </FormGroup>
      <FormGroup label="Description" labelInfo="(optional)" labelFor={`${id}-description`}>
        <TextArea id={`${id}-description`} fill value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the purpose of this taxonomy"/>
      </FormGroup>
      <FormGroup label="Color"><ColorPicker value={color} onChange={setColor}/></FormGroup>
      <WorkspaceVisibilityField value={visibility} onChange={setVisibility}/>
      <ErrorText error={error}/>
      <DialogActions><Button text="Cancel" onClick={onClose}/><Button type="submit" intent="primary" text="Save" disabled={!name.trim()}/></DialogActions>
    </form>
  </DraggableDialog>
}

export function ResearchTopicForm({topic,onClose}:{topic?:ResearchTopic;onClose():void}) {
  const app=useApp();const[title,setTitle]=useState(topic?.title??'');const[error,setError]=useState('')
  const submit=async(event:FormEvent)=>{event.preventDefault();setError('');try{if(topic)await app.updateResearchTopic({id:topic.id,title});else await app.addResearchTopic(title);onClose()}catch(reason){setError(reason instanceof Error?reason.message:String(reason))}}
  return <DraggableDialog title={topic?'Edit research topic':'New research topic'} onClose={onClose} width={520}><form onSubmit={submit} className="form-grid"><FormGroup label="Topic title" labelFor="research-topic-title"><InputGroup id="research-topic-title" autoFocus maxLength={180} value={title} onChange={(event)=>setTitle(event.target.value)} placeholder="For example, Serial acquirers in vertical-market software"/></FormGroup><ErrorText error={error}/><DialogActions><Button text="Cancel" onClick={onClose}/><Button type="submit" intent="primary" text="Save" disabled={!title.trim()}/></DialogActions></form></DraggableDialog>
}

export function TagForm({ taxonomy, parent, tag, onSaved, onClose }: { taxonomy: Taxonomy; parent?: Tag; tag?: Tag; onSaved(): void; onClose(): void }) {
  const app=useApp();const[name,setName]=useState(tag?.name??'');const[description,setDescription]=useState(tag?.description??'');const[color,setColor]=useState(tag?.color||parent?.color||taxonomy.color);const[error,setError]=useState('');
  const submit=async(e:FormEvent)=>{e.preventDefault();try{if(tag)await app.repository.updateTag({id:tag.id,taxonomyId:taxonomy.id,name,description,color});else await app.repository.addTag({taxonomyId:taxonomy.id,parentId:parent?.id??null,name,description,color});await onSaved();notifyTaxonomyTreeChanged(taxonomy.id);onClose()}catch(r){setError(r instanceof Error?r.message:String(r))}}
  return <DraggableDialog title={tag?'Edit tag':'New tag'} onClose={onClose}><form onSubmit={submit} className="form-grid">{!tag&&<Callout className="form-context" icon="diagram-tree">Parent: {parent?.name??taxonomy.name}</Callout>}<FormGroup label="Name" labelFor="tag-name"><InputGroup id="tag-name" autoFocus maxLength={80} value={name} onChange={(e)=>setName(e.target.value)} placeholder="For example, Strong pricing power"/></FormGroup><FormGroup label="Description" labelInfo="(optional)" labelFor="tag-description"><TextArea id="tag-description" fill value={description} onChange={(e)=>setDescription(e.target.value)} placeholder="Describe how this tag should be used"/></FormGroup><FormGroup label="Color"><ColorPicker value={color} onChange={setColor}/></FormGroup><ErrorText error={error}/><DialogActions><Button text="Cancel" onClick={onClose}/><Button type="submit" intent="primary" text="Save" disabled={!name.trim()}/></DialogActions></form></DraggableDialog>
}

export function ConfirmDialog({ title, message, confirmLabel='Yes', onConfirm, onClose }: { title:string;message:string;confirmLabel?:string;onConfirm():Promise<void>;onClose():void }) {
  const[error,setError]=useState('');const confirm=async()=>{try{await onConfirm();onClose()}catch(r){setError(r instanceof Error?r.message:String(r))}}
  return <DraggableDialog title={title} onClose={onClose} width={460}><Callout intent="danger" icon="warning-sign">{message}</Callout><ErrorText error={error}/><DialogActions><Button text="No" onClick={onClose}/><Button intent="danger" text={confirmLabel} onClick={confirm}/></DialogActions></DraggableDialog>
}
