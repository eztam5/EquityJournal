import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react'
import { Button, Callout, Icon, InputGroup, Menu, MenuItem, PopoverNext, Tree, type TreeNodeInfo } from '@blueprintjs/core'
import { useApp } from '../app/AppContext'
import type { Tag, TaggedSecurity } from '../domain/types'
import { usePortfolioSecurity } from '../modules/portfolio/PortfolioSecurityContext'
import { ConfirmDialog, TagForm, TaxonomyForm } from './Forms'
import { showTaxonomySecurityMenu, showTaxonomyTagMenu } from './taxonomyContextMenus'
import { buildTaxonomyTreeModel, filterTaxonomyTreeModel, resolveTagDrop, type TaxonomyTreeModelNode } from './taxonomyTreeModel'
import { useTaxonomyDragAndDrop, type TaxonomyDropOperation } from './useTaxonomyDragAndDrop'
import { formatSecurityLabel } from '../utils/securityLabels'
import { PageHeader, PageToolbarIconBar, PageToolbarIconButton } from './PageHeader'
import { notifyTaxonomyTreeChanged, TAXONOMY_TREE_CHANGED_EVENT } from '../utils/taxonomyTreeChanges'
import { copyHtmlTableToClipboard, copyTextToClipboard, csvFileName, exportTableAsCsv, exportTableAsHtml, saveCsvExport, type ExportTable } from '../utils/tableExport'
import { TaxonomyMarker } from './TaxonomyMarker'

