import webpush from 'npm:web-push@3.6.7'
import {createClient} from 'npm:@supabase/supabase-js@2'
const env=(key:string)=>Deno.env.get(key)
Deno.serve(async req=>{
 const secret=env('SHIFT_CRON_TOKEN')
 if(req.method!=='POST'||!secret||req.headers.get('x-shift-token')!==secret)return new Response(null,{status:403})
 const db=createClient(env('SUPABASE_URL')!,env('SUPABASE_SERVICE_ROLE_KEY')!)
 webpush.setVapidDetails(env('VAPID_CONTACT')!,env('VAPID_PUBLIC_KEY')!,env('VAPID_PRIVATE_KEY')!)
 const {data,error}=await db.rpc('claim_shift_alerts')
 if(error)return new Response(null,{status:500})
 let failures=0
 for(const row of data){
  const {target,device_keys,shift_id,recipient_id,level_no}=row
  try{
   const url=new URL(target)
   if(url.protocol!=='https:'||url.username||url.password||url.port||
      !['fcm.googleapis.com','web.push.apple.com','updates.push.services.mozilla.com'].includes(url.hostname))throw Error('Unsupported push provider')
   const {data:shift,error:readError}=await db.from('review_shifts').select('organization_id,effective_out').eq('id',shift_id).single()
   if(readError)throw readError
   if(shift.effective_out)continue
   const {data:device,error:deviceError}=await db.from('shift_devices').select('endpoint').match({organization_id:shift.organization_id,user_id:recipient_id,endpoint:target}).maybeSingle()
   if(deviceError)throw deviceError
   if(!device)continue
   await webpush.sendNotification({endpoint:target,keys:device_keys},JSON.stringify({stage:level_no,id:shift_id}),{TTL:120,timeout:5000})
   const {error:writeError}=await db.from('shift_delivery').update({sent_at:new Date().toISOString()}).match({entry_id:shift_id,stage:level_no,recipient:recipient_id,endpoint:target})
   if(writeError)throw writeError
  }catch(e){
   if([404,410].includes(e?.statusCode))await db.from('shift_devices').delete().eq('endpoint',target).eq('user_id',recipient_id)
   else failures++
  }
 }
 return Response.json({failures},{status:failures?503:200})
})
