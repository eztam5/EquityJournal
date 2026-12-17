import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SecurityForm, TaxonomyForm, WatchlistForm } from './Forms'
import { Sidebar } from './Sidebar'

const widthKey = 'equity-journal.sidebar-width-v2'

export function WorkspaceLayout({ section, children }: { section: ReactNode; children: ReactNode }) {
  const [sidebarWidth, setSidebarWidth] = useState(() => Number(localStorage.getItem(widthKey)) || 196)
  const [dialog, setDialog] = useState<'security' | 'watchlist' | 'taxonomy' | null>(null)
  const drag = useRef<{ x: number; width: number; pointerId: number } | null>(null)

  useEffect(() => { localStorage.setItem(widthKey, String(sidebarWidth)) }, [sidebarWidth])

  return <div className="workspace">
    <div className="sidebar-wrap" style={{ width: sidebarWidth }}>
      <Sidebar
        section={section}
        onNewSecurity={() => setDialog('security')}
        onNewWatchlist={() => setDialog('watchlist')}
        onNewTaxonomy={() => setDialog('taxonomy')}
      />
    </div>
    <div className="resize-handle"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, width: sidebarWidth, pointerId: event.pointerId }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (start?.pointerId === event.pointerId) setSidebarWidth(Math.min(480, Math.max(100, start.width + event.clientX - start.x)))
      }}
      onLostPointerCapture={() => { drag.current = null }}
    />
    <div className="view-container">{children}</div>
    {dialog === 'security' && <SecurityForm onClose={() => setDialog(null)}/>}
    {dialog === 'watchlist' && <WatchlistForm onClose={() => setDialog(null)}/>}
    {dialog === 'taxonomy' && <TaxonomyForm onClose={() => setDialog(null)}/>}
  </div>
}
