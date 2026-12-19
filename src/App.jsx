import { useCallback, useEffect, useState } from 'react'
import CustomerTutorial from './components/CustomerTutorial'
import AuthScreen from './components/AuthScreen'
import OrganizationInvitation from './components/OrganizationInvitation'
import AppShell from './components/AppShell'
import Dashboard from './components/Dashboard'
import { DEFAULT_WIDGETS, loadDashboardPreferences } from './components/dashboardCommands'
import AIConversation from './components/AIConversation'
import AssetsRegistry from './components/AssetsRegistry'
import AddAssetForm from './components/AddAssetForm'
import InspectionForm from './components/InspectionForm'
import AssetDetail from './components/AssetDetail'
import WorkOrders from './components/WorkOrders'
import JobStartConfirmations from './components/JobStartConfirmations'
import TimeClock from './components/TimeClock'
import KnowledgeCenter from './components/KnowledgeCenter'
import SupervisorDashboard from './components/SupervisorDashboard'
import Sites from './components/Sites'
import SiteTraining from './components/SiteTraining'
import OrganizationProfile from './components/OrganizationProfile'
import IntegrationHub from './components/IntegrationHub'
import FieldProjects from './components/FieldProjects'
import QRAssetPassport from './components/QRAssetPassport'
import PlanningTools from './components/PlanningTools'
import { supabase } from './lib/supabase'
import { addAssetPhoto, createAsset, createInspection, createWorkOrder, fetchAssetDetail, fetchAssets, fetchDashboard, fetchWorkOrders, loadContext, setCoverPhoto, updateWorkOrder, fetchKnowledgeBase, createKnowledgeRecord, deleteKnowledgeRecord, seedKnowledgeBase, saveAssetDNA, createAssetServiceEvent, updateAssetLifecycleStatus, createAssetLifecycleEvent, logActivity, createQRTagOrder, updateAsset, createAssetComponent, updateAssetComponent, deleteAssetComponent, retireAssetComponent, restoreAssetComponent, fetchSites, createSite, fetchOrganizationProfile, updateOrganizationProfile, similarRepairCases, fetchQRAssetPassport } from './lib/data'
import { clearPendingAsset, getLinkedAssetId } from './lib/auth'
import { queueInspection, syncQueuedInspections } from './lib/offlineInspections'
import { canAccessView, capabilitiesForRole } from './lib/roles'

export default function App() {
  if (new URLSearchParams(window.location.search).get('tutorial') === '1') return <CustomerTutorial />
  return <AuthenticatedApp />
}

