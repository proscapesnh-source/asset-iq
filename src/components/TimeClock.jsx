import {ledger,span,reminderStage,weekly,enqueue,flush} from '../lib/shiftLedger'
import { useEffect, useState, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase'

const getGPS = () => new Promise(resolve => {
 if (!navigator.geolocation || !window.isSecureContext) { resolve({p_lat:null,p_lon:null,p_accuracy:null,notice:'Location unavailable on this device or insecure connection.'}); return }
 navigator.geolocation.getCurrentPosition(
  ({coords})=>resolve({p_lat:coords.latitude,p_lon:coords.longitude,p_accuracy:coords.accuracy,notice:''}),
  ()=>resolve({p_lat:null,p_lon:null,p_accuracy:null,notice:'Location permission denied or GPS unavailable; time will still be recorded without coordinates.'}),
  {enableHighAccuracy:true,timeout:12000,maximumAge:0}
 )
})
const gpsText = (lat,lon,accuracy) => lat == null || lon == null ? 'Location not recorded' : `${lat.toFixed(5)}, ${lon.toFixed(5)} (±${Math.round(accuracy || 0)} m)`
const mapsLink = (lat,lon) => `https://www.google.com/maps?q=${encodeURIComponent(lat+','+lon)}`
const managers = ['owner','admin','manager','supervisor']
const fmt = value => value ? new Date(value).toLocaleString() : 'Active'
const hours = row => ((new Date(row.clock_out_at || Date.now()) - new Date(row.clock_in_at))/3600000).toFixed(2)

export default function TimeClock(props) {
 return <Clock key={[props.organizationId,props.role,props.defaultSiteId].join(':')} {...props}/>
}
function Clock({ organizationId, role, sites=[], defaultSiteId='', compact=false }) {
 const [error,setError] = useState('')
 const [uid,setUid]=useState('')
 const [claims,setClaims]=useState([])
 const [pending,setPending]=useState([])
 const generation=useRef(0)
 const queueKey='punch:'+organizationId+':'+uid
 useEffect(()=>{
  if(!uid)return
  let live=true
  const read=()=>{if(live)setPending(JSON.parse(localStorage.getItem(queueKey)||'[]'))}
  const sync=async()=>{
   try{
    read()
    if(!navigator.onLine)return
    await flush(localStorage,queueKey,async event=>{
     const {error}=await supabase.rpc('submit_offline',{p_org:organizationId,p_user:uid,p_event:event})
     if(error)throw error
    })
    read()
    const {data,error}=await supabase.from('offline_punches').select('*').eq('organization_id',organizationId).is('reviewed_at',null).order('device_at')
    if(error)throw error
    if(live)setClaims(data)
   }catch(e){if(live)setError('Check pending punches before payroll. '+e.message)}
  }
  sync()
  window.addEventListener('online',sync)
  window.addEventListener('focus',sync)
  return ()=>{live=false;window.removeEventListener('online',sync);window.removeEventListener('focus',sync)}
 },[queueKey,organizationId,uid])
 const [settings,setSettings]=useState({first_min:720,second_min:750,limit_min:840})
 const [defer,setDefer]=useState(0)
 const configure=async enable=>{
  try{
   if(!navigator.serviceWorker||!window.PushManager)throw Error('Install the app on your Home Screen and enable notifications.')
   const key=import.meta.env.VITE_VAPID_PUBLIC_KEY
   if(enable&&!key)throw Error('Push service is not configured.')
   if(enable&&await Notification.requestPermission()!=='granted')throw Error('Notifications disabled. Clocking still works.')
   const worker=await navigator.serviceWorker.ready
   let sub=await worker.pushManager.getSubscription()
   if(enable){
    if(!sub)sub=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
    const {error}=await supabase.from('shift_devices').upsert({organization_id:organizationId,user_id:uid,endpoint:sub.endpoint,keys:sub.toJSON().keys})
    if(error)throw error
   }else if(sub){
    const {error}=await supabase.from('shift_devices').delete().eq('organization_id',organizationId).eq('user_id',uid).eq('endpoint',sub.endpoint)
    if(error)throw error
   }
   setMessage(enable?'Subscribed. Delivery and sound depend on the phone and server setup.':'Reminders disabled for this organization on this phone.')
  }catch(e){setError(e.message)}
 }
 const manager = managers.includes(role)
 const [rows,setRows] = useState([])
 const [site,setSite] = useState(defaultSiteId)

 const [type,setType] = useState('job')
 const [note,setNote] = useState('')
 const [busy,setBusy] = useState(false)
 const [message,setMessage] = useState('')
 const [email,setEmail] = useState('')
 const [days,setDays] = useState(14)
 const [tab,setTab] = useState('card')
 const [person,setPerson] = useState('')
 const [status,setStatus] = useState('all')
 const [expanded,setExpanded] = useState(null)
 const [gpsNotice,setGpsNotice] = useState('')
 const [corrections,setCorrections] = useState([])
 const [editing,setEditing] = useState(null)
 const [editForm,setEditForm] = useState({start:'',end:'',reason:'',site:'',type:'job'})
 const [now,setNow] = useState(()=>Date.now())
 const alerted=useRef('')
 const [soundEnabled,setSoundEnabled] = useState(false)
 useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(id)},[])
 const localInput = value => {if(!value)return '';const d=new Date(value);const p=n=>String(n).padStart(2,'0');return [d.getFullYear(),'-',p(d.getMonth()+1),'-',p(d.getDate()),'T',p(d.getHours()),':',p(d.getMinutes())].join('')}
 const openCorrection = r => {setEditing(r.id);setEditForm({start:localInput(r.clock_in_at),end:localInput(r.clock_out_at),reason:'',site:r.site_id||'',type:r.work_type})}
 const saveCorrection = async r => {setBusy(true);setError('');setMessage('')
  try {if(!editForm.start||editForm.reason.trim().length<5)throw new Error('Enter a start time and reason (at least 5 characters).') 
   const start=Date.parse(editForm.start),end=editForm.end?Date.parse(editForm.end):null
   if(!Number.isFinite(start)||start>now+30000||(end!==null&&(!(end>start)||end>now+30000))||(!end&&r.clock_out_at))throw Error('Check the start and end times.')
   if(!window.confirm('Change '+(r.clock_out_at?hours(r)+' hours':'open shift')+' to '+(end?((end-start)/3600000).toFixed(2)+' hours':'open shift')+'? Recorded punches will be retained.'))return
   const {error:e}=await supabase.rpc('correct_technician_time',{p_org:organizationId,p_entry:r.id,p_clock_in:new Date(editForm.start).toISOString(),p_clock_out:editForm.end?new Date(editForm.end).toISOString():null,p_reason:editForm.reason,p_site:editForm.site||null,p_work_type:editForm.type})
   if(e)throw e;setEditing(null);await load();setMessage('Supervisor correction saved with audit history.')
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 const playTone = () => {try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=new C();const osc=ctx.createOscillator();const gain=ctx.createGain();osc.frequency.value=880;gain.gain.value=0.18;osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+0.45);osc.onended=()=>ctx.close()}catch{/* Sound is optional. */}}

 const load = useCallback(async () => {
  const request=++generation.current
  const [{data:history,error:readError},{data:auth}] = await Promise.all([
   supabase.rpc('shift_history',{p_org:organizationId,p_days:days}),
   supabase.auth.getUser()
  ])
  if(readError) throw readError
  const {data:limits,error:limitError}=await supabase.from('shift_settings').select('first_min,second_min,limit_min').eq('organization_id',organizationId).maybeSingle()
  if(request!==generation.current)return
  if(limitError)throw limitError
  if(limits)setSettings(limits)
  if(!auth?.user)throw Error('Please sign in again.')
  setUid(auth.user.id)
  setCorrections(history.edits)
  setRows(ledger(history.records,history.edits))





  setEmail(auth?.user?.email || '')
 },[organizationId,days,setRows,setUid,setEmail,setSettings,setCorrections])
 useEffect(()=>{ if(!organizationId)return; let active=true
  const refresh=async()=>{try{await load()}catch(e){if(active)setError(e.message)}}
  if(!navigator.onLine){
   supabase.auth.getSession().then(({data})=>{
    const user=data.session?.user
    if(active&&user){setUid(user.id);setEmail(user.email);setMessage('Offline. Verify punch direction. Server shift status is unavailable.')}
   })
  }else refresh()
  const onFocus=()=>refresh();window.addEventListener('focus',onFocus);window.addEventListener('online',onFocus)
  return ()=>{active=false;window.removeEventListener('focus',onFocus);window.removeEventListener('online',onFocus)}
 },[organizationId,load])
 const own=rows.filter(r=>uid&&r.technician_id===uid)
 const lastClaim=pending.at(-1)||claims.filter(c=>c.technician_id===uid).at(-1)
 const nextAction=lastClaim?(lastClaim.action==='in'?'out':'in'):own.some(r=>!r.clock_out_at)?'out':'in'
 const active=own.find(r=>!r.clock_out_at)
 const activeElapsed=active?(now-new Date(active.clock_in_at).getTime())/3600000:0
 const threshold=reminderStage(activeElapsed*60,settings,now<defer)
 const reminderLevel=['','Clock out or confirm you are still working','Second clock-out reminder','Supervisor review required'][threshold]
 useEffect(()=>{if(!active||!threshold||!soundEnabled)return
   const key=active.id+':'+threshold
   if(alerted.current===key)return
   alerted.current=key;playTone()

 },[active,threshold,soundEnabled])

 const change=async(action)=>{
  setBusy(true);setError('');setMessage('')
  try {
   if(!navigator.onLine||lastClaim){
    const event={id:crypto.randomUUID(),action,at:new Date().toISOString(),site:site||active?.site_id||null,type:active?.work_type||type}
    enqueue(localStorage,queueKey,event)
    setPending(JSON.parse(localStorage.getItem(queueKey)))
    setMessage('Saved on device for review. Notes and GPS are excluded. Server hours have not changed.')
    if(navigator.onLine)window.dispatchEvent(new Event('online'))
    return
   }
   const gps=await getGPS()
   setGpsNotice(gps.notice)
   const coords={p_lat:gps.p_lat,p_lon:gps.p_lon,p_accuracy:gps.p_accuracy}
   const {error:e}=await supabase.rpc(action==='in'?'clock_in_technician_gps':'clock_out_technician_gps',
    action==='in'?{p_org:organizationId,p_site:site||null,p_work_type:type,p_note:note,...coords}:{p_org:organizationId,p_note:note,...coords})
   if(e)throw e
   setNote('');await load();setMessage(action==='in'?'Clock-in saved.':'Clock-out saved.')
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 const visibleRows=(tab==='crew'&&manager?rows:own).filter(r=>(tab!=='crew'||!person||r.technician_email===person)&&(status==='all'||(status==='overdue'?(!r.clock_out_at&&now-Date.parse(r.clock_in_at)>=settings.limit_min*60000):status==='open'?!r.clock_out_at:status==='corrected'?!!r.correction_reason:!!r.clock_out_at))).sort((a,b)=>new Date(b.clock_in_at)-new Date(a.clock_in_at))
 const completed=visibleRows.filter(r=>r.clock_out_at).reduce((sum,r)=>sum+Math.max(0,(new Date(r.clock_out_at)-new Date(r.clock_in_at))/3600000),0)
 const totals=new Map()
 rows.filter(r=>r.clock_out_at).forEach(r=>totals.set(r.technician_email,(totals.get(r.technician_email)||0)+(+hours(r))))
 const csvDownload=(filename,columns,records)=>{
  const escapeCell=value=>{const raw=String(value??'');const safe=/^[\s]*[=+@-]/.test(raw)&&!/^-[0-9.]+$/.test(raw)?"'"+raw:raw;return '"'+safe.replaceAll('"','""')+'"'}
  const lines=[columns,...records].map(line=>line.map(escapeCell).join(',')).join('\r\n')
  const blob=new Blob(['\uFEFF'+lines],{type:'text/csv;charset=utf-8'})
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const exportCsv=()=>csvDownload('polyshield-timesheet-sheets.csv',
  ['Technician','Site','Type','Recorded in','Recorded out','Recorded hours','Reviewed in','Reviewed out','Hours pending approval','Note','Correction reason','Corrected at','In latitude','In longitude','In GPS accuracy m','Out latitude','Out longitude','Out GPS accuracy m'],
  rows.map(r=>[r.technician_email,sites.find(s=>s.id===r.site_id)?.name||'',r.work_type,r.raw.clock_in_at,r.raw.clock_out_at,span(r.raw)?.toFixed(2),r.clock_in_at,r.clock_out_at||'',r.clock_out_at?hours(r):'',r.note||'',r.correction_reason||'',r.corrected_at||'',r.clock_in_lat??'',r.clock_in_lon??'',r.clock_in_accuracy_m??'',r.clock_out_lat??'',r.clock_out_lon??'',r.clock_out_accuracy_m??'']))
 const syncSheets=async()=>{
  setBusy(true);setError('');setMessage('')
  try {
   const {data,error:syncError}=await supabase.functions.invoke('payroll-google-sheets',{method:'POST'})
   if(syncError)throw syncError
   if(!data?.ok)throw new Error(data?.error||'Google Sheets export failed.')
   setMessage('Prior week sent to Google Sheets. Review hours before payroll approval.')
   if(data.spreadsheetUrl)window.open(data.spreadsheetUrl,'_blank','noopener,noreferrer')
  }catch(e){setError('Google Sheets sync unavailable: '+(e.message||'Check integration configuration.'))}
  finally{setBusy(false)}
 }
 const exportWeeklyPayroll=()=>{
  const start=new Date();start.setHours(0,0,0,0);start.setDate(start.getDate()-((start.getDay()+6)%7)-7)
  const end=new Date(start);end.setDate(end.getDate()+7)
  csvDownload('shift-review.csv',
   ['Start local','End exclusive','Technician','Site','Type','Recorded hours','Hours pending approval','Recorded open','Review open','Edited shifts'],
   weekly(rows,start,end).map(g=>[start.toLocaleDateString(),end.toLocaleDateString(),g.email,sites.find(s=>s.id===g.site)?.name||g.site||'',g.type,g.recorded.toFixed(2),g.review.toFixed(2),g.rawOpen,g.open,g.changes.size]))









 }

 return <div className="page-stack">
  {!compact && <div className="page-heading"><div><p className="eyebrow">Workforce time tracking</p><h1>Time &amp; attendance</h1><p>Manage your shifts and review recorded hours.</p></div></div>}
  {error&&<p className="error-message" role="alert">{error}</p>}{message&&<p role="status">{message}</p>} 
  {manager&&rows.some(r=>!r.clock_out_at&&now-Date.parse(r.clock_in_at)>=settings.limit_min*60000)&&<p role="alert">Overdue shifts · review Crew &amp; payroll</p>}
  {pending.length>0&&<p role="alert">{pending.length} punch(es) on this device awaiting sync. Keep this browser data.</p>}
  {claims.length>0&&<details open><summary>Offline punches awaiting supervisor review · excluded from totals</summary>{claims.map(c=><p key={c.id}>{rows.find(r=>r.technician_id===c.technician_id)?.technician_email||c.technician_id} · {c.action} · {fmt(c.device_at)} {manager&&uid!==c.technician_id&&<button type="button" onClick={async()=>{
 const reason=window.prompt('Record how this was reconciled. This does not create or edit paid hours.')
 if(!reason)return
 const {error}=await supabase.rpc('review_offline',{p_id:c.id,p_reason:reason})
 if(error)setError(error.message)
 else window.dispatchEvent(new Event('online'))
}}>Mark reconciled</button>}</p>)}</details>}
  {!compact&&<nav aria-label="Time tracking views" style={{display:'flex',gap:8,flexWrap:'wrap'}}>{[['card','Time card'],['logs','My logs'],...(manager?[['crew','Crew & payroll']]:[])].map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} className={tab===id?'primary-button':'secondary-button'} onClick={()=>{setTab(id);setStatus('all');setExpanded(null);setEditing(null)}}>{label}</button>)}</nav>}
  {(compact||tab==='card')&&<section className="panel">
   <p className="eyebrow">{active?'● On shift':'Off shift'}</p>
   {active&&<div style={{fontSize:'2.5rem',fontWeight:700,fontVariantNumeric:'tabular-nums'}}>{String(Math.floor(Math.max(0,activeElapsed))).padStart(2,'0')}:{String(Math.floor(Math.max(0,activeElapsed)*60)%60).padStart(2,'0')}</div>}
   <h2>{active?'You are clocked in':'Start your shift'}</h2>
   <details><summary>Shift alerts and phone permissions</summary>
    <p>Install the app and allow notifications. Silent mode and Focus may mute alerts.</p>
    <button type="button" disabled={!uid} onClick={()=>configure(true)}>Enable phone reminders</button>
    <button type="button" disabled={!uid} onClick={()=>configure(false)}>Disable reminders</button>
    {['owner','admin'].includes(role)&&<form key={JSON.stringify(settings)} onSubmit={async e=>{
     e.preventDefault()
     const values=Object.fromEntries([...new FormData(e.currentTarget)].map(([k,v])=>[k,Number(v)]))
     const {error}=await supabase.from('shift_settings').upsert({...values,organization_id:organizationId})
     if(error)setError(error.message)
     else setSettings(values)
    }}>{Object.entries(settings).map(([k,v])=><label key={k}>{k.replace('_min',' reminder (minutes)')}<input name={k} required type="number" min="1" defaultValue={v}/></label>)}<button>Save shift limits</button></form>}
   </details>
   {threshold>0&&threshold<3&&active&&<button type="button" onClick={async()=>{
    const {error}=await supabase.from('shift_confirmations').insert({entry_id:active.id})
    if(error)setError(error.message)
    else {setDefer(Date.now()+1800000);setMessage('Confirmed for 30 minutes. Hours unchanged.')}
   }}>Still working</button>}
   {active&&reminderLevel&&<p role="alert" className="error-message"><strong>{reminderLevel}</strong>. If your shift has ended, clock out now. The audible in-app tone works only while PolyShield is open.</p>}
   {active&&<button type="button" className="secondary-button" onClick={()=>{setSoundEnabled(true);playTone();if('Notification' in window&&Notification.permission==='default')Notification.requestPermission()}}>{soundEnabled?'Sound reminders enabled while app is open':'Enable and test reminder tone'}</button>}
   {active?<p><strong>Started:</strong> {fmt(active.clock_in_at)} · {active.work_type} · {hours(active)} hours elapsed</p>:<>
    <label>Work type <select value={type} onChange={e=>setType(e.target.value)}><option value="job">On-site work</option><option value="travel">Work travel</option></select></label>
    <label>Job site <select value={site} onChange={e=>setSite(e.target.value)}><option value="">No site selected</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   </>}
   <label>Notes (optional)<textarea maxLength={500} rows={2} value={note} onChange={e=>setNote(e.target.value)} /></label>
   {!navigator.onLine&&!lastClaim?<div>{['in','out'].map(action=><button type="button" key={action} disabled={busy||!uid} onClick={()=>change(action)}>Record offline clock {action} for review</button>)}</div>:<button className="primary-button" type="button" style={{width:'100%',minHeight:54,marginTop:12}} disabled={busy||!email} onClick={()=>change(nextAction)}>{busy?'Saving…':lastClaim?'Record clock '+nextAction+' for review':active?'Clock out':'Clock in'}</button>}
   <details><summary>How location is used</summary><p className="muted">On each clock-in/out, your device requests your location once. No continuous tracking. You can deny permission; your hours will still be saved, with no GPS coordinates. Phone location can be inaccurate or spoofed and is not proof of presence.</p></details>
   {gpsNotice&&<p role="status" className="muted">{gpsNotice}</p>}
  </section>}
  {!compact && tab!=='card' && <section className="panel">
   <div className="section-header"><div><h2>{tab==='crew'?'Crew & payroll':'My time logs'}</h2><p className="muted">Hours shown are elapsed hours; breaks and payroll approval are not automated.</p></div><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><label>Period <select value={days} onChange={e=>setDays(+e.target.value)}><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select></label>{manager&&tab==='crew'&&<><button type="button" className="secondary-button" onClick={exportCsv}>Export for Google Sheets (CSV)</button><button type="button" className="secondary-button" disabled={days<14||!!claims.length||!!pending.length} onClick={exportWeeklyPayroll}>Last week payroll CSV</button><button type="button" className="secondary-button" disabled={busy||!!claims.length||!!pending.length} onClick={syncSheets}>Send last week to Google Sheets</button></>}</div></div>
   <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'12px 0'}}><div><small>Completed hours</small><h2>{completed.toFixed(2)}</h2></div><div><small>Open shifts</small><h2>{visibleRows.filter(r=>!r.clock_out_at).length}</h2></div><div><small>Entries</small><h2>{visibleRows.length}</h2></div></div>
   <div style={{display:'grid',gap:8,marginBottom:12}}>{tab==='crew'&&manager&&<label>Technician <select value={person} onChange={e=>setPerson(e.target.value)}><option value="">All technicians</option>{[...new Set(rows.map(r=>r.technician_email).filter(Boolean))].sort().map(p=><option key={p}>{p}</option>)}</select></label>}<label>Status <select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All shifts</option><option value="overdue">Overdue</option><option value="open">Open shifts</option><option value="completed">Completed</option><option value="corrected">Corrected</option></select></label></div>
   {tab==='crew'&&manager&&<details><summary>Crew totals (entire selected period)</summary>{Array.from(totals.entries()).map(([person,total])=><p key={person}><strong>{person}</strong> · {total.toFixed(2)} completed hours</p>)}</details>}
   <div className="activity-list">{visibleRows.map(r=><article key={r.id}><div style={{width:'100%'}}><strong>{tab==='crew'?r.technician_email:sites.find(s=>s.id===r.site_id)?.name||'Shift'} · {r.work_type}</strong><p>Recorded · {fmt(r.raw.clock_in_at)} → {fmt(r.raw.clock_out_at)} · {r.raw.clock_out_at?hours(r.raw)+' h':'Open'}</p><p>Pending payroll approval · {fmt(r.clock_in_at)} → {fmt(r.clock_out_at)}</p><p>{r.clock_out_at?hours(r)+' hours':'Shift in progress'}{r.site_id?' · '+(sites.find(s=>s.id===r.site_id)?.name||'Site'):''}</p><button type="button" className="secondary-button" aria-expanded={expanded===r.id} onClick={()=>{setExpanded(expanded===r.id?null:r.id);setEditing(null)}}>{expanded===r.id?'Hide details':'View details'}</button>{expanded===r.id&&<div style={{marginTop:10}}>{corrections.filter(c=>c.entry_id===r.id).map(c=><p key={c.corrected_at}>{fmt(c.corrected_at)} · {c.review_actor||'Prior correction'} · {fmt(c.corrected_clock_in_at)} → {fmt(c.corrected_clock_out_at)} · {c.reason}</p>)}{r.note&&<small>{r.note}</small>}{r.correction_reason&&<p><small><strong>Supervisor corrected:</strong> {r.correction_reason} ({fmt(r.corrected_at)})</small></p>}
   {manager&&uid!==r.technician_id&&tab==='crew'&&<div style={{marginTop:8}}><button type="button" className="secondary-button" onClick={()=>editing===r.id?setEditing(null):openCorrection(r)}> {editing===r.id?'Cancel correction':'Correct technician time'}</button>
   {editing===r.id&&<div className="panel" style={{marginTop:10,display:'grid',gap:8}}>
     <label>Actual clock-in <input type="datetime-local" value={editForm.start} onChange={e=>setEditForm({...editForm,start:e.target.value})}/></label>
     <label>Actual clock-out <input type="datetime-local" value={editForm.end} onChange={e=>setEditForm({...editForm,end:e.target.value})}/></label>
     <label>Work type <select value={editForm.type} onChange={e=>setEditForm({...editForm,type:e.target.value})}><option value="job">On-site work</option><option value="travel">Travel</option></select></label>
     <label>Job site <select value={editForm.site} onChange={e=>setEditForm({...editForm,site:e.target.value})}><option value="">No site</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
     <label>Required correction reason <textarea rows={2} value={editForm.reason} onChange={e=>setEditForm({...editForm,reason:e.target.value})} placeholder="Forgot to clock out; confirmed actual end time with technician"/></label>
     <button className="primary-button" type="button" disabled={busy||!editForm.start||editForm.reason.trim().length<5} onClick={()=>saveCorrection(r)}>Save reviewed time correction</button>
   </div>}</div>}<p><small>Clock-in GPS: {gpsText(r.clock_in_lat,r.clock_in_lon,r.clock_in_accuracy_m)} {r.clock_in_lat!=null&&r.clock_in_lon!=null&&<a href={mapsLink(r.clock_in_lat,r.clock_in_lon)} target="_blank" rel="noopener noreferrer">View map</a>}</small></p><p><small>Clock-out GPS: {gpsText(r.clock_out_lat,r.clock_out_lon,r.clock_out_accuracy_m)} {r.clock_out_lat!=null&&r.clock_out_lon!=null&&<a href={mapsLink(r.clock_out_lat,r.clock_out_lon)} target="_blank" rel="noopener noreferrer">View map</a>}</small></p></div>}</div></article>)}{!visibleRows.length&&<p className="muted">No recorded shifts in this period.</p>}</div>
  </section>}
 </div>
}