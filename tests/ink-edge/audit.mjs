// Offline checks on saved measurements. Use probe and edge-score to recapture.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {control,legacy} from './control.mjs'
const read=file=>readFileSync(new URL('../../'+file,import.meta.url))
const current=read('examples/form-order/main.wl').toString()
const hash=data=>createHash('sha256').update(data).digest('hex')
const record=(id,part)=>JSON.parse(read('evidence/ink-edge/'+id+'-'+part+'.json'))
for(const face of ['B','C']){
  const stem='examples/form-order/fonts/UnoriSans02-'+face
  const meta=JSON.parse(read(stem+'.json'))
  assert.equal(meta.woff2Sha256,hash(read(stem+'.woff2')))
  assert.equal(meta.missing,'')
  assert.equal(meta.postscriptName,'UnoriSans02-'+face)
  assert.equal(meta.weight,face==='B'?500:550)
  assert.equal(meta.version,'Version 0.201')
  assert.equal(meta.codepoints,252)
  assert.equal(Object.keys(meta.glyphs).length,meta.codepoints+10)
}
const historical=JSON.parse(read('evidence/cb016da/form-order.json'))
const published=JSON.parse(read('evidence/form-order.json'))
assert.equal(published.source.sha256,hash(current))
assert.deepEqual(published.cpu,historical.cpu)
const baseline=record('realbase','probe')
for(const [id,source,width] of [['base',legacy,3840],['realbase',control(current),3840],['final',current,3840],['hd',current,1920]]){
  const p=record(id,'probe'),scores=record(id,'edge')
  const fixed=id==='final'||id==='hd'
  assert.equal(p.source,hash(source))
  assert.deepEqual([p.width,p.height,p.coverage],[width,width*9/16,fixed?'outline':null])
  assert.deepEqual(p.rows.map(r=>r.beat),[72,584,1123])
  assert.deepEqual(scores.map(r=>r.text),['形','序','30'])
  if(!fixed)assert.ok(scores.some(r=>r.extra>0))
  for(const [i,r] of p.rows.entries()){
    const s=scores[i]
    assert.deepEqual([r.info.text,r.beat,r.samples,r.scale,r.info.points,r.isFallbackAdapter],
      [s.text,s.beat,4,1,12288,false])
    assert.equal(r.geometry.holes,s.counters-s.missingCounters+s.extra)
    if(id!=='base'){
      assert.match(r.font,/"Unori Sans 02"/)
      assert.deepEqual(r.platformFonts.map(f=>[f.isCustomFont,f.postScriptName]),[[true,'UnoriSans02-C']])
    }
    if(!fixed)continue
    if(id==='final'){
      const old=baseline.rows[i]
      assert.equal(r.reference.sha,old.reference.sha)
      for(const key of ['vendor','architecture','font','width','height'])assert.equal(r[key],old[key])
    }
    assert.equal(r.info.field,768)
    assert.deepEqual([s.extra,s.missingCounters,s.deepFull,s.pieces],[0,0,0,s.referencePieces])
    assert.ok(s.iou>(id==='hd' ? .985 : .99)&&s.roughnessPx.rms<.1)
  }
  console.log(id,width,scores.map(s=>s.text+' +'+s.extra+' / '+(100*s.iou).toFixed(2)+'%').join(', '))
}
for(const width of [1920,3840]){
  const live=JSON.parse(read(width===1920?'evidence/sprint/playback.json':'evidence/sprint/playback-4k.json'))
  assert.equal(live.page,published.release.sha256)
  assert.deepEqual(live.size,[width,width*9/16])
  assert.equal(live.cycles,2)
  assert.ok(live.ticks>=2880&&live.maxStep<=6)
  assert.deepEqual(live.issues,[])
  const changes=live.changes.slice(1)
  const byHit=hit=>{
    const ms=changes.filter((v,i)=>(v.cacheHits>live.changes[i].cacheHits)===hit).map(v=>v.intervalMs).sort((a,b)=>a-b)
    assert.ok(ms.length)
    return [ms.length,(ms[(ms.length-1)>>1]+ms[ms.length>>1])/2,ms.at(-1)]
  }
  console.log(JSON.stringify({width,callbacks:live.callbacks,intervals:live.intervalsMs,miss:byHit(false),hit:byHit(true)},
    (_,v)=>typeof v==='number'?Number(v.toFixed(3)):v))
}