function AuthenticatedApp() {
  const [session, setSession] = useState(undefined)
  const [inviteToken,setInviteToken]=useState(new URLSearchParams(window.location.search).get('invite'))
  const [awaitingInvitationApproval,setAwaitingInvitationApproval]=useState(false)
  const [approvalCheckError,setApprovalCheckError]=useState('')
  const [loadedContext, setContext] = useState(null)
  const context = session?.user?.id && loadedContext?.user?.id===session.user.id && !inviteToken && !awaitingInvitationApproval ? loadedContext : null
  const [view, setView] = useState('dashboard')

  const [assets, setAssets] = useState([])
  const [dashboard, setDashboard] = useState({ assets: [], workOrders: [], inspections: [] })
  const [workOrders, setWorkOrders] = useState([])
  const [sites, setSites] = useState([])
  const [organizationProfile, setOrganizationProfile] = useState(null)
  const [assetFilter, setAssetFilter] = useState(null)
  const [siteFilter, setSiteFilter] = useState('All')
  const [knowledge, setKnowledge] = useState({ coatings: [], failures: [], repairs: [], standards: [] })
  const [selectedAsset, setSelectedAsset] = useState(null)
  const [assetDetail, setAssetDetail] = useState(null)
  const [loading, setLoading] = useState(false)
  const [fatalError, setFatalError] = useState('')
  const [toast, setToast] = useState('')
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [qrPassport, setQrPassport] = useState(null)
  const [aiOpen,setAiOpen] = useState(false)
  const [aiLayout,setAiLayout] = useState({widgets:[...DEFAULT_WIDGETS],version:1})
  const aiAllowed = context?.role === 'owner' || context?.role === 'supervisor'

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => { if (error) console.error(error); setSession(data.session || null) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => { if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true); setSession(next) })
    return () => subscription.unsubscribe()
  }, [])

  const flash = (message) => { setToast(message); window.setTimeout(() => setToast(''), 2600) }


  const refreshAll = useCallback(async (ctx) => {
    if (!ctx) return
    setLoading(true); setFatalError('')
    try {
      // Core asset data must never be hidden by an optional Knowledge Center problem.
      const [dash, allAssets, allWork, allSites, orgProfile] = await Promise.all([
        fetchDashboard(ctx.organizationId),
        fetchAssets(ctx.organizationId),
        fetchWorkOrders(ctx.organizationId),
        fetchSites(ctx.organizationId),
        fetchOrganizationProfile(ctx.organizationId),
      ])
      setDashboard(dash); setAssets(allAssets); setWorkOrders(allWork); setSites(allSites); setOrganizationProfile(orgProfile)

      try {
        const kb = await fetchKnowledgeBase(ctx.organizationId)
        setKnowledge(kb)
      } catch (knowledgeError) {
        console.warn('Knowledge Center unavailable:', knowledgeError)
        setKnowledge({ coatings: [], failures: [], repairs: [], standards: [] })
        setFatalError(`Core asset data loaded. Knowledge Center needs database migration v1.5: ${knowledgeError.message || 'permission error'}`)
      }
    } catch (error) {
      console.error(error)
      setFatalError(error.message || 'Could not load core asset data.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (!session || inviteToken || awaitingInvitationApproval) return
    let alive = true
    ;(async () => {
      try {
        const ctx = await loadContext()
        if (!alive) return
        setContext(ctx)
        const clockUrl=new URL(window.location.href)
        if(clockUrl.searchParams.get('clock')==='1'){
          clockUrl.searchParams.delete('clock')
          window.history.replaceState(null,'',clockUrl)
          if(canAccessView(ctx.role,'time-clock'))setView('time-clock')
        }
        if (ctx.role === 'owner' || ctx.role === 'supervisor') {
          try { setAiLayout(await loadDashboardPreferences(ctx.organizationId)) }
          catch (error) { console.warn('Dashboard preferences unavailable:', error.message) }
        }
        await refreshAll(ctx)
        await logActivity(ctx.organizationId, ctx.user.id, 'session_started', `Signed in to PolyShield Asset IQ`, null, null, { email: ctx.user.email })
        const linkedAssetId = getLinkedAssetId()
        if (linkedAssetId) {
          try {
            const detail = await fetchAssetDetail(ctx.organizationId, linkedAssetId)
            if (alive) { setSelectedAsset(detail.asset); setAssetDetail(detail); setView('asset-detail'); clearPendingAsset() }
          } catch {
            try {
              const passport = await fetchQRAssetPassport(linkedAssetId)
              if (alive) { setQrPassport(passport); clearPendingAsset() }
            } catch (qrError) {
              console.warn('QR passport unavailable:', qrError.message)
            }
          }
        }
      } catch (error) { if (alive) { if (error.message?.includes('TECHNICIAN_INVITATION_PENDING_APPROVAL')) { setAwaitingInvitationApproval(true); setFatalError('') } else setFatalError(`${error.message}. Make sure you ran supabase/setup.sql in the new Supabase project.`) } }
    })()
    return () => { alive = false }
  }, [session, inviteToken, awaitingInvitationApproval, refreshAll])

  useEffect(() => {
    if (!context) return
    let active = true
    const sync = async () => {
      const result = await syncQueuedInspections(createInspection)
      if (!active || !result.synced) return
      await refreshAll(context)
      flash(`${result.synced} saved field inspection${result.synced === 1 ? '' : 's'} synchronized.`)
    }
    sync().catch((error) => console.warn('Inspection synchronization:', error))
    window.addEventListener('online', sync)
    return () => { active = false; window.removeEventListener('online', sync) }
  }, [context, refreshAll])

  const switchOrganization = (id) => {
    if (!context?.organizations?.some(org => org.id === id)) return
    window.localStorage.setItem('polyshield:selected-org:' + context.user.id, id)
    window.location.reload()
  }

  const navigate = (next) => {
    if (context && !canAccessView(context.role, next)) { flash('That tool is not available in your assigned workspace.'); setView('dashboard'); return }
    if (next !== 'assets') setAssetFilter(null)
    if (next === 'inspect' && !assets.length) { setView('add-asset'); return }
    setSelectedAsset(null); setAssetDetail(null); setView(next)
    const url = new URL(window.location.href); url.searchParams.delete('asset'); window.history.replaceState({}, '', url)
  }

  const openAsset = async (asset) => {
    setLoading(true)
    try {
      const detail = await fetchAssetDetail(context.organizationId, asset.id)
      setSelectedAsset(detail.asset); setAssetDetail(detail); setView('asset-detail')
      const url = new URL(window.location.href); url.searchParams.set('asset', asset.id); window.history.replaceState({}, '', url)
    } catch (error) { flash(error.message || 'Could not open asset.') }
    finally { setLoading(false) }
  }

  const refreshSelectedAsset = async () => {
    if (!selectedAsset) return
    const detail = await fetchAssetDetail(context.organizationId, selectedAsset.id)
    setSelectedAsset(detail.asset); setAssetDetail(detail)
  }

  if (session === undefined) return <div className="full-loading">Loading PolyShield Asset IQ…</div>
  if (!session) return <AuthScreen />
  if (passwordRecovery) return <AuthScreen recovery onRecoveryComplete={() => setPasswordRecovery(false)} />
  if (inviteToken) return <OrganizationInvitation token={inviteToken} onDone={()=>{const url=new URL(window.location.href);url.searchParams.delete('invite');window.history.replaceState({},'',url);setInviteToken(null);window.location.reload()}} />
  if (awaitingInvitationApproval) return <main className="setup-error"><section><h1>Waiting for organization approval</h1><p>Your invitation was accepted. An organization supervisor must approve your technician membership before you can enter its workspace.</p>{approvalCheckError && <p role="alert">{approvalCheckError}</p>}<button className="primary-button" onClick={async()=>{setApprovalCheckError('');try{const ctx=await loadContext({bootstrap:false});setContext(ctx);setAwaitingInvitationApproval(false)}catch{setApprovalCheckError('Your membership is not approved yet. Please try again after your supervisor approves the request.')}}}>Check approval</button><button className="secondary-button" onClick={()=>supabase.auth.signOut()}>Sign out</button></section></main>
  if (qrPassport) return <QRAssetPassport passport={qrPassport} onClose={() => { setQrPassport(null); const url = new URL(window.location.href); url.searchParams.delete('asset'); window.history.replaceState({}, '', url) }} />

  if (fatalError && !context) return <main className="setup-error"><section><h1>Setup needed</h1><p>{fatalError}</p><button className="secondary-button" onClick={() => window.location.reload()}>Try again</button><button className="text-button" onClick={() => supabase.auth.signOut()}>Sign out</button></section></main>
  if (!context) return <div className="full-loading">Preparing your organization…</div>

  const active = view === 'asset-detail' || view === 'add-asset' || view === 'edit-asset' ? 'assets' : view
  const permissions = capabilitiesForRole(context.role)

  return <AppShell organizationName={context.organizationName} userEmail={context.user.email} role={context.role} active={active} onNavigate={navigate} onSignOut={() => supabase.auth.signOut()} assistantOpen={aiAllowed && aiOpen} onToggleAssistant={() => setAiOpen(v=>!v)} assistant={aiAllowed ? <AIConversation key={context.organizationId} organizationId={context.organizationId} role={context.role} current={aiLayout} onApplied={setAiLayout} onClose={()=>setAiOpen(false)} onNavigate={(target)=>{setAiOpen(false);navigate(target)}} /> : null}>
    {context.organizations?.length > 1 && <section className="panel" style={{marginBottom:12,padding:12}}>
      <label>Active organization <select value={context.organizationId} onChange={e=>switchOrganization(e.target.value)}>
        {context.organizations.map(org=><option key={org.id} value={org.id}>{org.name} — {org.role}</option>)}
      </select></label>
    </section>}
    {view === 'integrations' && <p className="muted" style={{marginBottom:10}}>Active organization: {context.organizationName} · Your role: {context.role}</p>}
    {loading && <div className="loading-bar"/>}
    {fatalError && <div className="error-banner">{fatalError}<button onClick={() => refreshAll(context)}>Retry</button></div>}
    {view === 'projects' && <FieldProjects organizationId={context.organizationId} role={context.role} sites={sites} />}
    {view === 'integrations' && <IntegrationHub organizationId={context.organizationId} role={context.role} />}
    {view === 'dashboard' && <Dashboard layout={aiAllowed ? aiLayout.widgets : undefined} data={dashboard} role={context.role} onAddAsset={() => navigate('add-asset')} onOpenAsset={openAsset} onInspect={() => navigate('inspect')} onWorkOrders={() => navigate('work')} onPlanning={() => navigate('planning')} onSupervisor={() => navigate('supervisor')} onSiteSafety={() => navigate('site-training')} onProjects={() => navigate('projects')} onTimeClock={() => navigate('time-clock')} onAssetFilter={(filter)=>{setAssetFilter(filter);setSiteFilter('All');setView('assets')}} />}
    {view === 'assets' && <AssetsRegistry assets={assets} sites={sites} initialFilter={assetFilter} initialSiteId={siteFilter} canAdd={permissions.manageAssets} canInspect={permissions.inspect} onAdd={() => navigate('add-asset')} onOpen={openAsset} onInspect={(asset) => { setSelectedAsset(asset); setView('inspect') }} />}
    {view === 'add-asset' && <AddAssetForm sites={sites} onCancel={() => navigate('assets')} onSave={async (form, file) => { const asset = await createAsset(context.organizationId, form, file); await refreshAll(context); flash('Asset created.'); await openAsset(asset) }} />}

    {view === 'edit-asset' && selectedAsset && <AddAssetForm sites={sites} mode="edit" initialValues={selectedAsset} currentCoverUrl={selectedAsset.cover_url || ''} onCancel={() => openAsset(selectedAsset)} onSave={async (form, file) => {
      const updates = {
        asset_tag: form.asset_tag.trim(),
        name: form.name.trim(),
        asset_type: form.asset_type,
        facility: form.facility?.trim() || null,
        site_id: form.site_id || null,
        location: form.location.trim() || null,
        contents: form.contents.trim() || null,
        manufacturer: form.manufacturer.trim() || null,
        model: form.model.trim() || null,
        serial_number: form.serial_number.trim() || null,
        install_date: form.install_date || null,
        next_inspection_date: form.next_inspection_date || null,
        notes: form.notes.trim() || null,
      }
      const updated = await updateAsset(selectedAsset.id, updates)
      if (file) await addAssetPhoto(context.organizationId, selectedAsset.id, file, 'Asset cover photo', true)
      await logActivity(context.organizationId, context.user.id, 'asset_updated', `Asset record updated for ${updated.name}`, 'asset', updated.id, { asset_tag: updated.asset_tag })
      await refreshAll(context); flash('Asset updated.'); await openAsset(updated)
    }} />}
    {view === 'inspect' && <InspectionForm knowledge={knowledge} asset={selectedAsset} assets={assets} onCancel={() => selectedAsset ? openAsset(selectedAsset) : navigate('dashboard')} onSave={async (asset, form, photos) => {
      if (!navigator.onLine) {
        await queueInspection({ organizationId:context.organizationId, userId:context.user.id, asset, form, photos })
        flash('Inspection saved safely on this phone. It will synchronize automatically when online.')
        setView('dashboard')
        return
      }
      const inspection = await createInspection({ organizationId: context.organizationId, userId: context.user.id, asset, form, photos })
      await logActivity(context.organizationId, context.user.id, 'inspection_completed', `Inspection completed for ${asset.name}`, 'inspection', inspection.id, { asset_id: asset.id, condition: form.condition })
      await refreshAll(context); flash('Inspection saved to the asset record.'); await openAsset(asset)
    }} />}
    {view === 'asset-detail' && assetDetail && <AssetDetail permissions={permissions} detail={assetDetail} organizationName={context.organizationName} organizationProfile={organizationProfile} allAssets={assets} similarRepairs={similarRepairCases(assets, assetDetail.asset)} inspectorEmail={context.user.email} onBack={() => navigate('assets')} onInspect={(asset) => { setSelectedAsset(asset); setView('inspect') }} onEdit={(asset) => { setSelectedAsset(asset); setView('edit-asset') }} onAddPhoto={(file, caption, cover) => addAssetPhoto(context.organizationId, assetDetail.asset.id, file, caption, cover)} onSetCover={(photoId) => setCoverPhoto(selectedAsset.id, photoId)} onSaveDNA={(form) => saveAssetDNA(context.organizationId, selectedAsset.id, form)} onAddServiceEvent={(form) => createAssetServiceEvent(context.organizationId, selectedAsset.id, form)} onSaveLifecycleStatus={(status) => updateAssetLifecycleStatus(context.organizationId, selectedAsset.id, status)} onAddLifecycleEvent={(form) => createAssetLifecycleEvent(context.organizationId, selectedAsset.id, form)} onOrderQRTag={async (form) => { const order = await createQRTagOrder(context.organizationId, selectedAsset.id, context.user.id, form); await logActivity(context.organizationId, context.user.id, 'qr_tag_order_submitted', `QR tag order submitted for ${selectedAsset.name}`, 'asset', selectedAsset.id, { order_id: order.id, material: form.material, quantity: form.quantity }); flash('QR tag order submitted.'); return order }} onCreateComponent={async (form, photoFile) => { const item = await createAssetComponent(context.organizationId, selectedAsset.id, form, photoFile); await logActivity(context.organizationId, context.user.id, 'component_created', `Component added to ${selectedAsset.name}: ${item.name}`, 'asset', selectedAsset.id, { component_id: item.id }); flash('Component added.'); return item }} onUpdateComponent={async (id, form, photoFile, existingPhotoPath) => { const item = await updateAssetComponent(id, form, context.organizationId, selectedAsset.id, photoFile, existingPhotoPath); flash('Component updated.'); return item }} onDeleteComponent={async (id) => { await deleteAssetComponent(id); flash('Component permanently deleted.') }} onRetireComponent={async (id, reason) => { await retireAssetComponent(id, reason); flash('Component retired from service. History preserved.') }} onRestoreComponent={async (id) => { await restoreAssetComponent(id); flash('Component restored to active service.') }} onReportGenerated={async (inspection, kind) => { await logActivity(context.organizationId, context.user.id, kind === 'print' ? 'inspection_report_printed' : 'inspection_report_generated', `${kind === 'print' ? 'Inspection report printed' : 'Inspection report generated'} for ${assetDetail.asset.name}`, 'inspection', inspection.id, { asset_id: assetDetail.asset.id, asset_tag: assetDetail.asset.asset_tag, report_format: kind, email: context.user.email }); await refreshAll(context) }} onRefresh={async () => { await refreshSelectedAsset(); await refreshAll(context) }} />}
    {view === 'sites' && <><Sites sites={sites} assets={assets} canManage={['owner','admin','manager','supervisor'].includes(context.role)} onCreate={async(form)=>{await createSite(context.organizationId,form);await refreshAll(context);flash('Site created.')}} onOpenAssets={(siteId)=>{setAssetFilter(null);setSiteFilter(siteId);setView('assets')}}/><OrganizationProfile organization={organizationProfile} canManage={['owner','admin'].includes(context.role)} onSave={async(updates,file)=>{await updateOrganizationProfile(context.organizationId,updates,file);await refreshAll(context);flash('Organization branding saved.')}}/></>}
    {view === 'knowledge' && <KnowledgeCenter knowledge={knowledge} onCreate={async (library, record) => { await createKnowledgeRecord(context.organizationId, library, record); await refreshAll(context); flash('Knowledge record saved.') }} onDelete={async (library, id) => { await deleteKnowledgeRecord(library, id); await refreshAll(context); flash('Knowledge record removed.') }} onSeed={async (starter) => { await seedKnowledgeBase(context.organizationId, starter); await refreshAll(context); flash('Starter inspection knowledge loaded.') }} />}
    {view === 'site-training' && <SiteTraining sites={sites} organizationId={context.organizationId} userId={context.user.id} role={context.role} />}
    {view === 'time-clock' && <TimeClock organizationId={context.organizationId} role={context.role} sites={sites} />}
    {view === 'job-starts' && <JobStartConfirmations organizationId={context.organizationId} userEmail={context.user.email} role={context.role} sites={sites} />}
    {view === 'supervisor' && <SupervisorDashboard data={dashboard} role={context.role} organizationId={context.organizationId} onOpenAsset={openAsset} />}
    {view === 'work' && <WorkOrders workOrders={workOrders} assets={assets} canManageBudget={permissions.manageBudget} onCreate={async (form) => { await createWorkOrder(context.organizationId, form); await refreshAll(context); flash('Work order created.') }} onUpdate={async (id, updates) => { await updateWorkOrder(id, updates); await refreshAll(context); flash('Work order updated.') }} />}
    {view === 'planning' && <PlanningTools workOrders={workOrders} role={context.role} />}
    {toast && <div className="toast">{toast}</div>}
  </AppShell>
}
