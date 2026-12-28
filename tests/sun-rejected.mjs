// Exact negative controls for the dynamic mirror-fold experiment. --audit
// confirms the archived rejection. --run writes a new capture and fails on
// differences or regressions. Neither mode modifies the production compiler.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {pairedTiming} from './paired-timing.mjs';
import {digest} from './scatter-beam.mjs';
import {validate} from '../verify/index.mjs';
import {restoreOpticalInputs} from './optical-previous.mjs';

const dir=join(ROOT,'evidence/sun-rejected'),entry=join(ROOT,'acceptance/07/mirror-fold.wl');
const width=1920,keys=['KeyD','KeyV','KeyD','KeyH'];
const traces={
  suncenter:'d60e90d02457d3042b5d44f3939d68a5031be17c16cc79116df0f292cedc0889',
  sunaxis:'bb4f560ba961eddb409b96855c3f8e8d893b57f7244e0e2f4afc3f5b88797197'
};
const [mode,alt,file,...rest]=process.argv.slice(2);
const archive=mode==='--audit';
assert.ok(!rest.length&&(archive?alt===undefined:mode==='--run'&&Object.hasOwn(traces,alt)&&file&&!existsSync(file)),
  'use --audit or --run suncenter|sunaxis NEW_CAPTURE.json');

// Use separate, cold imports for both variants, exactly as for the captures.
async function build(name){
  const tmp=mkdtempSync(join(tmpdir(),'wl-fold-'));
  try{
    for(const path of ['src','lib','runtime','verify','tests/focus.mjs','wl.mjs','package.json','LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md'])
      cpSync(join(ROOT,path),join(tmp,path),{recursive:true});
    restoreOpticalInputs(tmp);
    if(name!=='baseline')
      execFileSync('git',['apply','-'],{cwd:tmp,input:readFileSync(join(dir,name+'.patch'))});
    const {compile,implicitSolarStore}=await import(pathToFileURL(join(tmp,'src/compile.mjs')));
    const {webPage}=await import(pathToFileURL(join(tmp,'src/web.mjs')));
    const start=performance.now(),c=compile(entry,{portable:true,verify:validate,[implicitSolarStore]:true});
    const ms=performance.now()-start;
    assert.ok(c.proof.ok&&!c.meta.universe.adaptive&&c.meta.cinema.raySunPaths===9);
    const page=webPage(c,undefined,{uniformRayNodes:false});
    return {ms,page,info:{source:digest(readFileSync(entry)),wasm:digest(c.wasm),page:digest(page),
      bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)}};
  }finally{rmSync(tmp,{recursive:true,force:true});}
}

let control;
for(const id of archive?Object.keys(traces):[alt]){
  const raw=readFileSync(join(dir,id+'-1920.json'));
  assert.equal(digest(raw),traces[id]);
  const original=JSON.parse(raw),names=['baseline',id],pages={},info={},compileMs={};
  for(const name of names){
    const b=await build(name);
    pages[name]=b.page;info[name]=b.info;compileMs[name]=b.ms;
  }
  assert.deepEqual(info,original.info);
  assert.notEqual(info.baseline.page,info[id].page);
  const diffs=[];
  const {measure,check}=pairedTiming({names,pages,info,compileMs,keys,faces:16,
    resources(_,s,a){assert.equal(s.gpu,a.gpu);assert.equal(s.host,a.host);assert.ok(s.first>0);},
    compare(d,k){diffs.push({k,...d});}
  });
  const data=archive?original:await measure(width);
  if(!archive)writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  const report=check(data,width),a=report.baseline,b=report[id];
  for(const name of names){
    assert.ok(report.compileMs[name]>0);
    assert.equal(report[name].latency.n,128);
    const many=data.runs.filter(r=>r.id===name).flatMap(r=>r.samples).filter(s=>s.n===8);
    assert.equal(many.reduce((n,s)=>n+s.n*s.rows.length,0),128);
    const frames=data.shots.map(x=>[x[name].hdr,x[name].rgba]);
    assert.deepEqual(frames[0],frames[4]);assert.deepEqual(frames[1],frames[3]);
    for(const k of [0,1])assert.equal(new Set(frames.map(x=>x[k])).size,3);
  }
  const rejected=[];
  if(diffs.length)rejected.push('image');
  if(b.fps<a.fps)rejected.push('throughput');
  for(const k of ['median','p95','p99'])if(b.latency[k]>a.latency[k])rejected.push(k);
  if(archive){
    const baseline=data.shots.map(x=>x.baseline);
    control??=baseline;
    assert.deepEqual(baseline,control);
    const mismatch={hdr:{changed:147,max:.28125,ulps:16},rgba:{changed:4,max:1,ulps:1}};
    assert.deepEqual(report.deltas,id==='suncenter'?[{},mismatch,{},mismatch,{}]:[{},{},{},{},{}]);
    assert.deepEqual(rejected,id==='suncenter'?['image']:['throughput','median','p95','p99']);
  }else if(rejected.length)process.exitCode=1;
  console.log(JSON.stringify({id,archive,rejected,ratio:b.fps/a.fps,...report}));
}
