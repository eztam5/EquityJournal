import { useState } from 'react'
import { Button } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import { SidebarSectionHeader } from '../../components/Sidebar'
import { WorkspaceLayout } from '../../components/WorkspaceLayout'
import { SecuritiesView } from '../../components/SecuritiesView'
import { TaxonomyView } from '../../components/TaxonomyView'
import { SecurityDetailView } from '../../components/SecurityDetailView'
import { ResearchTopicForm } from '../../components/Forms'
import { ResearchTopicsView } from '../../components/ResearchTopicsView'
import { ResearchTopicDetailView } from '../../components/ResearchTopicDetailView'

export function ResearchModule({ active }: { active: boolean }) {
  const app = useApp()
  const [addingTopic, setAddingTopic] = useState(false)

  const view = app.view.type === 'all-securities' ? <SecuritiesView/>
    : app.view.type === 'watchlist' ? <SecuritiesView watchlistId={app.view.id}/>
    : app.view.type === 'taxonomy' ? <TaxonomyView id={app.view.id}/>
    : app.view.type === 'topics' ? <ResearchTopicsView/>
    : app.view.type === 'topic' ? <ResearchTopicDetailView id={app.view.id}/>
    : app.view.type === 'security' ? <SecurityDetailView id={app.view.id}/>
    : <SecuritiesView/>

  const researchSection = <div className="sidebar-section">
    <SidebarSectionHeader title="Research" onAdd={() => setAddingTopic(true)}/>
    <Button fill alignText="start" variant="minimal" icon="series-search" className={`nav-item research-topics-item ${app.view.type === 'topics' || app.view.type === 'topic' ? 'active' : ''}`} text="Topics" onClick={() => app.setView({ type: 'topics' })}/>
  </div>
  return <WorkspaceLayout active={active} section={researchSection}>
    {view}
    {addingTopic && <ResearchTopicForm onClose={() => setAddingTopic(false)}/>}
  </WorkspaceLayout>
}
