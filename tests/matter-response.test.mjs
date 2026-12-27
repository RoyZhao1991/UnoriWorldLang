import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {compile,checkOnly,defaultRead} from '../src/compile.mjs'
import {instantiate} from '../wl.mjs'
import {library,resolveMatter,pack} from '../src/matter.mjs'
import {power,spectrum,generateSpectra} from '../examples/matter/tools/optics.mjs'
import {predict,selectWood} from '../src/look.mjs'
const get=f=>readFileSync(resolve(f),'utf8')
test('solid plateau, fusion, latent energy, two body contact, pressure, charring and water budget',()=>{
 const c=compile(resolve('examples/matter/examples/response.wl'))
 const p=instantiate(c);p.init()
 const get=name=>p.state('response.'+name)
 assert.deepEqual(get('transition'),[0,.5,-10,10])
 const [before,after,q,fraction]=get('heatFlow')
 assert.equal(before,after)
 assert(q>0&&fraction>.24&&fraction<.26)
 const [temp,liquid,highP,lowP]=get('pressure')
 assert(Math.abs(temp+.74)<1e-5&&liquid>.5&&highP<lowP)
 for(let i=0;i<60;i++)p.tick()
 const [water,steam,burnt,left]=get('wet')
 assert(Math.abs(water+steam-.24)<1e-5&&burnt===0&&left===1)
 for(let i=0;i<420;i++)p.tick()
 assert(get('wet')[2]>0&&get('wet')[3]<1)
 assert.equal(get('softened')[3],1)
})
test('60 response laws, positive heat capacities, finite packet and exported constants',()=>{
 for(const m of library){
  assert(Object.values(m.response).flat().every(Number.isFinite))
  assert(m.response.heat[0]>0&&m.response.heat[1]>0&&m.response.load[0]>0)
  assert(m.response.optics[2]>0&&m.response.optics[3]>0)
  assert(m.response.heat[3]>=0&&m.response.fire[3]>=0&&m.response.fire[3]<=1)
 }
 const main=resolve('examples/matter/examples/owner.wl'),child=resolve('examples/matter/examples/borrow.wl')
 const d=checkOnly(main,{readFile:f=>f===main?'use x from "borrow.wl"\nconst capacity:f32=x.Metal_law.heat.x\non view(_a){camera{eye:vec3(1.0),look:vec3(0.0)}}':f===child?'pub material Metal from "铜"':defaultRead(f)})
 assert.equal(d.errors.length,0,d.render())
})
test('optics table follows measured bands, normal Fresnel and grazing limit',()=>{
 const src=JSON.parse(get('src/optical-samples.json'))
 assert.equal(generateSpectra(),get('runtime/spectral.wgsl'))
 for(const [index,id] of Object.keys(src.data).entries()){
  assert.equal(pack(resolveMatter(id).profile).liquid[3],-index-1)
  for(const [n,k] of src.data[id].nk){
   assert(Math.abs(power(1,n,k)-((n-1)**2+k*k)/((n+1)**2+k*k))<1e-9)
   assert.equal(power(0,n,k),1)
  }
  for(let i=0;i<=16;i++)assert(spectrum(id,i/16).every(x=>x>=0&&x<=1))
 }
 assert.equal(pack(resolveMatter('W').profile).liquid[3],55.76)
 assert.equal(pack(resolveMatter('Gl').profile).liquid[3],64.17)
})
test('independent camera predictions and retrieval are reproducible',()=>{
 const rows=JSON.parse(get('examples/matter/evidence/look-fit.json')),model=JSON.parse(get('src/wood-model.json')).model
 assert(rows.training.every(x=>x.cam!=='Digit4'))
 assert(rows.validation.every(x=>x.cam==='Digit4'))
 const hits=rows.validation.filter(x=>Number(predict(model,x.features)>.5)===x.label)
 assert(hits.length/rows.validation.length>=.85)
 const best=selectWood(model,rows.validation.map(x=>({spec:[x.rough,x.coat],obs:x})),.77)
 assert.equal(best.spec[1],0);assert(best.spec[0]>.55)
})
