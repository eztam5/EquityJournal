import type { ChecklistQuestion, ChecklistAnswer, SecurityChecklistAnswer } from '../domain/types'
import { isVisibleInWorkspace, normalizeWorkspaceVisibility, type Workspace, type WorkspaceVisibility } from '../domain/workspaceVisibility'
import { isPortfolioSecurityInUse } from '../modules/portfolio/browserPortfolioStorage'
import type { EditorImage, EditorImageContentType, ResearchTopic, ResearchTopicDocument, ResearchTopicJournalEntry, ResearchTopicNote, Security, SecurityDocument, SecurityJournalEntry, SecurityLinkTemplate, SecurityNote, SecurityPrice, SecurityResearchTopic, Tag, Taxonomy, Watchlist } from '../domain/types'
import { cleanJournalDate, cleanOptionalDate, cleanRequired, cleanSecurityLinkTemplate, extractEditorImageIds, type EditorImageInput, type EditorImageReferenceScope, type EquityRepository, type JournalEntryInput, type ResearchTopicDocumentInput, type SecurityDocumentInput, type SecurityInput, type TopicJournalEntryInput, uuid } from './repository'

interface LocalData {
  checklistQuestions: ChecklistQuestion[]
  checklistAnswers: SecurityChecklistAnswer[]
  securities: Security[]
  securityPrices: SecurityPrice[]
  watchlists: Watchlist[]
  watchlistSecurities: Array<{ watchlistId: string; securityId: string }>
  taxonomies: Taxonomy[]
  tags: Tag[]
  securityTags: Array<{ securityId: string; tagId: string }>
  notes: SecurityNote[]
  journalEntries: SecurityJournalEntry[]
  securityDocuments: SecurityDocument[]
  researchTopicDocuments: ResearchTopicDocument[]
  editorImages: EditorImage[]
  editorImageReferences: Array<{ imageId: string; contentType: EditorImageContentType; contentId: string }>
  securityLinkTemplates: SecurityLinkTemplate[]
  researchTopics: ResearchTopic[]
  researchTopicNotes: ResearchTopicNote[]
  researchTopicJournalEntries: ResearchTopicJournalEntry[]
  researchTopicSecurities: Array<{ topicId: string; securityId: string }>
  researchTopicTags: Array<{ topicId: string; tagId: string }>
}

const STORAGE_KEY = 'equity-journal.development-database.v1'
const emptyData = (): LocalData => ({
  checklistQuestions: [], checklistAnswers: [], securities: [], securityPrices: [], watchlists: [], watchlistSecurities: [], taxonomies: [], tags: [], securityTags: [], notes: [], journalEntries: [], securityDocuments: [], researchTopicDocuments: [], editorImages: [], editorImageReferences: [], securityLinkTemplates: [], researchTopics: [], researchTopicNotes: [], researchTopicJournalEntries: [], researchTopicSecurities: [], researchTopicTags: [],
})

export class LocalRepository implements EquityRepository {
  private data = emptyData()


  async listChecklistQuestions() { return this.data.checklistQuestions.map((q)=>({...q})).sort((a,b)=>a.sortOrder-b.sortOrder) }
  async saveChecklistQuestions(questions: ChecklistQuestion[]) {
    const cleaned=questions.map((q,sortOrder)=>({...q,question:cleanRequired(q.question,'a checklist question'),sortOrder}))
    if(new Set(cleaned.map(q=>q.id)).size!==cleaned.length)throw new Error('Duplicate question IDs.')
    this.data.checklistQuestions=cleaned
    this.data.checklistAnswers=this.data.checklistAnswers.filter(a=>cleaned.some(q=>q.id===a.questionId))
    this.persist()
  }
  async listChecklistAnswers(securityId: string) { return this.data.checklistAnswers.filter(a=>a.securityId===securityId).map(a=>({...a})) }
  async setChecklistAnswer(securityId: string, questionId: string, answer: ChecklistAnswer | null) {
    if(answer!==null&&!['yes','no','na'].includes(answer))throw new Error('Invalid checklist answer.')
    if(!this.data.securities.some(s=>s.id===securityId)||!this.data.checklistQuestions.some(q=>q.id===questionId))throw new Error('Company or question no longer exists.')
    this.data.checklistAnswers=this.data.checklistAnswers.filter(a=>a.securityId!==securityId||a.questionId!==questionId)
    if(answer!==null)this.data.checklistAnswers.push({securityId,questionId,answer})
    this.persist()
  }

