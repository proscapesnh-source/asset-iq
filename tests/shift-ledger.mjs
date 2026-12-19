import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger,span,reminderStage,weekly,enqueue,flush} from '../src/lib/shiftLedger.js'
const at = h => new Date(Date.UTC(2026,0,5,h)).toISOString()
const raw = {id:'test', technician_email:'qa@example.invalid',clock_in_at:at(6),clock_out_at:at(21)}
const edit = {entry_id:'test',corrected_at:at(23),corrected_clock_in_at:at(6),corrected_clock_out_at:at(18)}
test('latest edit wins in either order, preserving 15 vs 12',()=>{
 const old={...edit,corrected_at:at(22),corrected_clock_out_at:at(19)}
 for(const edits of [[edit,old],[old,edit]]){
  const [g]=weekly(ledger([raw],edits),new Date(at(0)),new Date(at(168)))
  assert.deepEqual([g.recorded,g.review,g.changes.size],[15,12,1])
 }
 assert.equal(span(raw),15)
})
test('open, inverted and overnight shifts',()=>{
 assert.equal(span({...raw,clock_out_at:null}),null)
 assert.throws(()=>span({...raw,clock_out_at:at(5)}))
 assert.equal(span({...raw,clock_in_at:at(-3)},new Date(at(0))),21)
})
test('correction moved across week and site',()=>{
 const groups=weekly(ledger([raw],[{...edit,corrected_site_id:'B',corrected_clock_in_at:at(169),corrected_clock_out_at:at(170)}]),new Date(at(0)),new Date(at(168)))
 assert.equal(groups.length,1)
 assert.equal(groups[0].review,0)
})
test('offline retry keeps stable IDs and isolates users',async()=>{
 const data=new Map(),store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}
 enqueue(store,'A',{id:1,action:'in'})
 assert.throws(()=>enqueue(store,'A',{id:2,action:'in'}))
 enqueue(store,'A',{id:3,action:'out'})
 enqueue(store,'B',{id:4,action:'in'})
 const sent=new Set()
 await assert.rejects(flush(store,'A',async e=>{sent.add(e.id);throw Error('offline')}))
 await flush(store,'A',async e=>sent.add(e.id))
 assert.deepEqual([...sent],[1,3])
 assert.equal(data.get('A'),'[]')
 assert.equal(JSON.parse(data.get('B')).length,1)
})

test('reminder boundaries, deferral and escalation',()=>{
 const settings={first_min:720,second_min:750,limit_min:840}
 assert.deepEqual([719,720,749,750,839,840].map(m=>reminderStage(m,settings)),[0,1,1,2,2,3])
 assert.equal(reminderStage(750,settings,true),0)
 assert.equal(reminderStage(840,settings,true),3)
 assert.equal(reminderStage(15,{first_min:10,second_min:15,limit_min:20}),2)
})

test('service worker routes notifications without leaking crew names',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const handlers={},sent=[],links=[]
 const self={addEventListener:(k,v)=>{handlers[k]=v},
  registration:{showNotification:(title,opts)=>sent.push({title,...opts})},
  clients:{openWindow:url=>links.push(url)}}
 runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self})
 for(const stage of [1,2,3])handlers.push({data:{json:()=>({id:'QA',stage,name:'Test Person'})},waitUntil:()=>{}})
 assert.equal(sent.length,3)
 assert.equal(JSON.stringify(sent).includes('Test Person'),false)
 assert.match(sent[2].title,/supervisor/)
 handlers.notificationclick({notification:{close(){}},waitUntil:()=>{}})
 assert.deepEqual(links,['/?clock=1'])
})
