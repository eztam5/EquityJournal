import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatFileSize, storeResearchTopicDocument, storeSecurityDocument } from './securityDocumentStorage'

const native=vi.hoisted(()=>({read:vi.fn(),invoke:vi.fn()}))
vi.mock('@tauri-apps/plugin-fs',()=>({readFile:native.read}))
vi.mock('@tauri-apps/api/core',()=>({invoke:native.invoke}))

describe('security document storage',()=>{
  beforeEach(()=>{
    Object.defineProperty(window,'__TAURI_INTERNALS__',{configurable:true,value:{}})
    const randomUUID=crypto.randomUUID.bind(crypto)
    vi.stubGlobal('crypto',{randomUUID,subtle:{digest:vi.fn().mockResolvedValue(new Uint8Array(32).buffer)}})
    native.read.mockResolvedValue(new TextEncoder().encode('%PDF-1.4\nResearch document'))
    native.invoke.mockImplementation(async(command:string,args:{topicId?:string;securityId?:string;documentId:string})=>`${command==='import_research_topic_document'?'topics':'securities'}/${args.topicId??args.securityId}/${args.documentId}.pdf`)
  })
  afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();Reflect.deleteProperty(window,'__TAURI_INTERNALS__')})
  it('formats document sizes compactly',()=>{
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2.0 KB')
    expect(formatFileSize(2_500_000)).toBe('2.4 MB')
  })
  it('imports PDFs with topic ownership through the native document command',async()=>{
    const result=await storeResearchTopicDocument('topic-1',{kind:'path',path:'/tmp/copper_outlook.pdf'})
    expect(result).toEqual(expect.objectContaining({topicId:'topic-1',title:'copper outlook',originalFilename:'copper_outlook.pdf',mimeType:'application/pdf',source:'',documentDate:''}))
    expect(result.storagePath).toBe(`topics/topic-1/${result.id}.pdf`)
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(native.invoke).toHaveBeenCalledWith('import_research_topic_document',{topicId:'topic-1',documentId:result.id,sourcePath:'/tmp/copper_outlook.pdf'})
  })
  it('preserves the security import command and security-specific paths',async()=>{
    const result=await storeSecurityDocument('security-1',{kind:'path',path:'/tmp/report.pdf'})
    expect(result.storagePath).toBe(`securities/security-1/${result.id}.pdf`)
    expect(native.invoke).toHaveBeenCalledWith('import_security_document',{securityId:'security-1',documentId:result.id,sourcePath:'/tmp/report.pdf'})
  })
  it('rejects invalid PDF contents before copying a topic attachment',async()=>{
    native.read.mockResolvedValue(new TextEncoder().encode('This is not a PDF'))
    await expect(storeResearchTopicDocument('topic-1',{kind:'path',path:'/tmp/report.pdf'})).rejects.toThrow('not a valid PDF document')
    expect(native.invoke).not.toHaveBeenCalled()
  })
})
