import { useState } from 'react'
import { Button } from '@blueprintjs/core'
import { useApp } from '../../app/AppContext'
import { SidebarSectionHeader } from '../../components/Sidebar'
import { ResearchTopicForm } from '../../components/Forms'
import { ResearchTopicsView } from '../../components/ResearchTopicsView'
import { ResearchTopicDetailView } from '../../components/ResearchTopicDetailView'

export function ResearchModule({ topicId }: { topicId?: string }) {
  return topicId ? <ResearchTopicDetailView id={topicId}/> : <ResearchTopicsView/>
}

export function ResearchSidebarSection() {
  const app = useApp()
  const [addingTopic, setAddingTopic] = useState(false)

  return <>
    <div className="sidebar-section">
      <SidebarSectionHeader title="Research" onAdd={() => setAddingTopic(true)}/>
      <Button fill alignText="start" variant="minimal" icon="series-search" className={`nav-item research-topics-item ${app.view.type === 'topics' || app.view.type === 'topic' ? 'active' : ''}`} text="Topics" onClick={() => app.setView({ type: 'topics' })}/>
    </div>
    {addingTopic && <ResearchTopicForm onClose={() => setAddingTopic(false)}/>}
  </>
}
