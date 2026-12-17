import type { ChecklistQuestion, ChecklistAnswer, SecurityChecklistAnswer } from '../domain/types'
import { isVisibleInWorkspace, normalizeWorkspaceVisibility, type Workspace, type WorkspaceVisibility } from '../domain/workspaceVisibility'
import Database from '@tauri-apps/plugin-sql'
import { EQUITY_DATABASE_URL } from './sqlite'
import type { EditorImage, EditorImageContentType, ResearchTopic, ResearchTopicDocument, ResearchTopicJournalEntry, ResearchTopicNote, Security, SecurityDocument, SecurityJournalEntry, SecurityLinkTemplate, SecurityNote, SecurityPrice, SecurityResearchTopic, Tag, TaggedSecurity, Taxonomy, Watchlist } from '../domain/types'
import { cleanJournalDate, cleanOptionalDate, cleanRequired, cleanSecurityLinkTemplate, extractEditorImageIds, type EditorImageInput, type EditorImageReferenceScope, type EquityRepository, type JournalEntryInput, type ResearchTopicDocumentInput, type SecurityDocumentInput, type SecurityInput, type TopicJournalEntryInput, uuid } from './repository'

type DbRow = Record<string, string | number | null>
const mapSecurity = (row: DbRow): Security => ({ id:String(row.id),name:String(row.name),symbol:String(row.symbol),alternativeId:String(row.alternative_id ?? ''),currency:String(row.currency) })
const mapSecurityDocument=(row:DbRow):SecurityDocument=>({id:String(row.id),securityId:String(row.security_id),title:String(row.title),originalFilename:String(row.original_filename),storagePath:String(row.storage_path),source:String(row.source),documentDate:String(row.document_date),mimeType:String(row.mime_type),fileSize:Number(row.file_size),sha256:String(row.sha256),createdAt:String(row.created_at),updatedAt:String(row.updated_at)})
const mapEditorImage=(row:DbRow):EditorImage=>({id:String(row.id),ownerType:String(row.owner_type) as EditorImage['ownerType'],ownerId:String(row.owner_id),originalFilename:String(row.original_filename),storagePath:String(row.storage_path),mimeType:String(row.mime_type),fileSize:Number(row.file_size),sha256:String(row.sha256),orphanedAt:row.orphaned_at?String(row.orphaned_at):null,createdAt:String(row.created_at),updatedAt:String(row.updated_at)})

export class TauriRepository implements EquityRepository {
  private db!: Database
  private async markUnreferencedEditorImages() { await this.db.execute("UPDATE editor_images SET orphaned_at=COALESCE(orphaned_at,$1),updated_at=CASE WHEN orphaned_at IS NULL THEN $1 ELSE updated_at END WHERE NOT EXISTS (SELECT 1 FROM editor_image_references reference WHERE reference.image_id=editor_images.id)",[new Date().toISOString()]) }
  private async syncEditorImageReferences(scope:EditorImageReferenceScope,contentHtml:string) {
    await this.db.execute('DELETE FROM editor_image_references WHERE content_type=$1 AND content_id=$2',[scope.contentType,scope.contentId])
    for(const imageId of extractEditorImageIds(contentHtml)){
      await this.db.execute('INSERT OR IGNORE INTO editor_image_references (image_id,content_type,content_id) SELECT id,$2,$3 FROM editor_images WHERE id=$1 AND owner_type=$4 AND owner_id=$5',[imageId,scope.contentType,scope.contentId,scope.ownerType,scope.ownerId])
      await this.db.execute('UPDATE editor_images SET orphaned_at=NULL,updated_at=$1 WHERE id=$2 AND owner_type=$3 AND owner_id=$4',[new Date().toISOString(),imageId,scope.ownerType,scope.ownerId])
    }
    await this.markUnreferencedEditorImages()
  }
  private async removeEditorImageReferences(contentType:EditorImageContentType,contentId:string) { await this.db.execute('DELETE FROM editor_image_references WHERE content_type=$1 AND content_id=$2',[contentType,contentId]);await this.markUnreferencedEditorImages() }

  async listChecklistQuestions(): Promise<ChecklistQuestion[]> {
    return (await this.db.select<DbRow[]>('SELECT id,question,sort_order FROM checklist_questions ORDER BY sort_order,id')).map(r=>({id:String(r.id),question:String(r.question),sortOrder:Number(r.sort_order)}))
  }
  async saveChecklistQuestions(questions: ChecklistQuestion[]) {
    const cleaned=questions.map((q,sortOrder)=>({...q,question:cleanRequired(q.question,'a checklist question'),sortOrder}))
    if(new Set(cleaned.map(q=>q.id)).size!==cleaned.length)throw new Error('Duplicate question IDs.')
    for(const q of cleaned)await this.db.execute('INSERT INTO checklist_questions (id,question,sort_order) VALUES ($1,$2,$3) ON CONFLICT(id) DO UPDATE SET question=excluded.question,sort_order=excluded.sort_order',[q.id,q.question,q.sortOrder])
    for(const q of await this.listChecklistQuestions())if(!cleaned.some(item=>item.id===q.id))await this.db.execute('DELETE FROM checklist_questions WHERE id=$1',[q.id])
  }
  async listChecklistAnswers(securityId: string): Promise<SecurityChecklistAnswer[]> {
    return (await this.db.select<DbRow[]>('SELECT security_id,question_id,answer FROM security_checklist_answers WHERE security_id=$1',[securityId])).map(r=>({securityId:String(r.security_id),questionId:String(r.question_id),answer:String(r.answer) as ChecklistAnswer}))
  }
  async setChecklistAnswer(securityId: string, questionId: string, answer: ChecklistAnswer | null) {
    if(answer!==null&&!['yes','no','na'].includes(answer))throw new Error('Invalid checklist answer.')
    if(answer===null)await this.db.execute('DELETE FROM security_checklist_answers WHERE security_id=$1 AND question_id=$2',[securityId,questionId])
    else await this.db.execute('INSERT INTO security_checklist_answers (security_id,question_id,answer) VALUES ($1,$2,$3) ON CONFLICT(security_id,question_id) DO UPDATE SET answer=excluded.answer',[securityId,questionId,answer])
  }

