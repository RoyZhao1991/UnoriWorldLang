import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {library,resolveMatter} from '../src/matter.mjs'
import {compile} from '../src/compile.mjs'
import {instantiate} from '../wl.mjs'
import {makeVision} from '../src/vision.mjs'
const load=file=>JSON.parse(readFileSync(file))
const model=load('src/vision-model.json'),v=makeVision()
test('the conductor stays buried on wet and dry opaque crust',()=>{
 const c=compile(resolve('examples/matter/examples/patina.wl'))
 const a=instantiate(c);a.init()
 const [bare,dry,wet,steel]=['bare','dry','wet','oldCoat'].map(k=>a.state('patina.'+k))
 assert(bare[0]===1&&bare[2]===1&&bare[3]===0)
 assert(dry[0]===0&&dry[1]>.92&&dry[2]===0&&dry[3]===0)
 assert.deepEqual(wet,[0,dry[1],0,1])
 assert.deepEqual(steel.slice(0,3),[0,0,0])
 assert(steel[3]>.92)
 assert(resolveMatter('发霉的铜').warnings.some(t=>t.includes('霉斑')))
 assert.equal(resolveMatter('发霉的铜').profile.oxideAmount,0)
})
test('paired light holdout replays and covers all IDs and families',()=>{
 const rows=load('examples/matter/evidence/vision-samples.json')
 const held=rows.filter(x=>x[2]===3)
 assert.equal(rows.length,2880)
 assert.equal(held.length,720)
 const hit=held.filter(([,family,,,y,x])=>Number(v.risk(model,{family},x)>=.5)===y).length
 assert.equal(hit,load('examples/matter/evidence/vision-fit.json').heldOut.hits)
 assert(hit>=.9*held.length)
 for(const p of library){
  assert.equal(held.filter(r=>r[0]===p.id).length,12)
  assert.equal(model.families[p.family].length,11)
 }
})
test('optical correction preserves instance state and locked fields for all materials',()=>{
 for(const item of library){
  const goal=resolveMatter(item.id).profile,now=v.fault(goal)
  Object.assign(now,{color:'#bc5e3d',dirt:.31,wear:.72,scratch:.36,angle:42})
  if(goal.metal)Object.assign(now,{film:.13,oxideAmount:.82})
  const copy=v.target(goal,now,['rough'])
  for(const k of Object.keys(now))if(!v.keys(goal).includes(k)||k==='rough')assert.deepEqual(copy[k],now[k])
 }
})
test('a model-safe hand edit survives, a severe error is repaired, small masks fail closed',async()=>{
 const goal=resolveMatter('磨砂玻璃').profile
 const w=new Uint8Array(512).fill(255),b=new Uint8Array(512)
 assert.throws(()=>v.mask(b,b,16))
 const read=async(p,mask)=>mask===1?w:mask===-1?b:new Uint8Array(512).fill(90+Math.round((p.rough-goal.rough)*128))
 const now={...goal,rough:.551}
 const safe=await v.solve(model,goal,now,read,16)
 assert.equal(safe.best.profile.rough,now.rough)
 assert.equal(safe.changed.length,0)
 const wrong={...goal,rough:.97}
 const result=await v.solve(model,goal,wrong,read,16)
 assert(result.best.risk<result.before.risk&&result.best.obs.rmse<=4.5)
})
