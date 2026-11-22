import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProvider } from '../app/AppContext'
import { LocalRepository } from '../data/localRepository'
import type { ResearchTopicDocumentInput } from '../data/repository'
import { ResearchTopicDetailView } from './ResearchTopicDetailView'

const files=vi.hoisted(()=>({pick:vi.fn(),storeTopic:vi.fn(),storeSecurity:vi.fn(),open:vi.fn(),reveal:vi.fn(),remove:vi.fn()}))
const native=vi.hoisted(()=>({listen:vi.fn(),stop:vi.fn()}))
vi.mock('../utils/securityDocumentStorage',async(importOriginal)=>({
  ...await importOriginal<typeof import('../utils/securityDocumentStorage')>(),
  pickPdfSources:files.pick,storeResearchTopicDocument:files.storeTopic,storeSecurityDocument:files.storeSecurity,
  openSecurityDocument:files.open,revealSecurityDocument:files.reveal,removeSecurityDocument:files.remove,
}))
vi.mock('@tauri-apps/api/webview',()=>({getCurrentWebview:()=>({onDragDropEvent:native.listen})}))

function documentInput(topicId:string,id:string,title='Copper outlook'):ResearchTopicDocumentInput {
  return{id,topicId,title,originalFilename:`${id}.pdf`,storagePath:`topics/${topicId}/${id}.pdf`,source:'UBS',documentDate:'2026-08-01',mimeType:'application/pdf',fileSize:2048,sha256:id}
}

