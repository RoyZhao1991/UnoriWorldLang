import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {load,read} from './pack.mjs';
import assert from 'node:assert/strict';

const history=process.argv.includes('--history'),kernel=process.argv.includes('--kernel');
const rounds=kernel?Number(process.env.WL_ROUNDS??2):4;
const dir=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/'+(history?'history/':''),import.meta.url)));
const q=read(join(dir,'quality.json.gz')),p=kernel?null:read(join(dir,'probe.json.gz'));
const runs=load(read(join(dir,'cycles.json.gz')));
const sameProgram=({source,fonts,wasm})=>({source,fonts,wasm});
const sameBuild=m=>({...sameProgram(m),files:m.files});
if(!process.argv.includes('--recorded')){
  assert.ok(process.env.WL_GLYPH_DIR,'set WL_GLYPH_DIR or pass --recorded');
  const {build}=await import('./tools.mjs'),{trace}=await import('./trace.mjs');
  assert.deepEqual(sameBuild((await build()).meta),sameBuild(q.meta));
  if(p)assert.deepEqual(sameBuild((await build(trace)).meta),sameBuild(p.meta));
}
if(p)assert.deepEqual(sameProgram(q.meta),sameProgram(p.meta));
assert.deepEqual(q.differences,[]);
assert.equal(q.runs.length,10);
if(p)assert.equal(p.runs.length,4);
assert.equal(runs.length,rounds*4);
for(const r of [...q.runs,...(p?.runs??[]),...runs]){
  assert.equal(r.info.agent,q.runs[0].info.agent);
  assert.deepEqual(r.info.adapter,q.runs[0].info.adapter);
  assert.equal(r.info.adapter.fallback,false);
  assert.ok(!r.info.lost&&!r.info.trap);
  assert.deepEqual(r.info.errors,[]);
  assert.deepEqual(r.info.issue,[]);
  assert.deepEqual(r.info.f,q.runs[0].info.f);
  assert.deepEqual(r.info.f.map(f=>f.slice(1)),[['500','loaded'],['550','loaded']]);
  assert.deepEqual(r.info.f.map(f=>f[0]),['"Unori Sans 02"','"Unori Sans 02"']);
  assert.equal(r.info.memory.fieldBytes,3*768**2*16);
  assert.equal(r.info.width,r.width);
  assert.equal(r.info.height,r.width*9/16);
}
function metric(values){
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  assert.ok(n>0&&a.every(x=>Number.isFinite(x)&&x>=0));
  const at=p=>a[Math.ceil(p*n)-1];
  return {n,p50:(a[n>>1]+a[(n-1)>>1])/2,p95:at(.95),p99:at(.99),max:a.at(-1)};
}
function timed(list){
  const rows=list.flatMap(d=>d.rows),changes=list.flatMap(d=>d.switches.map(s=>d.rows[s.step-1]));
  const report=a=>({cpu:metric(a.map(r=>r[1])),complete:metric(a.map(r=>r[2])),
    after:metric(a.map(r=>r[2]-r[1])),raf:metric(a.map(r=>r[3])),wallGap:metric(a.map(r=>r[4])),
    over34:a.filter(r=>r[3]>=34).length});
  const sw=list.flatMap(d=>d.switches.map(s=>({s,row:d.rows[s.step-1]})));
  const where=predicate=>report(sw.filter(({s})=>predicate(s)).map(x=>x.row));
  return {ready:sw.filter(x=>x.s.ready).length,first:report(list.map(d=>d.rows[d.switches[0].step-1])),
    changes:report(changes),cached:where(s=>s.cache),unseen:where(s=>!s.cache),visible:where(s=>s.step>=960&&s.step<1224),
    all:report(rows),cold:metric(list.map(d=>d.info.navigationMs)),
    cadence:metric(list.map(d=>1000*d.rows.length/(d.end-d.start))),
    heapMiB:metric(list.map(d=>d.heap.usedSize/2**20)),backingMiB:metric(list.map(d=>d.heap.backingStorageSize/2**20))};
}
if(history){
  const {runs:labels}=read(join(dir,'labels.json.gz'));
  assert.deepEqual(labels.map(r=>r.mode),['base','next','blocked']);
  assert.equal(labels[0].rows.length,21);
  assert.equal(new Set(labels[0].rows.map(r=>r.text)).size,6);
  assert.deepEqual(labels[0].rows,labels[1].rows);
  assert.deepEqual(labels[0].rows,labels[2].rows);
  assert.equal(labels[0].hits.at(-1),0);
  assert.ok(labels[1].hits.at(-1)>0);
  assert.equal(labels[2].hits.at(-1),0);
}
const summary={};
const frozen=r=>({fields:r.fields,outputs:r.outputs,first:r.first,final:r.finalState,
  changes:r.switches.map(({cache,ready,...x})=>x),draws:r.rows.map(r=>r[5])});
