import {compile} from '../../src/compile.mjs'
import {validate} from '../../verify/index.mjs'
import {instantiate} from '../../wl.mjs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=resolve(process.argv[2]??'../qa/node_modules/js-tiktoken')
const {getEncoding}=await import(pathToFileURL(join(dir,'dist/index.js')))
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const enc=getEncoding('o200k_base')
const path=f=>fileURLToPath(new URL(f.startsWith('../')?f:'../../acceptance/07/functions/'+f,import.meta.url))
const read=p=>readFileSync(p,'utf8')
const originalDisk='../../acceptance/07/mirror-disk.wl', originalNacre='../../examples/focusing/main.wl'
const disk='disk/mirror-disk.wl', nacre='nacre/main.wl', inline='inline/main.wl', triptych='triptych/main.wl', wave='shared/wave.wl', fold='disk/fold.wl'
const reports=[]
function size(files){
  const total={bytes:0,lines:0,tokens:0,tokensNoComments:0}
  for(const f of new Set(files)){
    const src=read(path(f))
    total.bytes+=Buffer.byteLength(src)
    total.lines+=src.trimEnd().split('\n').length
    total.tokens+=enc.encode(src).length
    total.tokensNoComments+=enc.encode(src.replace(/^\s*\/\/.*\n/gm,'')).length
  }
  return total
}
function build(files){
  const c=compile(path(files[0]),{portable:true,verify:validate})
  assert.deepEqual(c.diags.json(),[])
  assert.equal(c.proof.ok,true)
  const mesh=['vertices','indices'].map(k=>{
    const arr=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.'+k)
    assert.ok(arr.length===1 && arr[0].byteLength)
    return new Uint8Array(arr[0])
  })
  const p=instantiate(c)
  p.init()
  reports.push({files,...size(files),solarDifferentials:c.report.rayPlan.features.solarDifferentials,calls:c.report.rayPlan.features.solarHelperCalls??0,staticInstances:c.meta.nStatic})
  return {p,mesh}
}
const words=(p,k)=>{
  const {addr,words}=p.meta.layout[k]
  return p.i32.subarray(addr>>2,(addr>>2)+words)
}
function pair(a,b,frames) {
  const l=build(a),r=build(b)
  assert.deepEqual(l.mesh,r.mesh)
  const x=l.p,y=r.p
  for(const k of ['keys','state','cinema','meshes','batches','indexFormat','nStatic','rayMedia'])
    assert.deepEqual(x.meta[k],y.meta[k],k)
  const materials=p=>p.meta.materials.map(m=>({...m,surface:m.surface?.replace(/^f_\d+_/,'')}))
  assert.deepEqual(materials(x),materials(y))
  const frameVariants=new Set(),uniformVariants=new Set()
  for(const [i,presses] of frames.entries()){
    for(const p of [x,y]){
      for(const k of presses){
        assert.ok(Object.hasOwn(p.meta.keys,k))
        p.key(k,1);p.key(k,0)
      }
      p.tick()
      p.view([0,.375,.875][i%3],320,180)
    }
    for(const [key,{addr,words:n}] of Object.entries(x.meta.state))
      assert.deepEqual(x.i32.subarray(addr>>2,(addr>>2)+n),y.i32.subarray(addr>>2,(addr>>2)+n),key)
    for(const k of ['frame','insts','uniforms','ray_colors','lights','cam','n_dyn','visible','first','count','morph'])
      assert.deepEqual(words(x,k),words(y,k),k)
    frameVariants.add(words(x,'frame').join(','))
    uniformVariants.add(words(x,'uniforms').join(','))
  }
  return {frames:frames.length,frameVariants:frameVariants.size,uniformVariants:uniformVariants.size}
}
const turns=[[]]
for(const angle of ['KeyH','KeyD','KeyV'])for(let stop=0;stop<4;stop++)for(const sun of ['KeyP','KeyF','KeyS'])turns.push([angle,'Digit'+stop,sun])
const sequence=keys=>Array.from({length:120},(_,i)=>keys[i]||[])
const frames={
 disk:pair([originalDisk],[disk,fold],turns),
 nacre:pair([originalNacre],[nacre,wave],sequence({10:['KeyC'],23:['KeyW'],41:['Space'],60:['KeyC'],73:['Space'],99:['KeyW']})),
 triptych:pair([inline],[triptych,wave],sequence({18:['KeyR'],51:['Space'],70:['KeyR'],73:['Space']}))
}
assert.ok(frames.triptych.frameVariants>32 && frames.nacre.uniformVariants>32)
console.log(JSON.stringify({reports,frames,together:{original:size([originalDisk,originalNacre,inline]),modular:size([disk,fold,nacre,wave,triptych])}},null,2))