describe('Research topic documents',()=>{
  beforeEach(()=>{
    files.pick.mockResolvedValue([]);files.open.mockResolvedValue(undefined);files.reveal.mockResolvedValue(true);files.remove.mockResolvedValue(undefined)
    native.listen.mockResolvedValue(native.stop)
  })
  afterEach(()=>{cleanup();localStorage.clear();vi.resetAllMocks();Reflect.deleteProperty(window,'__TAURI_INTERNALS__')})

  it('uses the securities document table, search and metadata dialog, with topic-specific counts and records',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const first=await repository.addResearchTopic('Copper demand')
    const second=await repository.addResearchTopic('Energy transition')
    await repository.addResearchTopicDocument(documentInput(first.id,'copper'))
    await repository.addResearchTopicDocument({...documentInput(first.id,'update','Quarterly update'),source:'ZKB'})
    await repository.addResearchTopicDocument(documentInput(second.id,'energy','Energy report'))
    const view=render(<AppProvider repository={repository}><ResearchTopicDetailView id={first.id}/></AppProvider>)
    fireEvent.click(await screen.findByRole('tab',{name:'Documents (2)'}))
    expect(await screen.findByText('Copper outlook')).toBeInTheDocument()
    expect(screen.getByText('Quarterly update')).toBeInTheDocument()
    expect(screen.queryByText('Energy report')).not.toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((item)=>item.textContent)).toEqual(['Title','Source','Report date','Size','Added',''])
    fireEvent.change(screen.getByRole('searchbox',{name:'Search documents'}),{target:{value:'UBS'}})
    expect(screen.getByText('Copper outlook')).toBeInTheDocument()
    expect(screen.queryByText('Quarterly update')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'Edit Copper outlook'}))
    const dialog=screen.getByRole('dialog',{name:'Edit document details'})
    fireEvent.change(within(dialog).getByLabelText('Title'),{target:{value:'Updated copper thesis'}})
    fireEvent.change(within(dialog).getByLabelText(/^Source/),{target:{value:'UBS Research'}})
    fireEvent.change(within(dialog).getByLabelText(/^Report date/),{target:{value:'2026-09-01'}})
    fireEvent.click(within(dialog).getByRole('button',{name:'Save'}))
    expect(await screen.findByText('Updated copper thesis')).toBeInTheDocument()
    expect((await repository.listResearchTopicDocuments(first.id)).find((item)=>item.id==='copper')).toEqual(expect.objectContaining({title:'Updated copper thesis',source:'UBS Research',documentDate:'2026-09-01'}))
    view.rerender(<AppProvider repository={repository}><ResearchTopicDetailView id={second.id}/></AppProvider>)
    expect(await screen.findByText('Energy report')).toBeInTheDocument()
    expect(screen.getByRole('tab',{name:'Documents (1)'})).toHaveAttribute('aria-selected','true')
    expect(screen.queryByText('Updated copper thesis')).not.toBeInTheDocument()
  })

  it('attaches picked PDFs and removes only the rejected copy when a duplicate is imported',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const topic=await repository.addResearchTopic('Copper demand')
    const source={kind:'file',file:new File(['%PDF-1.4'],'copper.pdf',{type:'application/pdf'})}
    files.pick.mockResolvedValue([source])
    const original=documentInput(topic.id,'original')
    files.storeTopic.mockResolvedValueOnce(original).mockResolvedValueOnce({...original,id:'duplicate',storagePath:`topics/${topic.id}/duplicate.pdf`})
    render(<AppProvider repository={repository}><ResearchTopicDetailView id={topic.id}/></AppProvider>)
    fireEvent.click(await screen.findByRole('tab',{name:'Documents (0)'}))
    fireEvent.click(screen.getByRole('button',{name:'Add PDFs'}))
    expect(await screen.findByText('Copper outlook')).toBeInTheDocument()
    expect(screen.getByRole('tab',{name:'Documents (1)'})).toBeInTheDocument()
    expect(files.storeTopic).toHaveBeenCalledWith(topic.id,source)
    expect(files.storeSecurity).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button',{name:'Add PDFs'}))
    expect(await screen.findByText('This PDF is already attached to this research topic.')).toBeInTheDocument()
    expect(files.remove).toHaveBeenCalledExactlyOnceWith(`topics/${topic.id}/duplicate.pdf`)
    expect(await repository.listResearchTopicDocuments(topic.id)).toEqual([expect.objectContaining({id:'original'})])
    expect(screen.getByRole('tab',{name:'Documents (1)'})).toBeInTheDocument()
  })

  it('accepts dropped files, imports valid PDFs and reports rejected files',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const topic=await repository.addResearchTopic('Copper demand')
    const pdf=new File(['%PDF-1.4'],'report.pdf',{type:'application/pdf'})
    const invalid=new File(['hello'],'notes.txt',{type:'text/plain'})
    files.storeTopic.mockResolvedValueOnce(documentInput(topic.id,'drop')).mockRejectedValueOnce(new Error('“notes.txt” is not a valid PDF document.'))
    render(<AppProvider repository={repository}><ResearchTopicDetailView id={topic.id}/></AppProvider>)
    fireEvent.click(await screen.findByRole('tab',{name:'Documents (0)'}))
    fireEvent.drop(document.querySelector('.documents-drop-zone')!,{dataTransfer:{files:[pdf,invalid]}})
    expect(await screen.findByText('1 document attached. “notes.txt” is not a valid PDF document.')).toBeInTheDocument()
    expect(screen.getByRole('tab',{name:'Documents (1)'})).toBeInTheDocument()
    expect(files.storeTopic).toHaveBeenCalledWith(topic.id,{kind:'file',file:pdf})
  })

  it('opens attachments and deletes their managed copy and metadata',async()=>{
    const repository=new LocalRepository();await repository.initialize()
    const topic=await repository.addResearchTopic('Copper demand')
    const input=documentInput(topic.id,'delete')
    await repository.addResearchTopicDocument(input)
    render(<AppProvider repository={repository}><ResearchTopicDetailView id={topic.id}/></AppProvider>)
    fireEvent.click(await screen.findByRole('tab',{name:'Documents (1)'}))
    fireEvent.click(await screen.findByRole('button',{name:'Open Copper outlook'}))
    expect(files.open).toHaveBeenCalledWith(input.storagePath)
    fireEvent.click(screen.getByRole('button',{name:'Delete Copper outlook'}))
    fireEvent.click(within(screen.getByRole('dialog',{name:'Delete document'})).getByRole('button',{name:'Delete'}))
    expect(await screen.findByRole('tab',{name:'Documents (0)'})).toBeInTheDocument()
    expect(files.remove).toHaveBeenCalledWith(input.storagePath)
    expect(await repository.listResearchTopicDocuments(topic.id)).toEqual([])
    expect(screen.queryByText('Copper outlook')).not.toBeInTheDocument()
  })

  it('handles native PDF drops and reveals topic files through the same desktop actions',async()=>{
    Object.defineProperty(window,'__TAURI_INTERNALS__',{configurable:true,value:{}})
    const repository=new LocalRepository();await repository.initialize()
    const topic=await repository.addResearchTopic('Copper demand')
    const input=documentInput(topic.id,'native')
    files.storeTopic.mockResolvedValue(input)
    const view=render(<AppProvider repository={repository}><ResearchTopicDetailView id={topic.id}/></AppProvider>)
    fireEvent.click(await screen.findByRole('tab',{name:'Documents (0)'}))
    await waitFor(()=>expect(native.listen).toHaveBeenCalled())
    await act(async()=>{native.listen.mock.calls[0][0]({payload:{type:'drop',paths:['/tmp/research.pdf','/tmp/ignore.txt']}})})
    expect(await screen.findByText('Copper outlook')).toBeInTheDocument()
    expect(files.storeTopic).toHaveBeenCalledExactlyOnceWith(topic.id,{kind:'path',path:'/tmp/research.pdf'})
    fireEvent.click(screen.getByRole('button',{name:'Reveal Copper outlook'}))
    expect(files.reveal).toHaveBeenCalledWith(input.storagePath)
    view.unmount()
    expect(native.stop).toHaveBeenCalled()
  })
})