  async initialize() {
    this.db = await Database.load(EQUITY_DATABASE_URL)
    await this.db.execute('PRAGMA foreign_keys = ON')
  }
  async listSecurities(watchlistId?: string): Promise<Security[]> {
    if (watchlistId) return (await this.db.select<DbRow[]>('SELECT s.id,s.name,s.symbol,s.alternative_id,s.currency FROM securities s JOIN watchlist_securities ws ON ws.security_id=s.id WHERE ws.watchlist_id=$1 ORDER BY lower(s.symbol),s.id', [watchlistId])).map(mapSecurity)
    return (await this.db.select<DbRow[]>('SELECT id,name,symbol,alternative_id,currency FROM securities ORDER BY lower(symbol),id')).map(mapSecurity)
  }
  async addSecurity(input: SecurityInput) {
    const result = { id: uuid(), name: cleanRequired(input.name, 'a company name'), symbol: cleanRequired(input.symbol, 'a symbol').toUpperCase(), alternativeId: input.alternativeId?.trim() ?? '', currency: cleanRequired(input.currency, 'a currency').toUpperCase() }
    try { await this.db.execute('INSERT INTO securities (id,name,symbol,alternative_id,currency) VALUES ($1,$2,$3,$4,$5)', [result.id,result.name,result.symbol,result.alternativeId,result.currency]) }
    catch { throw new Error('A security with this symbol already exists.') }
    return result
  }
  async updateSecurity(s: Security) {
    const name = cleanRequired(s.name, 'a company name'), symbol = cleanRequired(s.symbol, 'a symbol').toUpperCase(), alternativeId=s.alternativeId.trim(), currency = cleanRequired(s.currency, 'a currency').toUpperCase()
    try { await this.db.execute('UPDATE securities SET name=$1,symbol=$2,alternative_id=$3,currency=$4 WHERE id=$5', [name,symbol,alternativeId,currency,s.id]) }
    catch { throw new Error('A security with this symbol already exists.') }
    await this.db.execute('DELETE FROM security_prices WHERE security_id=$1 AND source_symbol<>$2',[s.id,symbol])
  }
  async deleteSecurity(id: string) {
    try { await this.db.execute('DELETE FROM securities WHERE id=$1', [id]) }
    catch (error) {
      if (String(error).includes('FOREIGN KEY constraint failed')) throw new Error('This security is used in a portfolio transaction and cannot be deleted.')
      throw error
    }
  }
  async listSecurityPrices(securityId:string):Promise<SecurityPrice[]> {
    const rows=await this.db.select<DbRow[]>('SELECT security_id,price_date,close,adjusted_close,currency,source_symbol,fetched_at FROM security_prices WHERE security_id=$1 ORDER BY price_date',[securityId])
    return rows.map((row)=>({securityId:String(row.security_id),priceDate:String(row.price_date),close:Number(row.close),adjustedClose:Number(row.adjusted_close),currency:String(row.currency),sourceSymbol:String(row.source_symbol),fetchedAt:String(row.fetched_at)}))
  }
  async saveSecurityPrices(securityId:string,sourceSymbol:string,currency:string,prices:Array<Pick<SecurityPrice,'priceDate'|'close'|'adjustedClose'>>):Promise<SecurityPrice[]> {
    const fetchedAt=new Date().toISOString(),symbol=cleanRequired(sourceSymbol,'a symbol').toUpperCase(),normalizedCurrency=currency.trim().toUpperCase()
    for(let offset=0;offset<prices.length;offset+=100){
      const batch=prices.slice(offset,offset+100),parameters:unknown[]=[];let bindIndex=0
      const values=batch.map((price)=>{const row=[securityId,price.priceDate,price.close,price.adjustedClose,normalizedCurrency,symbol,fetchedAt],slots=row.map(()=>`$${++bindIndex}`);parameters.push(...row);return `(${slots.join(',')})`}).join(',')
      if(values)await this.db.execute(`INSERT INTO security_prices (security_id,price_date,close,adjusted_close,currency,source_symbol,fetched_at) VALUES ${values} ON CONFLICT(security_id,price_date) DO UPDATE SET close=excluded.close,adjusted_close=excluded.adjusted_close,currency=excluded.currency,source_symbol=excluded.source_symbol,fetched_at=excluded.fetched_at`,parameters)
    }
    return this.listSecurityPrices(securityId)
  }
  async listWatchlists(): Promise<Watchlist[]> {
    const rows=await this.db.select<DbRow[]>('SELECT id,name,sort_order,visibility FROM watchlists ORDER BY sort_order,lower(name),id')
    return rows.map((row)=>({id:String(row.id),name:String(row.name),sortOrder:Number(row.sort_order),visibility:normalizeWorkspaceVisibility(row.visibility)}))
  }
  async addWatchlist(value: string, visibility?: WorkspaceVisibility) {
    const rows=await this.db.select<Array<{next_order:number}>>('SELECT COALESCE(MAX(sort_order),-1)+1 next_order FROM watchlists')
    const result = { id: uuid(), name: cleanRequired(value, 'a watchlist name'), sortOrder:rows[0]?.next_order??0, visibility:normalizeWorkspaceVisibility(visibility) }
    try { await this.db.execute('INSERT INTO watchlists (id,name,sort_order,visibility) VALUES ($1,$2,$3,$4)', [result.id,result.name,result.sortOrder,result.visibility]) }
    catch { throw new Error('A watchlist with this name already exists.') }
    return result
  }
  async updateWatchlist(watchlist: Watchlist) {
    try { await this.db.execute('UPDATE watchlists SET name=$1,visibility=COALESCE($2,visibility) WHERE id=$3',[cleanRequired(watchlist.name,'a watchlist name'),watchlist.visibility??null,watchlist.id]) }
    catch { throw new Error('A watchlist with this name already exists.') }
  }
  async moveWatchlist(id:string,offset:-1|1,workspace?:Workspace) {
    const ordered = (await this.listWatchlists()).filter((item) => !workspace || isVisibleInWorkspace(item.visibility, workspace))
    const index=ordered.findIndex((watchlist)=>watchlist.id===id),target=ordered[index+offset]
    if(index<0||!target)return
    await this.db.execute('UPDATE watchlists SET sort_order=CASE id WHEN $1 THEN $2 WHEN $3 THEN $4 END WHERE id IN ($1,$3)',[id,target.sortOrder,target.id,ordered[index].sortOrder])
  }
  async deleteWatchlist(id: string) { await this.db.execute('DELETE FROM watchlists WHERE id=$1', [id]) }
  async setWatchlistSecurity(watchlistId: string, securityId: string, assigned: boolean) {
    if (assigned) await this.db.execute('INSERT OR IGNORE INTO watchlist_securities (watchlist_id,security_id) VALUES ($1,$2)', [watchlistId, securityId])
    else await this.db.execute('DELETE FROM watchlist_securities WHERE watchlist_id=$1 AND security_id=$2', [watchlistId, securityId])
  }
  async listTaxonomies(): Promise<Taxonomy[]> {
    const rows = await this.db.select<DbRow[]>('SELECT id,name,COALESCE(description,\'\') description,color,sort_order,visibility FROM taxonomies WHERE archived_at IS NULL ORDER BY sort_order,lower(name),id')
    return rows.map((x) => ({ id: String(x.id), name: String(x.name), description: String(x.description), color: String(x.color), sortOrder: Number(x.sort_order), visibility: normalizeWorkspaceVisibility(x.visibility) }))
  }
  async addTaxonomy(input: Pick<Taxonomy, 'name' | 'description' | 'color' | 'visibility'>) {
    const rows = await this.db.select<Array<{ next_order: number }>>('SELECT COALESCE(MAX(sort_order),-1)+1 next_order FROM taxonomies')
    const result = { id: uuid(), name: cleanRequired(input.name, 'a taxonomy name'), description: input.description.trim(), color: input.color.toUpperCase(), sortOrder: rows[0]?.next_order ?? 0, visibility: normalizeWorkspaceVisibility(input.visibility) }
    try { await this.db.execute('INSERT INTO taxonomies (id,name,description,color,sort_order,visibility) VALUES ($1,$2,$3,$4,$5,$6)', [result.id,result.name,result.description,result.color,result.sortOrder,result.visibility]) }
    catch { throw new Error('A taxonomy with this name already exists.') }
    return result
  }
  async updateTaxonomy(taxonomy: Pick<Taxonomy, 'id' | 'name' | 'description' | 'color' | 'visibility'>) {
    try { await this.db.execute('UPDATE taxonomies SET name=$1,description=$2,color=$3,visibility=COALESCE($4,visibility) WHERE id=$5',[cleanRequired(taxonomy.name,'a taxonomy name'),taxonomy.description.trim(),taxonomy.color.toUpperCase(),taxonomy.visibility??null,taxonomy.id]) }
    catch { throw new Error('A taxonomy with this name already exists.') }
  }
  async deleteTaxonomy(id: string) {
    await this.db.execute('DELETE FROM taxonomies WHERE id=$1', [id])
  }
  async listTags(taxonomyId: string): Promise<Tag[]> {
    const rows = await this.db.select<DbRow[]>('SELECT id,taxonomy_id,parent_id,name,COALESCE(description,\'\') description,COALESCE(color,\'\') color,sort_order FROM tags WHERE taxonomy_id=$1 AND archived_at IS NULL ORDER BY sort_order,lower(name),id', [taxonomyId])
    return rows.map((x) => ({ id:String(x.id),taxonomyId:String(x.taxonomy_id),parentId:x.parent_id ? String(x.parent_id):null,name:String(x.name),description:String(x.description),color:String(x.color),sortOrder:Number(x.sort_order) }))
  }
  async listTaggedSecurities(taxonomyId: string): Promise<TaggedSecurity[]> {
    const rows = await this.db.select<DbRow[]>('SELECT st.tag_id,s.id,s.name,s.symbol,s.alternative_id,s.currency FROM security_tags st JOIN tags t ON t.id=st.tag_id JOIN securities s ON s.id=st.security_id WHERE t.taxonomy_id=$1 AND t.archived_at IS NULL ORDER BY lower(s.symbol),s.id', [taxonomyId])
    return rows.map((row) => ({ ...mapSecurity(row), tagId:String(row.tag_id) }))
  }
  async copySecurityTag(securityId: string, toTagId: string) {
    await this.db.execute('INSERT OR IGNORE INTO security_tags (security_id,tag_id) VALUES ($1,$2)', [securityId,toTagId])
  }
  async removeSecurityTag(securityId: string, tagId: string) {
    await this.db.execute('DELETE FROM security_tags WHERE security_id=$1 AND tag_id=$2', [securityId,tagId])
  }
  async moveSecurityTag(securityId: string, fromTagId: string, toTagId: string) {
    if (fromTagId === toTagId) return
    await this.db.execute('INSERT OR IGNORE INTO security_tags (security_id,tag_id) VALUES ($1,$2)', [securityId,toTagId])
    await this.db.execute('DELETE FROM security_tags WHERE security_id=$1 AND tag_id=$2', [securityId,fromTagId])
  }
  async addTag(input: Omit<Tag, 'id' | 'sortOrder'>) {
    const name = cleanRequired(input.name, 'a tag name')
    const rows = await this.db.select<Array<{ next_order: number }>>(`SELECT COALESCE(MAX(sort_order),-1)+1 next_order FROM tags WHERE taxonomy_id=$1 AND ${input.parentId ? 'parent_id=$2' : 'parent_id IS NULL'}`, input.parentId ? [input.taxonomyId,input.parentId] : [input.taxonomyId])
    const result = { ...input,id:uuid(),name,description:input.description.trim(),color:input.color.toUpperCase(),sortOrder:rows[0]?.next_order ?? 0 }
    try { await this.db.execute('INSERT INTO tags (id,taxonomy_id,parent_id,name,description,color,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)', [result.id,result.taxonomyId,result.parentId,result.name,result.description,result.color,result.sortOrder]) }
    catch { throw new Error('A tag with this name already exists at this level.') }
    return result
  }
  async updateTag(tag: Pick<Tag,'id'|'taxonomyId'|'name'|'description'|'color'>) {
    try { await this.db.execute('UPDATE tags SET name=$1,description=$2,color=$3 WHERE id=$4 AND taxonomy_id=$5', [cleanRequired(tag.name,'a tag name'),tag.description.trim(),tag.color.toUpperCase(),tag.id,tag.taxonomyId]) }
    catch { throw new Error('A tag with this name already exists at this level.') }
  }
  async moveTag(tagId: string, parentId: string | null, index: number) {
    const rows = await this.db.select<Array<{taxonomy_id:string;parent_id:string|null;name:string}>>('SELECT taxonomy_id,parent_id,name FROM tags WHERE id=$1',[tagId])
    const tag = rows[0]
    if (!tag) throw new Error('The selected tag no longer exists.')
    if (parentId) {
      const parents = await this.db.select<Array<{taxonomy_id:string}>>('SELECT taxonomy_id FROM tags WHERE id=$1',[parentId])
      if (!parents[0] || parents[0].taxonomy_id !== tag.taxonomy_id) throw new Error('The destination tag no longer exists.')
      const cycle = await this.db.select<unknown[]>('WITH RECURSIVE descendants(id) AS (SELECT id FROM tags WHERE id=$1 UNION ALL SELECT tags.id FROM tags JOIN descendants ON tags.parent_id=descendants.id) SELECT 1 FROM descendants WHERE id=$2 LIMIT 1',[tagId,parentId])
      if (cycle.length) throw new Error('A tag cannot be moved inside itself or one of its descendants.')
    }
    const duplicate = await this.db.select<unknown[]>(`SELECT 1 FROM tags WHERE id<>$1 AND taxonomy_id=$2 AND lower(name)=lower($3) AND ${parentId ? 'parent_id=$4' : 'parent_id IS NULL'} LIMIT 1`,parentId?[tagId,tag.taxonomy_id,tag.name,parentId]:[tagId,tag.taxonomy_id,tag.name])
    if (duplicate.length) throw new Error('A tag with this name already exists at this level.')
    const siblings = async(parentValue:string|null) => this.db.select<Array<{id:string}>>(`SELECT id FROM tags WHERE id<>$1 AND taxonomy_id=$2 AND ${parentValue ? 'parent_id=$3' : 'parent_id IS NULL'} ORDER BY sort_order,lower(name),id`,parentValue?[tagId,tag.taxonomy_id,parentValue]:[tagId,tag.taxonomy_id])
    if (tag.parent_id !== parentId) {
      const source = await siblings(tag.parent_id)
      for (const [position,item] of source.entries()) await this.db.execute('UPDATE tags SET sort_order=$1 WHERE id=$2',[position,item.id])
    }
    const destination = await siblings(parentId)
    const targetIndex = Math.max(0,Math.min(index,destination.length))
    destination.splice(targetIndex,0,{id:tagId})
    try { await this.db.execute('UPDATE tags SET parent_id=$1 WHERE id=$2',[parentId,tagId]) }
    catch { throw new Error('A tag with this name already exists at this level.') }
    for (const [position,item] of destination.entries()) await this.db.execute('UPDATE tags SET sort_order=$1 WHERE id=$2',[position,item.id])
  }
  async deleteTag(taxonomyId: string,id: string) {
    const children = await this.db.select<unknown[]>('SELECT 1 FROM tags WHERE parent_id=$1 AND archived_at IS NULL LIMIT 1',[id])
    if (children.length) throw new Error('Delete the child tags first.')
    await this.db.execute('DELETE FROM tags WHERE id=$1 AND taxonomy_id=$2',[id,taxonomyId])
  }
  async assignedTagIds(securityId:string) { const rows=await this.db.select<Array<{tag_id:string}>>('SELECT tag_id FROM security_tags WHERE security_id=$1',[securityId]); return rows.map((x)=>x.tag_id) }
  async setAssignedTags(securityId:string,tagIds:string[]) {
    await this.db.execute('DELETE FROM security_tags WHERE security_id=$1',[securityId])
    for (const tagId of tagIds) await this.db.execute('INSERT INTO security_tags (security_id,tag_id) VALUES ($1,$2)',[securityId,tagId])
  }
  async loadNote(securityId:string):Promise<SecurityNote> {
    const rows=await this.db.select<DbRow[]>('SELECT security_id,content_html,updated_at FROM security_notes WHERE security_id=$1',[securityId]); const x=rows[0]
    return x ? {securityId:String(x.security_id),contentHtml:String(x.content_html),updatedAt:String(x.updated_at)} : {securityId,contentHtml:'',updatedAt:''}
  }
  async saveNote(securityId:string,contentHtml:string) {
    const result={securityId,contentHtml,updatedAt:new Date().toISOString()}
    await this.db.execute('INSERT INTO security_notes (security_id,content_html,updated_at) VALUES ($1,$2,$3) ON CONFLICT(security_id) DO UPDATE SET content_html=excluded.content_html,updated_at=excluded.updated_at',[securityId,contentHtml,result.updatedAt]);await this.syncEditorImageReferences({contentType:'security-note',contentId:securityId,ownerType:'security',ownerId:securityId},contentHtml); return result
  }
  async listJournalEntries(securityId:string):Promise<SecurityJournalEntry[]> {
    const rows=await this.db.select<DbRow[]>('SELECT id,security_id,entry_date,content_html,created_at,updated_at FROM security_journal_entries WHERE security_id=$1 ORDER BY entry_date DESC,updated_at DESC',[securityId])
    return rows.map((row)=>({id:String(row.id),securityId:String(row.security_id),entryDate:String(row.entry_date),contentHtml:String(row.content_html),createdAt:String(row.created_at),updatedAt:String(row.updated_at)}))
  }
  async saveJournalEntry(input:JournalEntryInput):Promise<SecurityJournalEntry> {
    const entryDate=cleanJournalDate(input.entryDate)
    const id=input.id ?? uuid()
    const existing=input.id ? await this.db.select<DbRow[]>('SELECT security_id,created_at FROM security_journal_entries WHERE id=$1',[input.id]) : []
    if (existing[0] && String(existing[0].security_id)!==input.securityId) throw new Error('The selected journal entry does not belong to this security.')
    const duplicates=await this.db.select<DbRow[]>('SELECT id FROM security_journal_entries WHERE security_id=$1 AND entry_date=$2 AND id<>$3 LIMIT 1',[input.securityId,entryDate,id])
    if (duplicates.length) throw new Error('A journal entry already exists for this date.')
    const now=new Date().toISOString()
    const result={id,securityId:input.securityId,entryDate,contentHtml:input.contentHtml,createdAt:existing[0]?String(existing[0].created_at):now,updatedAt:now}
    try {
      await this.db.execute('INSERT INTO security_journal_entries (id,security_id,entry_date,content_html,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET entry_date=excluded.entry_date,content_html=excluded.content_html,updated_at=excluded.updated_at',[result.id,result.securityId,result.entryDate,result.contentHtml,result.createdAt,result.updatedAt])
    } catch { throw new Error('A journal entry already exists for this date.') }
    await this.syncEditorImageReferences({contentType:'security-journal',contentId:result.id,ownerType:'security',ownerId:result.securityId},result.contentHtml);return result
  }
  async deleteJournalEntry(id:string) { await this.db.execute('DELETE FROM security_journal_entries WHERE id=$1',[id]);await this.removeEditorImageReferences('security-journal',id) }
  async listSecurityDocuments(securityId:string):Promise<SecurityDocument[]> {
    const rows=await this.db.select<DbRow[]>('SELECT id,security_id,title,original_filename,storage_path,source,document_date,mime_type,file_size,sha256,created_at,updated_at FROM security_documents WHERE security_id=$1 ORDER BY CASE WHEN document_date=\'\' THEN 1 ELSE 0 END,document_date DESC,created_at DESC',[securityId])
    return rows.map(mapSecurityDocument)
  }
  async addSecurityDocument(input:SecurityDocumentInput):Promise<SecurityDocument> {
    const now=new Date().toISOString(),result:SecurityDocument={...input,title:cleanRequired(input.title,'a document title'),source:input.source.trim(),documentDate:cleanOptionalDate(input.documentDate),createdAt:now,updatedAt:now}
    try{await this.db.execute('INSERT INTO security_documents (id,security_id,title,original_filename,storage_path,source,document_date,mime_type,file_size,sha256,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[result.id,result.securityId,result.title,result.originalFilename,result.storagePath,result.source,result.documentDate,result.mimeType,result.fileSize,result.sha256,result.createdAt,result.updatedAt])}
    catch(reason){const message=reason instanceof Error?reason.message:String(reason);if(message.includes('security_documents.security_id, security_documents.sha256'))throw new Error('This PDF is already attached to this security.');throw reason}
    return result
  }
  async updateSecurityDocument(document:Pick<SecurityDocument,'id'|'title'|'source'|'documentDate'>) {
    await this.db.execute('UPDATE security_documents SET title=$1,source=$2,document_date=$3,updated_at=$4 WHERE id=$5',[cleanRequired(document.title,'a document title'),document.source.trim(),cleanOptionalDate(document.documentDate),new Date().toISOString(),document.id])
  }
  async deleteSecurityDocument(id:string) { await this.db.execute('DELETE FROM security_documents WHERE id=$1',[id]) }
  async listResearchTopicDocuments(topicId: string): Promise<ResearchTopicDocument[]> {
    const rows = await this.db.select<DbRow[]>('SELECT id,topic_id,title,original_filename,storage_path,source,document_date,mime_type,file_size,sha256,created_at,updated_at FROM research_topic_documents WHERE topic_id=$1 ORDER BY CASE WHEN document_date=\'\' THEN 1 ELSE 0 END,document_date DESC,created_at DESC', [topicId])
    return rows.map((row) => ({ id: String(row.id), topicId: String(row.topic_id), title: String(row.title), originalFilename: String(row.original_filename), storagePath: String(row.storage_path), source: String(row.source), documentDate: String(row.document_date), mimeType: String(row.mime_type), fileSize: Number(row.file_size), sha256: String(row.sha256), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }))
  }
  async addResearchTopicDocument(input: ResearchTopicDocumentInput): Promise<ResearchTopicDocument> {
    const now = new Date().toISOString()
    const result = { ...input, title: cleanRequired(input.title, 'a document title'), source: input.source.trim(), documentDate: cleanOptionalDate(input.documentDate), createdAt: now, updatedAt: now }
    try {
      await this.db.execute('INSERT INTO research_topic_documents (id,topic_id,title,original_filename,storage_path,source,document_date,mime_type,file_size,sha256,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [result.id,result.topicId,result.title,result.originalFilename,result.storagePath,result.source,result.documentDate,result.mimeType,result.fileSize,result.sha256,result.createdAt,result.updatedAt])
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason)
      if (message.includes('research_topic_documents.topic_id, research_topic_documents.sha256')) throw new Error('This PDF is already attached to this research topic.')
      throw reason
    }
    return result
  }
  async updateResearchTopicDocument(document: Pick<ResearchTopicDocument, 'id' | 'title' | 'source' | 'documentDate'>) {
    await this.db.execute('UPDATE research_topic_documents SET title=$1,source=$2,document_date=$3,updated_at=$4 WHERE id=$5', [cleanRequired(document.title, 'a document title'), document.source.trim(), cleanOptionalDate(document.documentDate), new Date().toISOString(), document.id])
  }
  async deleteResearchTopicDocument(id: string) { await this.db.execute('DELETE FROM research_topic_documents WHERE id=$1', [id]) }
  async getEditorImage(id:string) { const rows=await this.db.select<DbRow[]>('SELECT id,owner_type,owner_id,original_filename,storage_path,mime_type,file_size,sha256,orphaned_at,created_at,updated_at FROM editor_images WHERE id=$1',[id]);return rows[0]?mapEditorImage(rows[0]):undefined }
  async addEditorImage(input:EditorImageInput) { const now=new Date().toISOString(),result:EditorImage={...input,orphanedAt:now,createdAt:now,updatedAt:now};await this.db.execute('INSERT INTO editor_images (id,owner_type,owner_id,original_filename,storage_path,mime_type,file_size,sha256,orphaned_at,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[result.id,result.ownerType,result.ownerId,result.originalFilename,result.storagePath,result.mimeType,result.fileSize,result.sha256,result.orphanedAt,result.createdAt,result.updatedAt]);return result }
  async listOrphanedEditorImages(before:string) { const rows=await this.db.select<DbRow[]>('SELECT id,owner_type,owner_id,original_filename,storage_path,mime_type,file_size,sha256,orphaned_at,created_at,updated_at FROM editor_images WHERE orphaned_at IS NOT NULL AND orphaned_at<$1 ORDER BY orphaned_at',[before]);return rows.map(mapEditorImage) }
  async deleteEditorImage(id:string) { await this.db.execute('DELETE FROM editor_images WHERE id=$1',[id]) }
  async listSecurityLinkTemplates():Promise<SecurityLinkTemplate[]> {
    const rows=await this.db.select<DbRow[]>('SELECT id,link_text,url_pattern,sort_order,favicon_path FROM security_link_templates ORDER BY sort_order,id')
    return rows.map((row)=>({id:String(row.id),faviconPath:row.favicon_path?String(row.favicon_path):undefined,linkText:String(row.link_text),urlPattern:String(row.url_pattern),sortOrder:Number(row.sort_order)}))
  }
  async saveSecurityLinkTemplates(templates:SecurityLinkTemplate[]) {
    const cleaned=templates.map(cleanSecurityLinkTemplate)
    const existing=await this.listSecurityLinkTemplates()
    for (const template of cleaned) await this.db.execute('INSERT INTO security_link_templates (id,link_text,url_pattern,sort_order,favicon_path) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET link_text=excluded.link_text,url_pattern=excluded.url_pattern,sort_order=excluded.sort_order,favicon_path=excluded.favicon_path',[template.id,template.linkText,template.urlPattern,template.sortOrder,template.faviconPath??null])
    const retained=new Set(cleaned.map((template)=>template.id))
    for (const template of existing) if (!retained.has(template.id)) await this.db.execute('DELETE FROM security_link_templates WHERE id=$1',[template.id])
    return cleaned
  }
  async listResearchTopics():Promise<ResearchTopic[]> {
    const rows=await this.db.select<DbRow[]>('SELECT id,title,created_at,updated_at FROM research_topics ORDER BY updated_at DESC,lower(title),id')
    return rows.map((row)=>({id:String(row.id),title:String(row.title),createdAt:String(row.created_at),updatedAt:String(row.updated_at)}))
  }
  async addResearchTopic(value:string) {
    const now=new Date().toISOString(),result={id:uuid(),title:cleanRequired(value,'a topic title'),createdAt:now,updatedAt:now}
    try{await this.db.execute('INSERT INTO research_topics (id,title,created_at,updated_at) VALUES ($1,$2,$3,$4)',[result.id,result.title,result.createdAt,result.updatedAt])}
    catch{throw new Error('A research topic with this title already exists.')}
    return result
  }
  async updateResearchTopic(topic:Pick<ResearchTopic,'id'|'title'>) {
    try{await this.db.execute('UPDATE research_topics SET title=$1,updated_at=$2 WHERE id=$3',[cleanRequired(topic.title,'a topic title'),new Date().toISOString(),topic.id])}
    catch{throw new Error('A research topic with this title already exists.')}
  }
  async deleteResearchTopic(id:string) { await this.db.execute("DELETE FROM editor_images WHERE owner_type='topic' AND owner_id=$1",[id]);await this.db.execute('DELETE FROM research_topics WHERE id=$1',[id]) }
  async loadResearchTopicNote(topicId:string):Promise<ResearchTopicNote> {
    const rows=await this.db.select<DbRow[]>('SELECT topic_id,content_html,updated_at FROM research_topic_notes WHERE topic_id=$1',[topicId]),row=rows[0]
    return row?{topicId:String(row.topic_id),contentHtml:String(row.content_html),updatedAt:String(row.updated_at)}:{topicId,contentHtml:'',updatedAt:''}
  }
  async saveResearchTopicNote(topicId:string,contentHtml:string) {
    const result={topicId,contentHtml,updatedAt:new Date().toISOString()}
    await this.db.execute('INSERT INTO research_topic_notes (topic_id,content_html,updated_at) VALUES ($1,$2,$3) ON CONFLICT(topic_id) DO UPDATE SET content_html=excluded.content_html,updated_at=excluded.updated_at',[topicId,contentHtml,result.updatedAt])
    await this.syncEditorImageReferences({contentType:'topic-note',contentId:topicId,ownerType:'topic',ownerId:topicId},contentHtml);await this.db.execute('UPDATE research_topics SET updated_at=$1 WHERE id=$2',[result.updatedAt,topicId]);return result
  }
  async listResearchTopicJournalEntries(topicId:string):Promise<ResearchTopicJournalEntry[]> {
    const rows=await this.db.select<DbRow[]>('SELECT id,topic_id,entry_date,content_html,created_at,updated_at FROM research_topic_journal_entries WHERE topic_id=$1 ORDER BY entry_date DESC,updated_at DESC',[topicId])
    return rows.map((row)=>({id:String(row.id),topicId:String(row.topic_id),entryDate:String(row.entry_date),contentHtml:String(row.content_html),createdAt:String(row.created_at),updatedAt:String(row.updated_at)}))
  }
  async saveResearchTopicJournalEntry(input:TopicJournalEntryInput):Promise<ResearchTopicJournalEntry> {
    const entryDate=cleanJournalDate(input.entryDate),id=input.id??uuid()
    const existing=input.id?await this.db.select<DbRow[]>('SELECT topic_id,created_at FROM research_topic_journal_entries WHERE id=$1',[input.id]):[]
    if(existing[0]&&String(existing[0].topic_id)!==input.topicId)throw new Error('The selected journal entry does not belong to this research topic.')
    const duplicates=await this.db.select<DbRow[]>('SELECT id FROM research_topic_journal_entries WHERE topic_id=$1 AND entry_date=$2 AND id<>$3 LIMIT 1',[input.topicId,entryDate,id])
    if(duplicates.length)throw new Error('A journal entry already exists for this date.')
    const now=new Date().toISOString(),result={id,topicId:input.topicId,entryDate,contentHtml:input.contentHtml,createdAt:existing[0]?String(existing[0].created_at):now,updatedAt:now}
    try{await this.db.execute('INSERT INTO research_topic_journal_entries (id,topic_id,entry_date,content_html,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET entry_date=excluded.entry_date,content_html=excluded.content_html,updated_at=excluded.updated_at',[result.id,result.topicId,result.entryDate,result.contentHtml,result.createdAt,result.updatedAt])}
    catch{throw new Error('A journal entry already exists for this date.')}
    await this.syncEditorImageReferences({contentType:'topic-journal',contentId:result.id,ownerType:'topic',ownerId:result.topicId},result.contentHtml);await this.db.execute('UPDATE research_topics SET updated_at=$1 WHERE id=$2',[now,input.topicId]);return result
  }
  async deleteResearchTopicJournalEntry(id:string) {
    const rows=await this.db.select<Array<{topic_id:string}>>('SELECT topic_id FROM research_topic_journal_entries WHERE id=$1',[id])
    await this.db.execute('DELETE FROM research_topic_journal_entries WHERE id=$1',[id])
    await this.removeEditorImageReferences('topic-journal',id)
    if(rows[0])await this.db.execute('UPDATE research_topics SET updated_at=$1 WHERE id=$2',[new Date().toISOString(),rows[0].topic_id])
  }
  async listSecurityResearchTopics(securityId: string): Promise<SecurityResearchTopic[]> {
    const rows = await this.db.select<DbRow[]>(`WITH RECURSIVE matching_tags(id) AS (
      SELECT tag_id FROM security_tags WHERE security_id=$1
      UNION SELECT tags.parent_id FROM tags JOIN matching_tags ON tags.id=matching_tags.id WHERE tags.parent_id IS NOT NULL
    ) SELECT topic.id,topic.title,topic.created_at,topic.updated_at,
        EXISTS(SELECT 1 FROM research_topic_securities direct WHERE direct.topic_id=topic.id AND direct.security_id=$1) AS direct,
        rule.tag_id AS matching_tag_id
      FROM research_topics topic
      LEFT JOIN research_topic_tags rule ON rule.topic_id=topic.id AND rule.tag_id IN (SELECT id FROM matching_tags)
      WHERE rule.tag_id IS NOT NULL OR EXISTS(SELECT 1 FROM research_topic_securities direct WHERE direct.topic_id=topic.id AND direct.security_id=$1)
      ORDER BY lower(topic.title),topic.id,rule.tag_id`, [securityId])
    const topics = new Map<string, SecurityResearchTopic>()
    for (const row of rows) {
      const id = String(row.id)
      let topic = topics.get(id)
      if (!topic) {
        topic = { id, title: String(row.title), createdAt: String(row.created_at), updatedAt: String(row.updated_at), direct: Boolean(row.direct), matchingTagIds: [] }
        topics.set(id, topic)
      }
      if (row.matching_tag_id !== null) topic.matchingTagIds.push(String(row.matching_tag_id))
    }
    return [...topics.values()]
  }
  async getResearchTopicRelations(topicId:string) {
    const direct=await this.db.select<Array<{security_id:string}>>('SELECT security_id FROM research_topic_securities WHERE topic_id=$1 ORDER BY security_id',[topicId])
    const rules=await this.db.select<Array<{tag_id:string}>>('SELECT tag_id FROM research_topic_tags WHERE topic_id=$1 ORDER BY tag_id',[topicId])
    const rows=await this.db.select<DbRow[]>(`WITH RECURSIVE descendant_tags(id) AS (
      SELECT tag_id FROM research_topic_tags WHERE topic_id=$1
      UNION SELECT tags.id FROM tags JOIN descendant_tags ON tags.parent_id=descendant_tags.id
    ), relation_sources(security_id,direct,dynamic) AS (
      SELECT security_id,1,0 FROM research_topic_securities WHERE topic_id=$1
      UNION ALL SELECT security_tags.security_id,0,1 FROM security_tags JOIN descendant_tags ON descendant_tags.id=security_tags.tag_id
    ) SELECT s.id,s.name,s.symbol,s.alternative_id,s.currency,MAX(relation_sources.direct) direct,MAX(relation_sources.dynamic) dynamic
      FROM relation_sources JOIN securities s ON s.id=relation_sources.security_id
      GROUP BY s.id,s.name,s.symbol,s.alternative_id,s.currency ORDER BY lower(s.symbol),s.id`,[topicId])
    return{directSecurityIds:direct.map((item)=>item.security_id),tagIds:rules.map((item)=>item.tag_id),relatedSecurities:rows.map((row)=>({...mapSecurity(row),direct:Boolean(row.direct),dynamic:Boolean(row.dynamic)}))}
  }
  async setResearchTopicRelations(topicId:string,directSecurityIds:string[],tagIds:string[]) {
    await this.db.execute('DELETE FROM research_topic_securities WHERE topic_id=$1',[topicId])
    await this.db.execute('DELETE FROM research_topic_tags WHERE topic_id=$1',[topicId])
    for(const securityId of new Set(directSecurityIds))await this.db.execute('INSERT INTO research_topic_securities (topic_id,security_id) VALUES ($1,$2)',[topicId,securityId])
    for(const tagId of new Set(tagIds))await this.db.execute('INSERT INTO research_topic_tags (topic_id,tag_id) VALUES ($1,$2)',[topicId,tagId])
    await this.db.execute('UPDATE research_topics SET updated_at=$1 WHERE id=$2',[new Date().toISOString(),topicId])
  }
}
