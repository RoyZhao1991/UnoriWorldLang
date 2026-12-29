// Summarize only the observed change events, retaining the independent, timed
// release run separately. Run with no argument to audit the archived evidence.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const read=file=>JSON.parse(readFileSync(file))
const archive='evidence/ink-edge/changes.json',dir=process.argv[2]
const records=dir?[]:read(archive)
const precision=(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v
const summarize=a=>{
  a=[...a].sort((x,y)=>x-y)
  assert.ok(a.length&&a.every(v=>Number.isFinite(v)&&v>=0))
  const n=a.length
  return {n,p50:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(.95*n)-1],max:a.at(-1)}
}
function reduce(profile){
  const {utc,browser,size,release,instrumented,events,signals,issues,rows}=profile
  assert.deepEqual(issues,[])
  assert.ok(rows.every(r=>!r.status&&!r.fault&&r.text===String(r.degree)))
  const [first,...rest]=rows,changes=[],steady=[]
  for(const [i,r] of rest.entries()){
    if(!r.reads.length){steady.push(r.cpu);continue}
    assert.equal(r.reads.length,1)
    const [ink]=r.reads
    assert.equal(ink.name,'figure')
    assert.equal(ink.status,1)
    assert.equal(ink.text,r.text)
    const kind=ink.hit?'reused':ink.prefetched?'prepared':'foreground'
    const {beat,text,bytes,cpu,layout,distance,expand,match,upload,progress}=r
    changes.push({beat,text,kind,bytes,cpu,layout,sample:ink.sample,distance,expand,match,upload,
      progress,previousLock:rows[i].uniforms[3],lock:r.uniforms[3]})
  }
  return {utc,browser,size,release,instrumented,events,first:{start:first.start,cpu:first.cpu,
    reads:first.reads.length,figureReads:first.readsTotal,firstMeasurements:signals?.slice(0,3)},
    steady:summarize(steady),changes}
}
for(const width of [3840,1920]){
  const suffix=width===3840?'-4k':''
  for(const old of [true,false]){
    const root='evidence/'+(old?'2534d57/':'')
    const page=read(root+'form-order.json')
    const real=read(root+'sprint/playback'+suffix+'.json')
    assert.equal(real.page,page.release.sha256)
    assert.equal(real.cycles,2)
    assert.ok(real.ticks>=2880&&real.maxStep<=6)
    assert.deepEqual(real.issues,[])
    const gaps=real.changes.slice(1).map(e=>e.intervalMs)
    const filename=(old?'base':'after')+(width===3840?'':'hd')+'.json'
    if(dir)records.push(reduce(read(join(dir,filename))))
    const p=records.find(r=>r.size[0]===width&&r.release===real.page)
    assert.ok(p&&p.changes.length>=25)
    assert.deepEqual(p.size,real.size)
    assert.ok(p.changes.every(r=>r.bytes===768*768*16))
    const group={}
    for(const tag of ['foreground','prepared','reused']){
      const a=p.changes.filter(r=>r.kind===tag)
      if(a.length)group[tag]=summarize(a.map(r=>r.cpu))
    }
    const firstUse=p.changes.filter(r=>r.kind!=='reused')
    const visible=p.changes.filter(r=>r.beat>1032&&r.beat<1224)
    console.log(JSON.stringify({width,old,first:p.first.cpu,steady:p.steady.p50,
      real:summarize(gaps),overTwoTicks:gaps.filter(ms=>ms>2000/60).length,all:real.intervalsMs,
      stage:group,uncached:summarize(firstUse.map(r=>r.cpu)),changes:p.changes.length,
      hidden:p.changes.filter(r=>r.beat<870).length,visible:visible.map(r=>[r.beat,r.previousLock,r.lock])},precision))
  }
}
assert.equal(records.length,4)
if(dir)writeFileSync(archive,JSON.stringify(records,precision,2)+'\n',{flag:'wx'})