  async initialize() {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      this.data = { ...emptyData(), ...JSON.parse(stored) }
      this.data.securities = this.data.securities.map((security) => ({ ...security, alternativeId: security.alternativeId ?? '' }))
      if(this.data.watchlists.some((watchlist)=>watchlist.sortOrder===undefined))this.data.watchlists=this.data.watchlists.toSorted((left,right)=>left.name.localeCompare(right.name)).map((watchlist,sortOrder)=>({...watchlist,sortOrder}))
      this.data.watchlists = this.data.watchlists.map((item) => ({ ...item, visibility: normalizeWorkspaceVisibility(item.visibility) }))
      this.data.taxonomies = this.data.taxonomies.map((item) => ({ ...item, visibility: normalizeWorkspaceVisibility(item.visibility) }))
    }
  }

  private persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data)) }
  private touchTopic(topicId: string, updatedAt = new Date().toISOString()) { const topic=this.data.researchTopics.find((item)=>item.id===topicId);if(topic)topic.updatedAt=updatedAt }
  private syncEditorImageReferences(scope:EditorImageReferenceScope,contentHtml:string) {
    const referencedIds=new Set(extractEditorImageIds(contentHtml))
    this.data.editorImageReferences=this.data.editorImageReferences.filter((reference)=>reference.contentType!==scope.contentType||reference.contentId!==scope.contentId)
    for(const imageId of referencedIds){const image=this.data.editorImages.find((item)=>item.id===imageId&&item.ownerType===scope.ownerType&&item.ownerId===scope.ownerId);if(image){this.data.editorImageReferences.push({imageId,contentType:scope.contentType,contentId:scope.contentId});image.orphanedAt=null;image.updatedAt=new Date().toISOString()}}
    const referenced=new Set(this.data.editorImageReferences.map((reference)=>reference.imageId)),now=new Date().toISOString()
    for(const image of this.data.editorImages)if(!referenced.has(image.id)&&!image.orphanedAt)image.orphanedAt=now
  }
  private removeEditorImageReferences(contentType:EditorImageContentType,contentId:string) {
    this.data.editorImageReferences=this.data.editorImageReferences.filter((reference)=>reference.contentType!==contentType||reference.contentId!==contentId)
    const referenced=new Set(this.data.editorImageReferences.map((reference)=>reference.imageId)),now=new Date().toISOString()
    for(const image of this.data.editorImages)if(!referenced.has(image.id)&&!image.orphanedAt)image.orphanedAt=now
  }
  private duplicate(items: Array<{ name: string }>, name: string, ignoredId?: string, ids?: Array<{ id: string }>) {
    const duplicateIndex = items.findIndex((item) => item.name.localeCompare(name, undefined, { sensitivity: 'accent' }) === 0)
    return duplicateIndex >= 0 && (!ignoredId || !ids || ids[duplicateIndex]?.id !== ignoredId)
  }

  async listSecurities(watchlistId?: string) {
    const ids = watchlistId ? new Set(this.data.watchlistSecurities.filter((x) => x.watchlistId === watchlistId).map((x) => x.securityId)) : null
    return this.data.securities.filter((x) => !ids || ids.has(x.id)).toSorted((a, b) => a.symbol.localeCompare(b.symbol))
  }
  async addSecurity(input: SecurityInput) {
    const security = { id: uuid(), symbol: cleanRequired(input.symbol, 'a symbol').toUpperCase(), alternativeId: input.alternativeId?.trim() ?? '', currency: cleanRequired(input.currency, 'a currency').toUpperCase(), name: cleanRequired(input.name, 'a company name') }
    if (this.data.securities.some((x) => x.symbol.toLowerCase() === security.symbol.toLowerCase())) throw new Error('A security with this symbol already exists.')
    this.data.securities.push(security); this.persist(); return security
  }
  async updateSecurity(security: Security) {
    const next = { ...security, symbol: cleanRequired(security.symbol, 'a symbol').toUpperCase(), alternativeId: security.alternativeId.trim(), currency: cleanRequired(security.currency, 'a currency').toUpperCase(), name: cleanRequired(security.name, 'a company name') }
    if (this.data.securities.some((x) => x.id !== next.id && x.symbol.toLowerCase() === next.symbol.toLowerCase())) throw new Error('A security with this symbol already exists.')
    const previous=this.data.securities.find((item)=>item.id===next.id)
    this.data.securities = this.data.securities.map((x) => x.id === next.id ? next : x)
    if(previous&&previous.symbol!==next.symbol)this.data.securityPrices=this.data.securityPrices.filter((price)=>price.securityId!==next.id)
    this.persist()
  }
  async deleteSecurity(id: string) {
    if (isPortfolioSecurityInUse(id)) throw new Error('This security is used in a portfolio transaction and cannot be deleted.')
    this.data.checklistAnswers = this.data.checklistAnswers.filter((x) => x.securityId !== id)
    this.data.securities = this.data.securities.filter((x) => x.id !== id)
    this.data.securityTags = this.data.securityTags.filter((x) => x.securityId !== id)
    this.data.watchlistSecurities = this.data.watchlistSecurities.filter((x) => x.securityId !== id)
    this.data.notes = this.data.notes.filter((x) => x.securityId !== id)
    this.data.journalEntries = this.data.journalEntries.filter((x) => x.securityId !== id)
    this.data.securityDocuments = this.data.securityDocuments.filter((x) => x.securityId !== id)
    this.data.securityPrices = this.data.securityPrices.filter((x) => x.securityId !== id)
    const imageIds=new Set(this.data.editorImages.filter((image)=>image.ownerType==='security'&&image.ownerId===id).map((image)=>image.id))
    this.data.editorImages=this.data.editorImages.filter((image)=>!imageIds.has(image.id));this.data.editorImageReferences=this.data.editorImageReferences.filter((reference)=>!imageIds.has(reference.imageId))
    this.data.researchTopicSecurities = this.data.researchTopicSecurities.filter((x) => x.securityId !== id); this.persist()
  }
  async listSecurityPrices(securityId:string) { return this.data.securityPrices.filter((price)=>price.securityId===securityId).toSorted((left,right)=>left.priceDate.localeCompare(right.priceDate)) }
  async saveSecurityPrices(securityId:string,sourceSymbol:string,currency:string,prices:Array<Pick<SecurityPrice,'priceDate'|'close'|'adjustedClose'>>) {
    const fetchedAt=new Date().toISOString(),symbol=cleanRequired(sourceSymbol,'a symbol').toUpperCase(),normalizedCurrency=currency.trim().toUpperCase()
    const incomingDates=new Set(prices.map((price)=>price.priceDate))
    this.data.securityPrices=this.data.securityPrices.filter((price)=>price.securityId!==securityId||(price.sourceSymbol===symbol&&!incomingDates.has(price.priceDate)))
    this.data.securityPrices.push(...prices.map((price)=>({...price,securityId,currency:normalizedCurrency,sourceSymbol:symbol,fetchedAt})))
    this.persist();return this.listSecurityPrices(securityId)
  }
  async listWatchlists() { return this.data.watchlists.toSorted((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name)) }
  async addWatchlist(value: string, visibility?: WorkspaceVisibility) {
    const name = cleanRequired(value, 'a watchlist name')
    if (this.data.watchlists.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new Error('A watchlist with this name already exists.')
    const result = { id: uuid(), name, visibility: normalizeWorkspaceVisibility(visibility), sortOrder:Math.max(-1,...this.data.watchlists.map((watchlist)=>watchlist.sortOrder))+1 }; this.data.watchlists.push(result); this.persist(); return result
  }
  async updateWatchlist(watchlist: Watchlist) {
    const name=cleanRequired(watchlist.name,'a watchlist name')
    if(this.data.watchlists.some((item)=>item.id!==watchlist.id&&item.name.toLowerCase()===name.toLowerCase()))throw new Error('A watchlist with this name already exists.')
    const existing=this.data.watchlists.find((item)=>item.id===watchlist.id)
    if(!existing)throw new Error('The watchlist no longer exists.')
    existing.name = name
    if (watchlist.visibility !== undefined) existing.visibility = normalizeWorkspaceVisibility(watchlist.visibility)
    this.persist()
  }
  async moveWatchlist(id:string,offset:-1|1,workspace?:Workspace) {
    const ordered = (await this.listWatchlists()).filter((item) => !workspace || isVisibleInWorkspace(item.visibility, workspace))
    const index=ordered.findIndex((watchlist)=>watchlist.id===id),target=ordered[index+offset]
    if(index<0||!target)return
    const current=ordered[index],currentOrder=current.sortOrder
    current.sortOrder=target.sortOrder;target.sortOrder=currentOrder;this.persist()
  }
  async deleteWatchlist(id: string) {
    this.data.watchlists = this.data.watchlists.filter((watchlist) => watchlist.id !== id)
    this.data.watchlistSecurities = this.data.watchlistSecurities.filter((membership) => membership.watchlistId !== id)
    this.persist()
  }
  async setWatchlistSecurity(watchlistId: string, securityId: string, assigned: boolean) {
    this.data.watchlistSecurities = this.data.watchlistSecurities.filter((x) => x.watchlistId !== watchlistId || x.securityId !== securityId)
    if (assigned) this.data.watchlistSecurities.push({ watchlistId, securityId }); this.persist()
  }
  async listTaxonomies() { return this.data.taxonomies.toSorted((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)) }
  async addTaxonomy(input: Pick<Taxonomy, 'name' | 'description' | 'color' | 'visibility'>) {
    const name = cleanRequired(input.name, 'a taxonomy name')
    if (this.data.taxonomies.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new Error('A taxonomy with this name already exists.')
    const result = { id: uuid(), name, description: input.description.trim(), color: input.color.toUpperCase(), visibility: normalizeWorkspaceVisibility(input.visibility), sortOrder: this.data.taxonomies.length }
    this.data.taxonomies.push(result); this.persist(); return result
  }
  async updateTaxonomy(taxonomy: Pick<Taxonomy, 'id' | 'name' | 'description' | 'color' | 'visibility'>) {
    const name=cleanRequired(taxonomy.name,'a taxonomy name')
    if(this.data.taxonomies.some((item)=>item.id!==taxonomy.id&&item.name.toLowerCase()===name.toLowerCase()))throw new Error('A taxonomy with this name already exists.')
    const existing=this.data.taxonomies.find((item)=>item.id===taxonomy.id)
    if(!existing)throw new Error('The taxonomy no longer exists.')
    existing.name = name
    existing.description = taxonomy.description.trim()
    existing.color = taxonomy.color.toUpperCase()
    if (taxonomy.visibility !== undefined) existing.visibility = normalizeWorkspaceVisibility(taxonomy.visibility)
    this.persist()
  }
  async deleteTaxonomy(id: string) {
    const tagIds = new Set(this.data.tags.filter((tag) => tag.taxonomyId === id).map((tag) => tag.id))
    this.data.taxonomies = this.data.taxonomies.filter((taxonomy) => taxonomy.id !== id)
    this.data.tags = this.data.tags.filter((tag) => tag.taxonomyId !== id)
    this.data.securityTags = this.data.securityTags.filter((assignment) => !tagIds.has(assignment.tagId))
    this.data.researchTopicTags = this.data.researchTopicTags.filter((assignment) => !tagIds.has(assignment.tagId))
    this.persist()
  }
  async listTags(taxonomyId: string) { return this.data.tags.filter((x) => x.taxonomyId === taxonomyId).toSorted((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)) }
  async listTaggedSecurities(taxonomyId: string) {
    const tagIds = new Set(this.data.tags.filter((tag) => tag.taxonomyId === taxonomyId).map((tag) => tag.id))
    return this.data.securityTags.flatMap((assignment) => {
      if (!tagIds.has(assignment.tagId)) return []
      const security = this.data.securities.find((item) => item.id === assignment.securityId)
      return security ? [{ ...security, tagId: assignment.tagId }] : []
    }).toSorted((left, right) => left.symbol.localeCompare(right.symbol) || left.id.localeCompare(right.id))
  }
  async copySecurityTag(securityId: string, toTagId: string) {
    if (!this.data.securityTags.some((assignment) => assignment.securityId === securityId && assignment.tagId === toTagId)) this.data.securityTags.push({ securityId, tagId: toTagId })
    this.persist()
  }
  async removeSecurityTag(securityId: string, tagId: string) {
    this.data.securityTags = this.data.securityTags.filter((assignment) => assignment.securityId !== securityId || assignment.tagId !== tagId)
    this.persist()
  }
  async moveSecurityTag(securityId: string, fromTagId: string, toTagId: string) {
    if (fromTagId === toTagId || !this.data.securityTags.some((assignment) => assignment.securityId === securityId && assignment.tagId === fromTagId)) return
    this.data.securityTags = this.data.securityTags.filter((assignment) => assignment.securityId !== securityId || assignment.tagId !== fromTagId)
    if (!this.data.securityTags.some((assignment) => assignment.securityId === securityId && assignment.tagId === toTagId)) this.data.securityTags.push({ securityId, tagId: toTagId })
    this.persist()
  }
  async addTag(input: Omit<Tag, 'id' | 'sortOrder'>) {
    const name = cleanRequired(input.name, 'a tag name')
    if (this.data.tags.some((x) => x.taxonomyId === input.taxonomyId && x.parentId === input.parentId && x.name.toLowerCase() === name.toLowerCase())) throw new Error('A tag with this name already exists at this level.')
    const siblings = this.data.tags.filter((x) => x.taxonomyId === input.taxonomyId && x.parentId === input.parentId)
    const result = { ...input, id: uuid(), name, description: input.description.trim(), color: input.color.toUpperCase(), sortOrder: siblings.length }
    this.data.tags.push(result); this.persist(); return result
  }
  async updateTag(tag: Pick<Tag, 'id' | 'taxonomyId' | 'name' | 'description' | 'color'>) {
    const existing = this.data.tags.find((x) => x.id === tag.id && x.taxonomyId === tag.taxonomyId)
    if (!existing) throw new Error('The selected tag no longer exists.')
    const name = cleanRequired(tag.name, 'a tag name')
    if (this.data.tags.some((x) => x.id !== tag.id && x.taxonomyId === tag.taxonomyId && x.parentId === existing.parentId && x.name.toLowerCase() === name.toLowerCase())) throw new Error('A tag with this name already exists at this level.')
    Object.assign(existing, { name, description: tag.description.trim(), color: tag.color.toUpperCase() }); this.persist()
  }
  async moveTag(tagId: string, parentId: string | null, index: number) {
    const tag = this.data.tags.find((item) => item.id === tagId)
    if (!tag) throw new Error('The selected tag no longer exists.')
    const parent = parentId ? this.data.tags.find((item) => item.id === parentId) : undefined
    if (parentId && (!parent || parent.taxonomyId !== tag.taxonomyId)) throw new Error('The destination tag no longer exists.')
    for (let ancestor = parent; ancestor; ancestor = ancestor.parentId ? this.data.tags.find((item) => item.id === ancestor!.parentId) : undefined) {
      if (ancestor.id === tagId) throw new Error('A tag cannot be moved inside itself or one of its descendants.')
    }
    if (this.data.tags.some((item) => item.id !== tagId && item.taxonomyId === tag.taxonomyId && item.parentId === parentId && item.name.toLowerCase() === tag.name.toLowerCase())) throw new Error('A tag with this name already exists at this level.')
    const oldParentId = tag.parentId
    const ordered = (parentValue: string | null) => this.data.tags.filter((item) => item.id !== tagId && item.taxonomyId === tag.taxonomyId && item.parentId === parentValue).toSorted((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
    if (oldParentId !== parentId) ordered(oldParentId).forEach((item, position) => { item.sortOrder = position })
    const destination = ordered(parentId)
    destination.splice(Math.max(0, Math.min(index, destination.length)), 0, tag)
    tag.parentId = parentId
    destination.forEach((item, position) => { item.sortOrder = position })
    this.persist()
  }
  async deleteTag(taxonomyId: string, id: string) {
    if (this.data.tags.some((x) => x.parentId === id)) throw new Error('Delete the child tags first.')
    this.data.tags = this.data.tags.filter((x) => x.id !== id || x.taxonomyId !== taxonomyId)
    this.data.securityTags = this.data.securityTags.filter((x) => x.tagId !== id)
    this.data.researchTopicTags = this.data.researchTopicTags.filter((x) => x.tagId !== id); this.persist()
  }
  async assignedTagIds(securityId: string) { return this.data.securityTags.filter((x) => x.securityId === securityId).map((x) => x.tagId) }
  async setAssignedTags(securityId: string, tagIds: string[]) {
    this.data.securityTags = this.data.securityTags.filter((x) => x.securityId !== securityId)
    this.data.securityTags.push(...tagIds.map((tagId) => ({ securityId, tagId }))); this.persist()
  }
  async loadNote(securityId: string) { return this.data.notes.find((x) => x.securityId === securityId) ?? { securityId, contentHtml: '', updatedAt: '' } }
  async saveNote(securityId: string, contentHtml: string) {
    const result = { securityId, contentHtml, updatedAt: new Date().toISOString() }
    this.data.notes = this.data.notes.filter((x) => x.securityId !== securityId); this.data.notes.push(result);this.syncEditorImageReferences({contentType:'security-note',contentId:securityId,ownerType:'security',ownerId:securityId},contentHtml); this.persist(); return result
  }
  async listJournalEntries(securityId: string) {
    return this.data.journalEntries.filter((entry) => entry.securityId === securityId).toSorted((left, right) => right.entryDate.localeCompare(left.entryDate) || right.updatedAt.localeCompare(left.updatedAt))
  }
  async saveJournalEntry(input: JournalEntryInput) {
    const entryDate = cleanJournalDate(input.entryDate)
    const duplicate = this.data.journalEntries.find((entry) => entry.securityId === input.securityId && entry.entryDate === entryDate && entry.id !== input.id)
    if (duplicate) throw new Error('A journal entry already exists for this date.')
    const existing = input.id ? this.data.journalEntries.find((entry) => entry.id === input.id) : undefined
    if (existing && existing.securityId !== input.securityId) throw new Error('The selected journal entry does not belong to this security.')
    const now = new Date().toISOString()
    const result: SecurityJournalEntry = { id: input.id ?? uuid(), securityId: input.securityId, entryDate, contentHtml: input.contentHtml, createdAt: existing?.createdAt ?? now, updatedAt: now }
    this.data.journalEntries = this.data.journalEntries.filter((entry) => entry.id !== result.id)
    this.data.journalEntries.push(result);this.syncEditorImageReferences({contentType:'security-journal',contentId:result.id,ownerType:'security',ownerId:input.securityId},input.contentHtml); this.persist(); return result
  }
  async deleteJournalEntry(id: string) {
    this.data.journalEntries = this.data.journalEntries.filter((entry) => entry.id !== id);this.removeEditorImageReferences('security-journal',id); this.persist()
  }
  async listSecurityDocuments(securityId:string) { return this.data.securityDocuments.filter((document)=>document.securityId===securityId).toSorted((left,right)=>(left.documentDate?0:1)-(right.documentDate?0:1)||right.documentDate.localeCompare(left.documentDate)||right.createdAt.localeCompare(left.createdAt)) }
  async addSecurityDocument(input:SecurityDocumentInput) {
    if(this.data.securityDocuments.some((document)=>document.securityId===input.securityId&&document.sha256===input.sha256))throw new Error('This PDF is already attached to this security.')
    const now=new Date().toISOString(),result:SecurityDocument={...input,title:cleanRequired(input.title,'a document title'),source:input.source.trim(),documentDate:cleanOptionalDate(input.documentDate),createdAt:now,updatedAt:now}
    this.data.securityDocuments.push(result);this.persist();return result
  }
  async updateSecurityDocument(input:Pick<SecurityDocument,'id'|'title'|'source'|'documentDate'>) {
    const document=this.data.securityDocuments.find((item)=>item.id===input.id)
    if(!document)throw new Error('The selected document no longer exists.')
    Object.assign(document,{title:cleanRequired(input.title,'a document title'),source:input.source.trim(),documentDate:cleanOptionalDate(input.documentDate),updatedAt:new Date().toISOString()});this.persist()
  }
  async deleteSecurityDocument(id:string) { this.data.securityDocuments=this.data.securityDocuments.filter((document)=>document.id!==id);this.persist() }
  async listResearchTopicDocuments(topicId: string) {
    return this.data.researchTopicDocuments.filter((document) => document.topicId === topicId).toSorted((left, right) => (left.documentDate ? 0 : 1) - (right.documentDate ? 0 : 1) || right.documentDate.localeCompare(left.documentDate) || right.createdAt.localeCompare(left.createdAt))
  }
  async addResearchTopicDocument(input: ResearchTopicDocumentInput): Promise<ResearchTopicDocument> {
    if (!this.data.researchTopics.some((topic) => topic.id === input.topicId)) throw new Error('The selected research topic no longer exists.')
    if (this.data.researchTopicDocuments.some((document) => document.topicId === input.topicId && document.sha256 === input.sha256)) throw new Error('This PDF is already attached to this research topic.')
    const now = new Date().toISOString()
    const result = { ...input, title: cleanRequired(input.title, 'a document title'), source: input.source.trim(), documentDate: cleanOptionalDate(input.documentDate), createdAt: now, updatedAt: now }
    this.data.researchTopicDocuments.push(result)
    this.persist()
    return result
  }
  async updateResearchTopicDocument(input: Pick<ResearchTopicDocument, 'id' | 'title' | 'source' | 'documentDate'>) {
    const document = this.data.researchTopicDocuments.find((item) => item.id === input.id)
    if (!document) throw new Error('The selected document no longer exists.')
    Object.assign(document, { title: cleanRequired(input.title, 'a document title'), source: input.source.trim(), documentDate: cleanOptionalDate(input.documentDate), updatedAt: new Date().toISOString() })
    this.persist()
  }
  async deleteResearchTopicDocument(id: string) {
    this.data.researchTopicDocuments = this.data.researchTopicDocuments.filter((document) => document.id !== id)
    this.persist()
  }
  async getEditorImage(id:string) { return this.data.editorImages.find((image)=>image.id===id) }
  async addEditorImage(input:EditorImageInput) { const now=new Date().toISOString(),result:EditorImage={...input,orphanedAt:now,createdAt:now,updatedAt:now};this.data.editorImages.push(result);this.persist();return result }
  async listOrphanedEditorImages(before:string) { return this.data.editorImages.filter((image)=>Boolean(image.orphanedAt&&image.orphanedAt<before)) }
  async deleteEditorImage(id:string) { this.data.editorImages=this.data.editorImages.filter((image)=>image.id!==id);this.data.editorImageReferences=this.data.editorImageReferences.filter((reference)=>reference.imageId!==id);this.persist() }
  async listSecurityLinkTemplates() { return this.data.securityLinkTemplates.toSorted((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id)) }
  async saveSecurityLinkTemplates(templates: SecurityLinkTemplate[]) {
    const cleaned = templates.map(cleanSecurityLinkTemplate)
    this.data.securityLinkTemplates = cleaned; this.persist(); return cleaned
  }
  async listResearchTopics() { return this.data.researchTopics.toSorted((left,right)=>right.updatedAt.localeCompare(left.updatedAt)||left.title.localeCompare(right.title)) }
  async listSecurityResearchTopics(securityId: string): Promise<SecurityResearchTopic[]> {
    const tagsById = new Map(this.data.tags.map((tag) => [tag.id, tag]))
    const matchingTags = new Set<string>()
    for (const assignment of this.data.securityTags.filter((item) => item.securityId === securityId)) {
      let tag = tagsById.get(assignment.tagId)
      while (tag && !matchingTags.has(tag.id)) {
        matchingTags.add(tag.id)
        tag = tag.parentId ? tagsById.get(tag.parentId) : undefined
      }
    }
    const directTopicIds = new Set(this.data.researchTopicSecurities.filter((item) => item.securityId === securityId).map((item) => item.topicId))
    return this.data.researchTopics.flatMap((topic) => {
      const matchingTagIds = this.data.researchTopicTags.filter((item) => item.topicId === topic.id && matchingTags.has(item.tagId)).map((item) => item.tagId).sort()
      const direct = directTopicIds.has(topic.id)
      return direct || matchingTagIds.length ? [{ ...topic, direct, matchingTagIds }] : []
    }).toSorted((left, right) => left.title.localeCompare(right.title))
  }
  async addResearchTopic(value:string) {
    const title=cleanRequired(value,'a topic title')
    if(this.data.researchTopics.some((topic)=>topic.title.toLowerCase()===title.toLowerCase()))throw new Error('A research topic with this title already exists.')
    const now=new Date().toISOString(),result={id:uuid(),title,createdAt:now,updatedAt:now}
    this.data.researchTopics.push(result);this.persist();return result
  }
  async updateResearchTopic(input:Pick<ResearchTopic,'id'|'title'>) {
    const topic=this.data.researchTopics.find((item)=>item.id===input.id)
    if(!topic)throw new Error('The selected research topic no longer exists.')
    const title=cleanRequired(input.title,'a topic title')
    if(this.data.researchTopics.some((item)=>item.id!==input.id&&item.title.toLowerCase()===title.toLowerCase()))throw new Error('A research topic with this title already exists.')
    topic.title=title;this.touchTopic(topic.id);this.persist()
  }
  async deleteResearchTopic(id:string) {
    this.data.researchTopicDocuments=this.data.researchTopicDocuments.filter((document)=>document.topicId!==id)
    this.data.researchTopics=this.data.researchTopics.filter((item)=>item.id!==id)
    this.data.researchTopicNotes=this.data.researchTopicNotes.filter((item)=>item.topicId!==id)
    this.data.researchTopicJournalEntries=this.data.researchTopicJournalEntries.filter((item)=>item.topicId!==id)
    const imageIds=new Set(this.data.editorImages.filter((image)=>image.ownerType==='topic'&&image.ownerId===id).map((image)=>image.id))
    this.data.editorImages=this.data.editorImages.filter((image)=>!imageIds.has(image.id));this.data.editorImageReferences=this.data.editorImageReferences.filter((reference)=>!imageIds.has(reference.imageId))
    this.data.researchTopicSecurities=this.data.researchTopicSecurities.filter((item)=>item.topicId!==id)
    this.data.researchTopicTags=this.data.researchTopicTags.filter((item)=>item.topicId!==id);this.persist()
  }
  async loadResearchTopicNote(topicId:string) { return this.data.researchTopicNotes.find((item)=>item.topicId===topicId)??{topicId,contentHtml:'',updatedAt:''} }
  async saveResearchTopicNote(topicId:string,contentHtml:string) {
    const result={topicId,contentHtml,updatedAt:new Date().toISOString()}
    this.data.researchTopicNotes=this.data.researchTopicNotes.filter((item)=>item.topicId!==topicId);this.data.researchTopicNotes.push(result);this.syncEditorImageReferences({contentType:'topic-note',contentId:topicId,ownerType:'topic',ownerId:topicId},contentHtml);this.touchTopic(topicId,result.updatedAt);this.persist();return result
  }
  async listResearchTopicJournalEntries(topicId:string) { return this.data.researchTopicJournalEntries.filter((entry)=>entry.topicId===topicId).toSorted((left,right)=>right.entryDate.localeCompare(left.entryDate)||right.updatedAt.localeCompare(left.updatedAt)) }
  async saveResearchTopicJournalEntry(input:TopicJournalEntryInput) {
    const entryDate=cleanJournalDate(input.entryDate)
    if(this.data.researchTopicJournalEntries.some((entry)=>entry.topicId===input.topicId&&entry.entryDate===entryDate&&entry.id!==input.id))throw new Error('A journal entry already exists for this date.')
    const existing=input.id?this.data.researchTopicJournalEntries.find((entry)=>entry.id===input.id):undefined
    if(existing&&existing.topicId!==input.topicId)throw new Error('The selected journal entry does not belong to this research topic.')
    const now=new Date().toISOString(),result:ResearchTopicJournalEntry={id:input.id??uuid(),topicId:input.topicId,entryDate,contentHtml:input.contentHtml,createdAt:existing?.createdAt??now,updatedAt:now}
    this.data.researchTopicJournalEntries=this.data.researchTopicJournalEntries.filter((entry)=>entry.id!==result.id);this.data.researchTopicJournalEntries.push(result);this.syncEditorImageReferences({contentType:'topic-journal',contentId:result.id,ownerType:'topic',ownerId:input.topicId},input.contentHtml);this.touchTopic(input.topicId,now);this.persist();return result
  }
  async deleteResearchTopicJournalEntry(id:string) {
    const entry=this.data.researchTopicJournalEntries.find((item)=>item.id===id)
    this.data.researchTopicJournalEntries=this.data.researchTopicJournalEntries.filter((item)=>item.id!==id);this.removeEditorImageReferences('topic-journal',id);if(entry)this.touchTopic(entry.topicId);this.persist()
  }
  async getResearchTopicRelations(topicId:string) {
    const directSecurityIds=this.data.researchTopicSecurities.filter((item)=>item.topicId===topicId).map((item)=>item.securityId)
    const tagIds=this.data.researchTopicTags.filter((item)=>item.topicId===topicId).map((item)=>item.tagId)
    const matchedTags=new Set(tagIds),queue=[...tagIds]
    while(queue.length){const parentId=queue.shift()!;for(const tag of this.data.tags)if(tag.parentId===parentId&&!matchedTags.has(tag.id)){matchedTags.add(tag.id);queue.push(tag.id)}}
    const dynamicIds=new Set(this.data.securityTags.filter((item)=>matchedTags.has(item.tagId)).map((item)=>item.securityId)),directIds=new Set(directSecurityIds)
    const relatedSecurities=this.data.securities.filter((security)=>directIds.has(security.id)||dynamicIds.has(security.id)).map((security)=>({...security,direct:directIds.has(security.id),dynamic:dynamicIds.has(security.id)})).toSorted((left,right)=>left.symbol.localeCompare(right.symbol))
    return{directSecurityIds,tagIds,relatedSecurities}
  }
  async setResearchTopicRelations(topicId:string,directSecurityIds:string[],tagIds:string[]) {
    this.data.researchTopicSecurities=this.data.researchTopicSecurities.filter((item)=>item.topicId!==topicId)
    this.data.researchTopicTags=this.data.researchTopicTags.filter((item)=>item.topicId!==topicId)
    this.data.researchTopicSecurities.push(...[...new Set(directSecurityIds)].map((securityId)=>({topicId,securityId})))
    this.data.researchTopicTags.push(...[...new Set(tagIds)].map((tagId)=>({topicId,tagId})))
    this.touchTopic(topicId);this.persist()
  }
}
