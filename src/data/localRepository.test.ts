import { beforeEach, describe, expect, it } from 'vitest'
import { LocalRepository } from './localRepository'
import { extractEditorImageIds, resolveSecurityLink } from './repository'

describe('LocalRepository',()=>{
  beforeEach(()=>localStorage.clear())
  it('persists securities and enforces case-insensitive symbols',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'aapl',currency:'usd',name:'Apple Inc.'})
    expect(security.symbol).toBe('AAPL')
    await expect(repository.addSecurity({symbol:'Aapl',currency:'USD',name:'Other'})).rejects.toThrow('already exists')
    const next=new LocalRepository();await next.initialize();expect(await next.listSecurities()).toEqual([security])
  })
  it('stores alternative IDs and resolves global security link templates',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'aapl',alternativeId:'US0378331005',currency:'usd',name:'Apple Inc.'})
    const templates=await repository.saveSecurityLinkTemplates([
      {id:'symbol-link',linkText:'Yahoo Finance',urlPattern:'https://finance.yahoo.com/quote/{SYMBOL}',sortOrder:0},
      {id:'id-link',linkText:'Identifier lookup',urlPattern:'https://example.com/security/{ALTERNATIVE_ID}',sortOrder:1},
    ])

    expect(security.alternativeId).toBe('US0378331005')
    expect(resolveSecurityLink(templates[0],security)).toBe('https://finance.yahoo.com/quote/AAPL')
    expect(resolveSecurityLink(templates[1],security)).toBe('https://example.com/security/US0378331005')
    expect(resolveSecurityLink(templates[1],{...security,alternativeId:''})).toBeNull()
    expect(await repository.listSecurityLinkTemplates()).toEqual(templates)
    await expect(repository.saveSecurityLinkTemplates([{id:'bad',linkText:'Bad',urlPattern:'javascript:{SYMBOL}',sortOrder:0}])).rejects.toThrow('HTTP or HTTPS')
  })
  it('deletes a watchlist and its memberships without deleting securities',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'NESN',currency:'CHF',name:'Nestlé'})
    const watchlist=await repository.addWatchlist('Swiss shares')
    await repository.setWatchlistSecurity(watchlist.id,security.id,true)

    await repository.deleteWatchlist(watchlist.id)

    expect(await repository.listWatchlists()).toEqual([])
    expect(await repository.listSecurities(watchlist.id)).toEqual([])
    expect(await repository.listSecurities()).toEqual([security])
  })
  it('renames a watchlist while preserving its memberships',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'NESN',currency:'CHF',name:'Nestlé'})
    const watchlist=await repository.addWatchlist('Swiss shares')
    await repository.setWatchlistSecurity(watchlist.id,security.id,true)

    await repository.updateWatchlist({...watchlist,name:'Quality shares'})

    expect(await repository.listWatchlists()).toEqual([{...watchlist,name:'Quality shares'}])
    expect(await repository.listSecurities(watchlist.id)).toEqual([security])
  })
  it('persists a custom watchlist order',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const first=await repository.addWatchlist('First')
    const second=await repository.addWatchlist('Second')
    const third=await repository.addWatchlist('Third')

    await repository.moveWatchlist(third.id,-1)
    await repository.moveWatchlist(first.id,1)

    expect((await repository.listWatchlists()).map((watchlist)=>watchlist.id)).toEqual([third.id,first.id,second.id])
  })
  it('updates a taxonomy while preserving its order',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const taxonomy=await repository.addTaxonomy({name:'Industry',description:'Original description',color:'#4F7CAC'})
    await repository.addTaxonomy({name:'Region',description:'',color:'#2E8B78'})

    await repository.updateTaxonomy({id:taxonomy.id,name:'Sectors',description:'Business sectors',color:'#c25555'})

    expect((await repository.listTaxonomies())[0]).toEqual({...taxonomy,name:'Sectors',description:'Business sectors',color:'#C25555'})
    await expect(repository.updateTaxonomy({id:taxonomy.id,name:'Region',description:'',color:'#C25555'})).rejects.toThrow('already exists')
  })
  it('creates nested tags and rejects deleting a parent with children',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const taxonomy=await repository.addTaxonomy({name:'Risks',description:'',color:'#C25555'})
    const parent=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Financial',description:'',color:taxonomy.color})
    await repository.addTag({taxonomyId:taxonomy.id,parentId:parent.id,name:'Leverage',description:'',color:taxonomy.color})
    await expect(repository.deleteTag(taxonomy.id,parent.id)).rejects.toThrow('child tags first')
  })
  it('stores classifications and rich-text notes per security',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'MSFT',currency:'USD',name:'Microsoft'})
    const taxonomy=await repository.addTaxonomy({name:'Thesis',description:'',color:'#4F7CAC'})
    const tag=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Moat',description:'',color:taxonomy.color})
    await repository.setAssignedTags(security.id,[tag.id]);expect(await repository.assignedTagIds(security.id)).toEqual([tag.id])
    expect(await repository.listTaggedSecurities(taxonomy.id)).toEqual([{...security,tagId:tag.id}])
    await repository.saveNote(security.id,'<h1>Thesis</h1>');expect((await repository.loadNote(security.id)).contentHtml).toBe('<h1>Thesis</h1>')
  })
  it('stores dated journal entries newest-first and enforces one entry per date',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'BRK.B',currency:'USD',name:'Berkshire Hathaway'})
    const older=await repository.saveJournalEntry({securityId:security.id,entryDate:'2026-03-01',contentHtml:'<p>Annual report</p>'})
    const newer=await repository.saveJournalEntry({securityId:security.id,entryDate:'2026-08-18',contentHtml:'<p>Quarterly report</p>'})

    expect((await repository.listJournalEntries(security.id)).map((entry)=>entry.id)).toEqual([newer.id,older.id])
    await expect(repository.saveJournalEntry({securityId:security.id,entryDate:newer.entryDate,contentHtml:'Duplicate'})).rejects.toThrow('already exists')

    const updated=await repository.saveJournalEntry({...older,entryDate:'2026-04-01',contentHtml:'<p>Updated view</p>'})
    expect(updated.createdAt).toBe(older.createdAt)
    expect((await repository.listJournalEntries(security.id)).find((entry)=>entry.id===older.id)?.contentHtml).toBe('<p>Updated view</p>')

    await repository.deleteJournalEntry(newer.id)
    expect((await repository.listJournalEntries(security.id)).map((entry)=>entry.id)).toEqual([older.id])
    await repository.deleteSecurity(security.id)
    expect(await repository.listJournalEntries(security.id)).toEqual([])
  })
  it('stores, edits, de-duplicates, and deletes security document metadata',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'ROG',currency:'CHF',name:'Roche'})
    const document=await repository.addSecurityDocument({id:'document-1',securityId:security.id,title:'  Q2 research  ',originalFilename:'q2.pdf',storagePath:`attachments/securities/${security.id}/document-1.pdf`,source:'  UBS  ',documentDate:'2026-08-01',mimeType:'application/pdf',fileSize:2048,sha256:'abc123'})

    expect(document).toEqual(expect.objectContaining({title:'Q2 research',source:'UBS',documentDate:'2026-08-01'}))
    await expect(repository.addSecurityDocument({...document,id:'document-2',storagePath:`attachments/securities/${security.id}/document-2.pdf`})).rejects.toThrow('already attached')
    await repository.updateSecurityDocument({id:document.id,title:'Updated research',source:'Bank research',documentDate:''})
    expect(await repository.listSecurityDocuments(security.id)).toEqual([expect.objectContaining({title:'Updated research',source:'Bank research',documentDate:''})])

    await repository.deleteSecurity(security.id)
    expect(await repository.listSecurityDocuments(security.id)).toEqual([])
  })
  it('reconciles editor image references and delays orphan cleanup',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'ROG',currency:'CHF',name:'Roche'})
    const image=await repository.addEditorImage({id:'image-1',ownerType:'security',ownerId:security.id,originalFilename:'chart.png',storagePath:`securities/${security.id}/images/image-1.png`,mimeType:'image/png',fileSize:128,sha256:'hash'})
    const future=new Date(Date.now()+1000).toISOString(),html=`<p>Chart</p><img data-equity-journal-image-id="${image.id}" alt="Chart">`

    expect((await repository.listOrphanedEditorImages(future)).map((item)=>item.id)).toEqual([image.id])
    await repository.saveNote(security.id,html)
    expect(await repository.listOrphanedEditorImages(future)).toEqual([])

    const journal=await repository.saveJournalEntry({id:'journal-1',securityId:security.id,entryDate:'2026-08-20',contentHtml:html})
    await repository.saveNote(security.id,'<p>No image</p>')
    expect(await repository.listOrphanedEditorImages(future)).toEqual([])

    await repository.deleteJournalEntry(journal.id)
    expect((await repository.listOrphanedEditorImages(future)).map((item)=>item.id)).toEqual([image.id])
    await repository.saveNote(security.id,html)
    expect(await repository.listOrphanedEditorImages(future)).toEqual([])
  })
  it('stores topic documents independently, rejects duplicates per topic, and deletes them with their owner',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const first=await repository.addResearchTopic('Copper demand')
    const second=await repository.addResearchTopic('Energy transition')
    const security=await repository.addSecurity({symbol:'FCX',name:'Freeport-McMoRan',currency:'USD'})
    const input={id:'topic-doc-1',topicId:first.id,title:'  Copper outlook  ',originalFilename:'copper.pdf',storagePath:`topics/${first.id}/topic-doc-1.pdf`,source:'  UBS  ',documentDate:'2026-08-01',mimeType:'application/pdf',fileSize:2048,sha256:'shared-hash'}
    const document=await repository.addResearchTopicDocument(input)
    expect(document).toEqual(expect.objectContaining({title:'Copper outlook',source:'UBS',documentDate:'2026-08-01'}))
    await expect(repository.addResearchTopicDocument({...input,id:'duplicate',storagePath:`topics/${first.id}/duplicate.pdf`})).rejects.toThrow('already attached to this research topic')
    await repository.addResearchTopicDocument({...input,id:'topic-doc-2',topicId:second.id,storagePath:`topics/${second.id}/topic-doc-2.pdf`})
    await repository.addSecurityDocument({...input,id:'security-doc',securityId:security.id,storagePath:`securities/${security.id}/security-doc.pdf`})
    await repository.updateResearchTopicDocument({id:document.id,title:'Updated copper research',source:'Bank research',documentDate:''})
    await expect(repository.updateResearchTopicDocument({id:document.id,title:'Invalid date',source:'',documentDate:'2026-02-30'})).rejects.toThrow('valid journal date')
    const restored=new LocalRepository();await restored.initialize()
    expect(await restored.listResearchTopicDocuments(first.id)).toEqual([expect.objectContaining({title:'Updated copper research',source:'Bank research',documentDate:''})])
    await restored.deleteResearchTopic(first.id)
    expect(await restored.listResearchTopicDocuments(first.id)).toEqual([])
    expect(await restored.listResearchTopicDocuments(second.id)).toHaveLength(1)
    expect(await restored.listSecurityDocuments(security.id)).toHaveLength(1)
    await expect(restored.addResearchTopicDocument({...input,id:'orphan'})).rejects.toThrow('topic no longer exists')
    await restored.deleteResearchTopicDocument('topic-doc-2')
    expect(await restored.listResearchTopicDocuments(second.id)).toEqual([])
  })
  it('extracts unique managed image IDs from persisted HTML',()=>{
    expect(extractEditorImageIds(`<img data-equity-journal-image-id="first"><img data-equity-journal-image-id='second'><img data-equity-journal-image-id="first">`)).toEqual(['first','second'])
  })
  it('moves a security between tags without changing its other assignments',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'ASML',currency:'EUR',name:'ASML'})
    const taxonomy=await repository.addTaxonomy({name:'Industry',description:'',color:'#4F7CAC'})
    const source=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Technology',description:'',color:taxonomy.color})
    const target=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Semiconductors',description:'',color:taxonomy.color})
    const retained=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Europe',description:'',color:taxonomy.color})
    await repository.setAssignedTags(security.id,[source.id,retained.id])

    await repository.moveSecurityTag(security.id,source.id,target.id)

    expect(new Set(await repository.assignedTagIds(security.id))).toEqual(new Set([target.id,retained.id]))
  })
  it('copies a security to another tag while retaining its source assignment',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'ASML',currency:'EUR',name:'ASML'})
    const taxonomy=await repository.addTaxonomy({name:'Industry',description:'',color:'#4F7CAC'})
    const source=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Technology',description:'',color:taxonomy.color})
    const target=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Semiconductors',description:'',color:taxonomy.color})
    await repository.setAssignedTags(security.id,[source.id])

    await repository.copySecurityTag(security.id,target.id)

    expect(new Set(await repository.assignedTagIds(security.id))).toEqual(new Set([source.id,target.id]))

    await repository.removeSecurityTag(security.id,source.id)

    expect(await repository.assignedTagIds(security.id)).toEqual([target.id])
  })
  it('deletes a taxonomy with its nested tags and assignments',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'NVDA',currency:'USD',name:'NVIDIA'})
    const taxonomy=await repository.addTaxonomy({name:'Quality',description:'',color:'#2E8B78'})
    const parent=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Management',description:'',color:taxonomy.color})
    const child=await repository.addTag({taxonomyId:taxonomy.id,parentId:parent.id,name:'Execution',description:'',color:taxonomy.color})
    await repository.setAssignedTags(security.id,[parent.id,child.id])

    await repository.deleteTaxonomy(taxonomy.id)

    expect(await repository.listTaxonomies()).toEqual([])
    expect(await repository.listTags(taxonomy.id)).toEqual([])
    expect(await repository.assignedTagIds(security.id)).toEqual([])
  })
  it('reparents and reorders tags while preventing cycles',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const taxonomy=await repository.addTaxonomy({name:'Industry',description:'',color:'#4F7CAC'})
    const a=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'A',description:'',color:taxonomy.color})
    const b=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'B',description:'',color:taxonomy.color})
    const c=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'C',description:'',color:taxonomy.color})
    const child=await repository.addTag({taxonomyId:taxonomy.id,parentId:a.id,name:'Child',description:'',color:taxonomy.color})

    await repository.moveTag(c.id,null,0)
    let tags=await repository.listTags(taxonomy.id)
    expect(tags.filter((tag)=>tag.parentId===null).toSorted((left,right)=>left.sortOrder-right.sortOrder).map((tag)=>tag.id)).toEqual([c.id,a.id,b.id])

    await repository.moveTag(b.id,a.id,0)
    tags=await repository.listTags(taxonomy.id)
    expect(tags.filter((tag)=>tag.parentId===a.id).toSorted((left,right)=>left.sortOrder-right.sortOrder).map((tag)=>tag.id)).toEqual([b.id,child.id])

    await repository.moveTag(b.id,null,1)
    tags=await repository.listTags(taxonomy.id)
    expect(tags.filter((tag)=>tag.parentId===null).toSorted((left,right)=>left.sortOrder-right.sortOrder).map((tag)=>tag.id)).toEqual([c.id,b.id,a.id])
    await expect(repository.moveTag(a.id,child.id,0)).rejects.toThrow('descendants')
  })
  it('combines direct topic securities with dynamic tag descendants',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const taxonomy=await repository.addTaxonomy({name:'Industry',description:'',color:'#4F7CAC'})
    const software=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Software',description:'',color:taxonomy.color})
    const vms=await repository.addTag({taxonomyId:taxonomy.id,parentId:software.id,name:'VMS',description:'',color:taxonomy.color})
    const apple=await repository.addSecurity({symbol:'AAPL',currency:'USD',name:'Apple'})
    const constellation=await repository.addSecurity({symbol:'CSU',currency:'CAD',name:'Constellation Software'})
    await repository.setAssignedTags(constellation.id,[vms.id])
    const topic=await repository.addResearchTopic('Serial acquirers in VMS')
    await repository.setResearchTopicRelations(topic.id,[apple.id,constellation.id],[software.id])

    let relations=await repository.getResearchTopicRelations(topic.id)
    expect(relations.relatedSecurities).toEqual([
      expect.objectContaining({id:apple.id,direct:true,dynamic:false}),
      expect.objectContaining({id:constellation.id,direct:true,dynamic:true}),
    ])

    const topicus=await repository.addSecurity({symbol:'TOI',currency:'CAD',name:'Topicus'})
    await repository.setAssignedTags(topicus.id,[vms.id])
    relations=await repository.getResearchTopicRelations(topic.id)
    expect(relations.relatedSecurities.map((security)=>security.id)).toEqual([apple.id,constellation.id,topicus.id])
  })
  it('stores topic theses and journals and deletes them with the topic',async()=>{
    const repository=new LocalRepository();await repository.initialize();const topic=await repository.addResearchTopic('Pricing power')
    await repository.saveResearchTopicNote(topic.id,'<p>Current topic thesis</p>')
    const entry=await repository.saveResearchTopicJournalEntry({topicId:topic.id,entryDate:'2026-08-19',contentHtml:'<p>New evidence</p>'})

    expect((await repository.loadResearchTopicNote(topic.id)).contentHtml).toBe('<p>Current topic thesis</p>')
    expect(await repository.listResearchTopicJournalEntries(topic.id)).toEqual([entry])

    await repository.deleteResearchTopic(topic.id)
    expect(await repository.listResearchTopics()).toEqual([])
    expect((await repository.loadResearchTopicNote(topic.id)).contentHtml).toBe('')
    expect(await repository.listResearchTopicJournalEntries(topic.id)).toEqual([])
  })
  it('looks up each related topic once and reports the classification rules matching a security',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const taxonomy=await repository.addTaxonomy({name:'Industry',description:'',color:'#4F7CAC'})
    const software=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Software',description:'',color:taxonomy.color})
    const vms=await repository.addTag({taxonomyId:taxonomy.id,parentId:software.id,name:'VMS',description:'',color:taxonomy.color})
    const unrelated=await repository.addTag({taxonomyId:taxonomy.id,parentId:null,name:'Hardware',description:'',color:taxonomy.color})
    const security=await repository.addSecurity({symbol:'CSU',currency:'CAD',name:'Constellation Software'})
    await repository.setAssignedTags(security.id,[vms.id,software.id])
    const direct=await repository.addResearchTopic('A direct topic')
    const inherited=await repository.addResearchTopic('B inherited topic')
    const both=await repository.addResearchTopic('C combined topic')
    const excluded=await repository.addResearchTopic('Unrelated topic')
    await repository.setResearchTopicRelations(direct.id,[security.id],[])
    await repository.setResearchTopicRelations(inherited.id,[],[software.id])
    await repository.setResearchTopicRelations(both.id,[security.id],[software.id,vms.id])
    await repository.setResearchTopicRelations(excluded.id,[],[unrelated.id])

    expect(await repository.listSecurityResearchTopics(security.id)).toEqual([
      expect.objectContaining({id:direct.id,direct:true,matchingTagIds:[]}),
      expect.objectContaining({id:inherited.id,direct:false,matchingTagIds:[software.id]}),
      expect.objectContaining({id:both.id,direct:true,matchingTagIds:[software.id,vms.id].sort()}),
    ])
    expect(await repository.listSecurityResearchTopics('missing-security')).toEqual([])

    await repository.setAssignedTags(security.id,[])
    expect(await repository.listSecurityResearchTopics(security.id)).toEqual([
      expect.objectContaining({id:direct.id,direct:true,matchingTagIds:[]}),
      expect.objectContaining({id:both.id,direct:true,matchingTagIds:[]}),
    ])
    await repository.setAssignedTags(security.id,[software.id])
    await repository.setResearchTopicRelations(inherited.id,[],[vms.id])
    expect((await repository.listSecurityResearchTopics(security.id)).map((topic)=>topic.id)).not.toContain(inherited.id)
  })
  it('persists prices and invalidates them when the Yahoo symbol changes',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const security=await repository.addSecurity({symbol:'AAPL',currency:'USD',name:'Apple'})
    await repository.saveSecurityPrices(security.id,'AAPL','USD',[{priceDate:'2026-09-16',close:230,adjustedClose:229.5},{priceDate:'2026-09-17',close:232,adjustedClose:231.5}])

    expect(await repository.listSecurityPrices(security.id)).toEqual([
      expect.objectContaining({priceDate:'2026-09-16',sourceSymbol:'AAPL',adjustedClose:229.5}),
      expect.objectContaining({priceDate:'2026-09-17',sourceSymbol:'AAPL',adjustedClose:231.5}),
    ])

    await repository.updateSecurity({...security,symbol:'AAPL.SW'})
    expect(await repository.listSecurityPrices(security.id)).toEqual([])
  })
})
