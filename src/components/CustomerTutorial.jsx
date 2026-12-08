import { useState } from 'react'

const lessons = {
  supervisor: [
    ['Create your company workspace', 'Open the customer registration link, enter your company name and your own work email, and confirm your email if requested. If your company already uses PolyShield, accept its invitation instead of creating another organization.'],
    ['Set up sites and assets', 'Open Sites to add your facility. Open Assets and select Add asset. Enter a unique asset tag, asset type, location and nameplate information. Verify all measurements before saving.'],
    ['Prepare QR identification', 'Open the asset record and use its QR tools to identify or order a tag. Scan the code with a phone and verify it opens the intended asset. Grant access only to authorized people.'],
    ['Manage the team', 'Use the Supervisor workspace to review activity, invitations and approvals where available. Assign the correct roles; do not share passwords.'],
    ['Review inspections and work', 'Open an asset to review its history, inspection evidence and reports. Open Work Orders to plan corrective actions and track progress. Use qualified personnel to validate findings.']
  ],
  technician: [
    ['Join your team', 'Open the invitation from your supervisor, register or sign in with the invited email and wait for approval if needed. Check that the correct organization is displayed.'],
    ['Find the asset', 'Open Assets or scan an assigned QR code. Verify the asset tag and location before recording any inspection. Add a record only when authorized.'],
    ['Complete an inspection', 'Open Inspect and choose the asset. Record condition, findings and photographs. Check each AI suggestion against your own observations; AI is assistance, not certification.'],
    ['Save and synchronize', 'Save the inspection. If offline, reconnect and verify synchronization and photos in the asset history before leaving the job.'],
    ['Record job time', 'Open Time Clock to clock in or out and view My Logs. Check your entries and request corrections through your supervisor.']
  ],
  maintenance: [
    ['Open your workspace', 'Accept your company invitation and sign in. Check your organization and role.'],
    ['Review asset history', 'Open Assets, select the equipment or scan its QR code, and review available inspection and service history.'],
    ['Handle work orders', 'Open Work Orders, choose the assigned work, review scope and update permitted fields. Follow your facility safety procedures.'],
    ['Document service', 'Open the asset and use the available service-event tools to record completed work, evidence and follow-up recommendations. Verify the saved record.']
  ],
  viewer: [
    ['Sign in with your invitation', 'Use the email assigned by your organization.'],
    ['Find and review an asset', 'Open Assets or scan an authorized QR code. Review the information available to your role. Ask your supervisor for corrections or additional permissions.']
  ]
}
const labels = {supervisor:'Owner / Supervisor',technician:'Technician / Inspector',maintenance:'Maintenance',viewer:'Viewer'}
export default function CustomerTutorial() {
  const params = new URLSearchParams(window.location.search)
  const [role,setRole] = useState(Object.hasOwn(lessons,params.get('role')) ? params.get('role') : 'supervisor')
  const [done,setDone] = useState({})
  const [practice,setPractice] = useState(0)
  const [tag,setTag] = useState('DEMO-TANK-001')
  const [condition,setCondition] = useState('')
  const steps = lessons[role]
  const count = steps.filter((_,i)=>done[role+':'+i]).length
  return <main style={{maxWidth:820,margin:'0 auto',padding:'24px 16px 48px',lineHeight:1.6}}>
    <p className="eyebrow">POLYSHIELD ASSET IQ · CUSTOMER LEARNING CENTER</p>
    <h1>Learn PolyShield, step by step</h1>
    <p>Choose your role, follow the checklist and try a practice inspection. This guide is public and never reads or changes customer records.</p>
    <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'16px 0'}}>
      <a className="primary-button" href="/?signup=customer">Register your company</a>
      <a className="secondary-button" href="/">Open app / Sign in</a>
    </div>
    <section className="panel" style={{padding:20,marginBottom:20}}>
      <h2>Training by role</h2>
      <label>Choose workspace <select value={role} onChange={e=>setRole(e.target.value)}>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <p aria-live="polite">{count} of {steps.length} lessons completed</p>
      <progress max={steps.length} value={count} style={{width:'100%'}} aria-label="Training progress"/>
      {steps.map(([title,description],i)=><div key={role+':'+i} style={{borderTop:'1px solid #8885',padding:'14px 0'}}>
        <h3>{i+1}. {title}</h3><p>{description}</p>
        <label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" style={{width:20,height:20}} checked={!!done[role+':'+i]} onChange={e=>setDone({...done,[role+':'+i]:e.target.checked})}/> Mark lesson complete</label>
      </div>)}
    </section>
    <section className="panel" style={{padding:20,marginBottom:20}}>
      <p className="eyebrow">SAFE PRACTICE · SIMULATED DATA ONLY</p>
      <h2>Try a sample inspection</h2>
      <p>Practice the asset-to-inspection workflow without an account. Nothing is uploaded or saved to your company.</p>
      {practice===0 && <><label>Sample asset tag<input value={tag} onChange={e=>setTag(e.target.value)} maxLength={60}/></label><p>Sample asset: ground-level water tank.</p><button className="primary-button" disabled={!tag.trim()} onClick={()=>setPractice(1)}>Select sample asset</button></>}
      {practice===1 && <><p>Asset: {tag}</p><label>Observed condition<select value={condition} onChange={e=>setCondition(e.target.value)}><option value="">Select condition</option><option>Good</option><option>Needs further inspection</option><option>Repair recommended</option></select></label><p>In a real inspection, attach evidence and validate any AI-generated findings before saving.</p><button className="primary-button" disabled={!condition} onClick={()=>setPractice(2)}>Review sample record</button></>}
      {practice===2 && <><h3>Practice complete</h3><p>Asset: {tag}<br/>Condition: {condition}</p><p>This is a simulated record, not a tank assessment or actual report.</p><button className="secondary-button" onClick={()=>{setPractice(0);setCondition('');setTag('DEMO-TANK-001')}}>Restart practice</button></>}
    </section>
    <section className="panel" style={{padding:20}}><h2>Troubleshooting</h2><ul><li>Wrong workspace? Confirm your invitation email and ask your administrator to approve your membership.</li><li>Forgot password? Use the reset link on the sign-in screen and check spam folders.</li><li>Missing tool? Features depend on your role and organization configuration.</li><li>Offline? Reopen the app online and verify queued inspections synchronized before relying on the records.</li></ul><p>Never upload confidential customer information to a demonstration or another organization's workspace. AI output needs human review.</p></section>
  </main>
}
