import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

const origin='http://127.0.0.1:4173'
const server=await preview({preview:{host:'127.0.0.1',port:4173,strictPort:true}})
const company='QA Fictional Tanks'
const organization={id:'00000000-0000-4000-8000-000000000001',name:company}
const user={id:'00000000-0000-4000-8000-000000000002',email:'new@example.invalid',aud:'authenticated',role:'authenticated',user_metadata:{full_name:'QA Worker',company_name:company},app_metadata:{provider:'email'},identities:[]}
async function journey(engine,width){
 const browser=await engine.launch()
 try{
  const context=await browser.newContext({viewport:{width,height:800},serviceWorkers:'block'})
  const page=await context.newPage()
  page.setDefaultTimeout(10000)
  const errors=[],calls=[]
  page.on('pageerror',e=>errors.push(e.message))
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url())
   if(url.origin===origin && !url.pathname.startsWith('/api/'))return route.continue()
   if(url.origin!=='https://qa.invalid')return route.abort()
   const send=json=>route.fulfill({json,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, OPTIONS, HEAD'}})
   if(request.method()==='OPTIONS')return send({})
   const path=url.pathname
   calls.push({path,body:request.postData()?request.postDataJSON():null})
   if(path==='/auth/v1/signup')return send(user)
   if(path==='/auth/v1/token')return send({user:{...user,email_confirmed_at:new Date().toISOString()},access_token:'synthetic-session',refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:3600})
   if(path==='/auth/v1/user')return send(user)
   if(path.endsWith('/bootstrap_my_organization'))return send(organization.id)
   if(path.endsWith('/organization_members'))return send([{organization_id:organization.id,role:'owner',organizations:organization}])
   if(path.endsWith('/organizations'))return send(organization)
   if(path.endsWith('/ai_dashboard_preferences'))return send([])
   if(path.startsWith('/rest/v1/'))return send([])
   return route.abort()
  })
  await page.goto(origin+'/?tutorial=1')
  await page.getByLabel('Sample asset tag').fill('QA-TANK-001')
  await page.getByText('Select sample asset',{exact:true}).click()
  await page.getByLabel('Observed condition').selectOption({label:'Good'})
  await page.getByText('Review sample record',{exact:true}).click()
  await page.getByText('Practice complete',{exact:true}).waitFor()
  assert.equal(calls.length,0)
  await page.getByRole('link',{name:'Register your company'}).click()
  await page.getByLabel('Full name').fill(user.user_metadata.full_name)
  await page.getByLabel('Company / organization').fill(company)
  async function credentials(){
   await page.locator('input[type=email]').fill(user.email)
   await page.locator('input[type=password]').fill('Synthetic-Only-32!')
   await page.locator('form button.primary-button').click()
  }
  await credentials()
  await page.getByText(/Check your email to confirm/).waitFor()
  assert.equal(calls.length,1)
  assert.equal(calls[0].body.data.company_name,company)
  assert.equal(calls[0].body.email,user.email)
  // Simulate confirmation outside the browser. No actual email or account.
  await page.goto(origin)
  await credentials()
  await page.getByText(company,{exact:true}).first().waitFor({state:'attached'})
  assert.equal(calls.find(x=>x.path.endsWith('/bootstrap_my_organization'))?.body.organization_name,company)
  await page.reload()
  await page.getByText(company,{exact:true}).first().waitFor({state:'attached'})
  assert.equal(calls.filter(x=>x.path.endsWith('/signup')).length,1)
  assert.deepEqual(errors,[])
  console.log(engine.name(),width,'practice, signup, simulated confirmation, login, workspace and reload passed')
 }finally{await browser.close()}
}
try{await journey(chromium,360);await journey(webkit,390)}
finally{server.httpServer.close()}