export function TaxonomyView({ id }: { id: string }) {
  const app = useApp()
  const portfolio = usePortfolioSecurity()
  const taxonomy = app.taxonomies.find((item) => item.id === id)
  const [tags, setTags] = useState<Tag[]>([])
  const [taggedSecurities, setTaggedSecurities] = useState<TaggedSecurity[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['root']))
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<{ parent?: Tag; tag?: Tag } | null>(null)
  const [editingTaxonomy, setEditingTaxonomy] = useState(false)
  const [deleting, setDeleting] = useState<Tag>()
  const [exportStatus,setExportStatus]=useState('')
  const [interactionError, setInteractionError] = useState('')

  const load = useCallback(async () => {
    const [nextTags, nextSecurities] = await Promise.all([
      app.repository.listTags(id),
      app.repository.listTaggedSecurities(id),
    ])
    setTags(nextTags)
    setTaggedSecurities(nextSecurities)
  }, [app.repository, id])

  useEffect(() => {
    const reload = () => {
      void load().catch((reason) => setInteractionError(reason instanceof Error ? reason.message : String(reason)))
    }
    const onTreeChange = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) reload()
    }
    reload()
    window.addEventListener(TAXONOMY_TREE_CHANGED_EVENT, onTreeChange)
    return () => window.removeEventListener(TAXONOMY_TREE_CHANGED_EVENT, onTreeChange)
  }, [id, load])
  useEffect(() => { setSearch('') }, [id])

  const handleDrop = useCallback(async (operation: TaxonomyDropOperation) => {
    setInteractionError('')
    try {
      if (operation.kind === 'security') {
        if (operation.copy) await app.repository.copySecurityTag(operation.securityId, operation.toTagId)
        else await app.repository.moveSecurityTag(operation.securityId, operation.fromTagId, operation.toTagId)
        setExpanded((current) => new Set(current).add(operation.toTagId))
      } else {
        const destination = resolveTagDrop(tags, operation.tagId, operation.targetTagId, operation.position)
        if (!destination) return
        await app.repository.moveTag(operation.tagId, destination.parentId, destination.index)
        setExpanded((current) => {
          const next = new Set(current)
          next.add('root')
          if (destination.parentId) next.add(destination.parentId)
          return next
        })
      }
      notifyTaxonomyTreeChanged(id)
    } catch (reason) {
      setInteractionError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [app.repository, id, tags])

  const canDrop = useCallback((operation: TaxonomyDropOperation) => operation.kind === 'security'
    ? operation.fromTagId !== operation.toTagId
    : Boolean(resolveTagDrop(tags, operation.tagId, operation.targetTagId, operation.position)), [tags])
  const drag = useTaxonomyDragAndDrop({ onDrop: handleDrop, canDrop })
  const fullModel=useMemo(()=>buildTaxonomyTreeModel(tags,taggedSecurities),[tags,taggedSecurities])
  const model = useMemo(() => filterTaxonomyTreeModel(fullModel, search), [fullModel,search])
  const searching = search.trim().length > 0
  const expandableIds=useMemo(()=>{const ids:string[]=[];const visit=(nodes:TaxonomyTreeModelNode[])=>nodes.forEach((node)=>{if(node.kind==='tag'&&node.children.length){ids.push(node.id);visit(node.children)}});if(fullModel.length)ids.push('root');visit(fullModel);return ids},[fullModel])
  const canExpandAll=!searching&&expandableIds.some((nodeId)=>!expanded.has(nodeId))
  const canCollapseAll=!searching&&expandableIds.some((nodeId)=>expanded.has(nodeId))

  if (!taxonomy) return <main className="content page"><div className="empty-state">Taxonomy not found.</div></main>

  const tableForExport:ExportTable={headers:['Type','Classification','Symbol','Alternative ID','Company','Currency','Description'],rows:[]}
  const exportNodes=(nodes:TaxonomyTreeModelNode[],parents:string[])=>{
    for(const node of nodes){
      if(node.kind==='tag'){
        const path=[...parents,node.tag.name]
        tableForExport.rows.push(['Tag',path.join(' / '),'','','','',node.tag.description].map((text)=>({text})))
        exportNodes(node.children,path)
      }else{
        const security=node.security
        tableForExport.rows.push(['Security',parents.join(' / '),security.symbol,security.alternativeId,security.name,security.currency,''].map((text)=>({text})))
      }
    }
  }
  exportNodes(model,[taxonomy.name])
  const csvExport=exportTableAsCsv(tableForExport)
  const runExport=async(action:()=>Promise<void|boolean>,success:string)=>{setExportStatus('');try{if(await action()!==false)setExportStatus(success)}catch(reason){setExportStatus(`Export failed: ${reason instanceof Error?reason.message:String(reason)}`)}}
  const exportMenu=<Menu aria-label="Export table" className="table-export-menu"><MenuItem icon="clipboard" text="Export as CSV to Clipboard" onClick={()=>void runExport(()=>copyTextToClipboard(csvExport),'CSV copied to clipboard')}/><MenuItem icon="th" text="Export as HTML table to Clipboard" onClick={()=>void runExport(()=>copyHtmlTableToClipboard(exportTableAsHtml(tableForExport),csvExport),'HTML table copied to clipboard')}/><MenuItem icon="floppy-disk" text="Export as CSV to File" onClick={()=>void runExport(()=>saveCsvExport(csvExport,csvFileName(taxonomy.name)),'CSV file saved')}/></Menu>

  const toggle = (value: string) => setExpanded((current) => {
    const next = new Set(current)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    return next
  })

  const removeAssignment = async (securityId: string, tagId: string) => {
    setInteractionError('')
    try {
      await app.repository.removeSecurityTag(securityId, tagId)
      notifyTaxonomyTreeChanged(id)
    } catch (reason) {
      setInteractionError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const openTagMenu = (event: MouseEvent, tag?: Tag) => showTaxonomyTagMenu(event, tag, {
    add: (parent) => {
      setForm({ parent })
      if (parent) setExpanded((current) => new Set(current).add(parent.id))
    },
    editTaxonomy: () => setEditingTaxonomy(true),
    edit: (item) => setForm({ tag: item }),
    delete: setDeleting,
  })

  const convert = (node: TaxonomyTreeModelNode): TreeNodeInfo<TaxonomyTreeModelNode> => {
    if (node.kind === 'security') return {
      id: node.id,
      nodeData: node,
      label: <span
        className="taxonomy-security-label"
        data-security-id={node.security.id}
        data-tag-id={node.tagId}
        title="Drag to move; hold the copy modifier to copy"
      >{formatSecurityLabel(node.security,app.securityDisplayMode)}</span>,
      secondaryLabel: node.security.currency,
      icon: 'chart',
    }
    const isExpanded=searching||expanded.has(node.id),expandable=node.children.length>0
    return {
      id: node.id,
      nodeData: node,
      className: 'taxonomy-marker-node',
      label: <span
        data-taxonomy-tag-id={node.id}
        data-draggable-tag-id={node.id}
        className={`taxonomy-node-label ${drag.dropTarget?.tagId === node.id ? `drop-target ${drag.draggingKind === 'tag' ? `tag-drop-${drag.dropTarget.position}` : drag.copying ? 'copy-target' : ''}` : ''}`}
      ><TaxonomyMarker color={node.tag.color} expanded={isExpanded} expandable={expandable} label={node.tag.name} onToggle={()=>toggle(node.id)}/>{node.tag.name}</span>,
      isExpanded,
      hasCaret: false,
      childNodes: node.children.map(convert),
    }
  }

  const contents: TreeNodeInfo<TaxonomyTreeModelNode | undefined>[] = [{
    id: 'root',
    nodeData: undefined,
    className: 'taxonomy-marker-node',
    label: <span data-taxonomy-root-drop-target className={`taxonomy-node-label ${drag.draggingKind === 'tag' && drag.dropTarget?.position === 'root' ? 'drop-target tag-drop-root' : ''}`}><TaxonomyMarker color={taxonomy.color} expanded={searching||expanded.has('root')} expandable={model.length>0} label={taxonomy.name} onToggle={()=>toggle('root')}/><Icon icon="diagram-tree"/>{taxonomy.name}</span>,
    isExpanded: searching || expanded.has('root'),
    hasCaret: false,
    childNodes: model.map(convert),
  }]

  return <main className="content page taxonomy-page">
    <PageHeader title={taxonomy.name} description={<>{taxonomy.description || 'Build a hierarchical classification for your research.'}{exportStatus&&<span className="export-status" role="status"> · {exportStatus}</span>}</>} actions={<PageToolbarIconBar label="Taxonomy controls"><InputGroup
      className="taxonomy-search"
      type="search"
      leftIcon="search"
      placeholder="Search tags or securities"
      aria-label="Search tags or securities"
      value={search}
      onChange={(event) => setSearch(event.target.value)}
      rightElement={search ? <Button variant="minimal" icon="cross" aria-label="Clear search" onClick={() => setSearch('')}/> : undefined}
    /><PageToolbarIconButton icon="expand-all" label="Expand entire taxonomy" disabled={!canExpandAll} onClick={()=>setExpanded(new Set(expandableIds))}/><PageToolbarIconButton icon="collapse-all" label="Collapse entire taxonomy" disabled={!canCollapseAll} onClick={()=>setExpanded(new Set())}/><PopoverNext content={exportMenu} placement="bottom-end" animation="minimal" arrow={false} shouldReturnFocusOnClose={false}><PageToolbarIconButton icon="export" label="Export"/></PopoverNext></PageToolbarIconBar>}/>
    <div className="content-panel taxonomy-card" {...drag.pointerHandlers}>
      <Tree
        compact
        contents={contents}
        onNodeExpand={(node) => toggle(String(node.id))}
        onNodeCollapse={(node) => toggle(String(node.id))}
        onNodeDoubleClick={(node) => { if (node.nodeData?.kind === 'security') app.openSecurity(node.nodeData.security.id) }}
        onNodeContextMenu={(node, _path, event) => {
          if (!node.nodeData) openTagMenu(event)
          else if (node.nodeData.kind === 'tag') openTagMenu(event, node.nodeData.tag)
          else showTaxonomySecurityMenu(event, node.nodeData.security.id, node.nodeData.tagId, {
            open: app.openSecurity,
            openTransaction: portfolio?.openTransaction,
            remove: (securityId, tagId) => { void removeAssignment(securityId, tagId) },
          })
        }}
      />
      {searching && model.length === 0 && <div className="empty-state">No matching tags or securities.</div>}
    </div>
    {interactionError && <Callout className="taxonomy-move-error" intent="danger">Could not update taxonomy: {interactionError}</Callout>}
    {editingTaxonomy && <TaxonomyForm taxonomy={taxonomy} onClose={() => setEditingTaxonomy(false)}/>}
    {form && <TagForm taxonomy={taxonomy} parent={form.parent} tag={form.tag} onSaved={load} onClose={() => setForm(null)}/>}
    {deleting && <ConfirmDialog
      title="Delete tag"
      message={`Do you really want to delete ${deleting.name}?`}
      onClose={() => setDeleting(undefined)}
      onConfirm={async () => { await app.repository.deleteTag(id, deleting.id); notifyTaxonomyTreeChanged(id) }}
    />}
  </main>
}