for(const width of [1920,3840]){
  for(const mode of ['regular','resize','sync']){
    const pick=(id,m)=>q.runs.find(r=>r.width===width&&r.id===id&&r.mode===m);
    const a=pick('base',mode==='sync'?'resize':mode),b=pick('next',mode);
    assert.equal(a.frames.length,mode==='regular'?29:12);
    assert.deepEqual(a.frames,b.frames);
    assert.equal(b.hits.at(-1)[0]>0,mode!=='sync');
    for(const f of a.frames){
      assert.equal(f.width,mode!=='regular'&&f.beat>=569?1440:width);
      assert.equal(f.height,f.width*9/16);
      assert.equal(f.samples,4);
      assert.equal(f.count,12288);
      assert.equal(f.field,768);
      assert.ok(f.coverage>0&&!f.outputs.status&&!f.outputs.fault);
      assert.equal(f.text,String(f.outputs.degree));
      for(const k of ['points','profile','grid','state','hdr','rgba'])assert.match(f[k],/^[0-9a-f]{64}$/);
    }
  }
  if(p){
    const [a,b]=['base','next'].map(id=>p.runs.find(r=>r.width===width&&r.id===id));
    assert.deepEqual(a.resources,b.resources);
    assert.equal(a.resources.complete,true);
    assert.deepEqual(a.draws.map(([i,t,,s])=>[i,t,s]),b.draws.map(([i,t,,s])=>[i,t,s]));
    assert.deepEqual(a.matches.map(r=>r.slice(0,2)),b.matches.map(r=>r.slice(0,2)));
    for(const r of [a,b]){
      assert.equal(r.fields.length,32);
      assert.ok(r.fields.every(x=>x[1]===768**2*16));
      assert.deepEqual(r.issues,[]);assert.deepEqual(r.errors,[]);
      assert.equal(r.matches.length,29);
      assert.equal(r.draws.length,30);
    }
  }
  const group=runs.filter(r=>r.width===width).sort((x,y)=>x.utc.localeCompare(y.utc));
  const result=summary[width]={};
  for(const [i,d] of group.entries()){
    assert.deepEqual(sameBuild(d.meta),sameBuild(q.meta));
    assert.equal(d.round,i>>1);
    assert.equal(d.id,(i%2===Number((i>>1)%2!==Number(width===3840)))?'base':'next');
    assert.deepEqual(d.info.memory,group[0].info.memory);
    assert.deepEqual(d.issues,[]);assert.deepEqual(d.errors,[]);
    assert.deepEqual(frozen(d),frozen(group[0]));
    assert.equal(d.rows.length,1300);
    assert.equal(d.outputs.length,1300);
    assert.equal(d.switches.length,29);
    assert.equal(d.fields.length,35);
    const slot=n=>d.fields.indexOf(n);
    assert.ok(d.outputs.every((v,k)=>v.length===35&&v[slot('beat')]===k+1&&!v[slot('fault')]&&!v[slot('status')]));
    assert.ok(d.rows.every(([k,submit,done,gap,wall,draw],j)=>k===j+1&&submit>0&&done>=submit&&gap>0&&wall>0&&draw===1));
    assert.ok(d.switches.every(s=>String(d.outputs[s.step-1][slot('degree')])===s.text));
  }
  for(const id of ['base','next']){
    const pick=group.filter(d=>d.id===id);
    assert.equal(pick.length,rounds);
    result[id]={...timed(pick),rounds:pick.map(d=>timed([d]))};
  }
}
console.log(JSON.stringify(summary,(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v,2));
