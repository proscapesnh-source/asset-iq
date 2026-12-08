import { useEffect, useState } from 'react'
import InstallApp from './InstallApp'
import PhotoSaveViewer from './PhotoSaveViewer'
import { allowedViews, workspaceLabel, workspaceForRole } from '../lib/roles'

export default function AppShell({ organizationName, userEmail, role, active, onNavigate, onSignOut, assistant, assistantOpen = false, onToggleAssistant, children }) {
  const [online, setOnline] = useState(navigator.onLine)
  const [showMore, setShowMore] = useState(false)

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  const allItems = [
    ['dashboard', '⌂', 'Dashboard'],
    ['assets', '▣', 'Assets'],
    ['sites', '⌖', 'Sites'],
    ['site-training', '♧', 'Site Safety'],
    ['inspect', '＋', 'Inspect'],
    ['work', '◇', 'Work Orders'],
    ['job-starts', '✓', 'Job Starts'],
    ['time-clock', '◷', 'Time Clock'],
    ['planning', '△', 'Planning'],
    ['knowledge', '✦', 'Knowledge'],
    ['supervisor', '◎', 'Supervisor'],
    ['integrations', '⇄', 'Integrations'],
    ['projects', '▤', 'Projects'],
  ]
  const tutorialUrl = '/?tutorial=1&role=' + workspaceForRole(role)
  const allowed = allowedViews(role)
  const items = allItems.filter(([id]) => allowed.includes(id))
  // Keep the technician's daily job and clock actions visible without opening More.
  const primaryIds = role === 'technician' || role === 'inspector'
    ? ['dashboard', 'projects', 'time-clock', 'inspect']
    : ['owner','admin','manager','supervisor'].includes(role)
      ? ['dashboard', 'projects', 'supervisor', 'time-clock']
      : role === 'maintenance' ? ['dashboard', 'work', 'projects', 'assets']
      : ['dashboard', 'assets']
  const primaryItems = items.filter(([id]) => primaryIds.includes(id)).slice(0, 4)
  const moreItems = items.filter(([id]) => !primaryItems.some(([primaryId]) => primaryId === id))
  const onNav = id => { setShowMore(false); onNavigate(id) }

  return (
    <div className="app-frame">
      <aside className="sidebar">
        <div className="side-brand"><span>PS</span><div><strong>PolyShield</strong><small>Asset IQ</small></div></div>
        <nav>
          {items.map(([id, icon, label]) => <button key={id} className={active === id ? 'nav-button active' : 'nav-button'} onClick={() => onNav(id)}><span>{icon}</span>{label}</button>)}
          <a className="nav-button" href={tutorialUrl} target="_blank" rel="noopener noreferrer"><span>?</span>Help &amp; Tutorials</a>
        </nav>
        <div className="side-footer">
          <span className="workspace-pill">{workspaceLabel(role)}</span>
          <span className={online ? "network-pill online" : "network-pill offline"}>{online ? "● Online" : "● Offline"}</span>
          <InstallApp />
          <small>{organizationName}</small>
          <strong>{userEmail}</strong>
          <button className="text-button light" onClick={onSignOut}>Sign out</button>
        </div>
      </aside>
      <div className="main-column">
        <header className="mobile-header">
          <div className="side-brand"><span>PS</span><div><strong>PolyShield</strong><small>{workspaceLabel(role)}</small></div></div>
          <div className="mobile-header-actions">
            <span className={online ? "network-dot online" : "network-dot offline"} title={online ? "Online" : "Offline"}></span>
            <a className="text-button" href={tutorialUrl} target="_blank" rel="noopener noreferrer" aria-label="Help and tutorials">Help</a>
            <InstallApp />
            <button className="text-button" onClick={onSignOut}>Sign out</button>
          </div>
        </header>
        <main className="content">{children}</main>
        {showMore && <div className="panel" style={{ position:'fixed', bottom:75, left:12, right:12, zIndex:50, maxHeight:'55vh', overflowY:'auto', boxShadow:'0 0 24px #0003' }}><strong>More tools</strong><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:10,marginTop:12}}>{moreItems.map(([id,icon,label])=><button type="button" key={id} className="secondary-button" style={{minHeight:52}} onClick={()=>onNav(id)}>{icon} {label}</button>)}</div></div>}
        <nav className="bottom-nav" style={{ '--nav-count': primaryItems.length + (moreItems.length ? 1 : 0) }}>
          {primaryItems.map(([id, icon, label]) => <button key={id} className={active === id ? 'active' : ''} onClick={() => onNav(id)}><span>{icon}</span><small>{label}</small></button>)}
          {moreItems.length > 0 && <button type="button" className={showMore || moreItems.some(([id])=>id===active) ? 'active' : ''} aria-expanded={showMore} aria-label="More navigation options" onClick={()=>setShowMore(v=>!v)}><span>☰</span><small>More</small></button>}
        </nav>
      </div>
      {assistant && <>
        {assistantOpen && <button type="button" className="lyra-scrim" aria-label="Close Lyra assistant" onClick={onToggleAssistant} />}
        <aside className={'lyra-drawer' + (assistantOpen ? ' is-open' : '')} aria-label="Lyra assistant" aria-hidden={!assistantOpen}>
          <div id="lyra-assistant-panel" className="lyra-drawer-inner">{assistant}</div>
        </aside>
        <button type="button" className={'lyra-fab' + (assistantOpen ? ' is-open' : '')} onClick={onToggleAssistant} aria-label={assistantOpen ? 'Close Lyra' : 'Ask Lyra'} aria-expanded={assistantOpen} aria-controls="lyra-assistant-panel">
          <span className="lyra-fab-mark" aria-hidden="true">✦</span><span>{assistantOpen ? 'Close Lyra' : 'Ask Lyra'}</span>
        </button>
      </>}
      <PhotoSaveViewer />
    </div>
  )
}
