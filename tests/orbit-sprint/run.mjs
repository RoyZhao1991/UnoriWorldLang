import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {loadavg} from 'node:os';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {resources,observe} from '../orbit-peer/observe.mjs';
import {install,trace} from '../orbit-stages/probe.mjs';
import {build,bind,session,sequence} from '../industry-orbit/build.mjs';
import {checkSetup,checkMotion} from '../industry-orbit/verify.mjs';
import {keys} from '../orbit-peer/build.mjs';
import {timed} from '../orbit-peer/timings.mjs';
import {peel} from './peel.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/orbit-sprint')]=process.argv.slice(2);
assert.ok(['--verify','--probe','--time','--audit','--archive','--all','--dry'].includes(mode));
const entry=join(ROOT,'examples/equation-orbit/main.wl');
const started=performance.now();
const stock=compile(entry,{portable:true,verify:validate});
assert.ok(stock.proof.ok);
const plain=webPage(stock),baseMs=performance.now()-started;
const began=performance.now(),{compiled,plan}=peel(stock);
const candidate=webPage(compiled),extraMs=performance.now()-began;
assert.ok(plan&&candidate!==plain);
const widths=[1920,3840];
const now=()=>new Date().toISOString();
function load(){
  let thermal=null;
  if(process.platform==='darwin')thermal=execFileSync('pmset',['-g','therm'],{encoding:'utf8'}).trim();
  return {utc:now(),load:loadavg(),thermal};
}
const hash=v=>digest(JSON.stringify(v));
const read=file=>JSON.parse(readFileSync(file));
function fixture(w){
  const prior=read(join(ROOT,'evidence/sprint-orbit-base/quality-'+w+'.json'));
  const {pages,info}=build(w,false);
  assert.equal(pages.world,plain);
  for(const name of ['wasm','source','formula','controls','driver'])assert.equal(info[name],prior.info[name]);
  assert.deepEqual(prior.world.frames,prior.three.frames);
  assert.deepEqual(prior.keys,sequence);
  pages.peel=candidate;
  const inject=(html,check)=>html.replace('<head>','<head><script>('+install+')();'+
    (check?'('+resources+')();('+observe+')();':'')+'</script>');
  const ids=Object.keys(pages);
  const quality=Object.fromEntries(ids.map(id=>[id,inject(pages[id],true)]));
  const probe=Object.fromEntries(ids.map(id=>[id,inject(pages[id],false)]));
  const header={width:w,info,keys:sequence,plan,reference:hash(prior.world.frames),trace:digest(trace.toString()),
    timed:digest(timed.toString()),pages:ids.map(id=>[id,digest(pages[id]),digest(quality[id]),digest(probe[id])])};
  if(mode==='--archive'){
    // Explicitly request a historical audit, not a current-page match.
    // Allow only the WorldLang host HTML hashes to drift after collection.
    const frozen=read(join(dir,'quality-'+w+'.json')).header;
    assert.equal(frozen.info.world,frozen.pages[0][1]);
    const comparable=h=>({...h,info:{...h.info,world:null},pages:h.pages.map(row=>row[0]==='three'?row:[row[0]])});
    assert.deepEqual(comparable(header),comparable(frozen));
    console.error(JSON.stringify({width:w,archivedWorld:frozen.info.world,currentWorld:header.info.world,
      samePages:hash(header.pages)===hash(frozen.pages)}));
    return {w,header:frozen,ids,ref:prior.world};
  }
  return {w,quality,probe,pages,header,ids,ref:prior.world};
}
const all=widths.map(fixture);
const file=(kind,w)=>join(dir,kind+'-'+w+'.json');
function save(kind,w,data){
  mkdirSync(dir,{recursive:true});
  writeFileSync(file(kind,w),JSON.stringify(data)+'\n',{flag:'wx'});
}
function open(kind,f){
  const data=read(file(kind,f.w));
  assert.deepEqual(data.header,f.header);
  return data;
}
async function visit(f,label,kind,reverse){
  const before=load(),id=label==='three'?'three':'world';
  const page=kind==='time'?f.pages[label]:kind==='quality'?f.quality[label]:f.probe[label];
  let result;
  await session(f.w,{[id]:page},async openPage=>openPage(id,async(p,start)=>{
    const setup=await bind(id,p,f.w,start);
    checkSetup(id,setup);
    assert.deepEqual(setup.device,f.ref.device);
    result={label,before,...setup};
    if(kind==='time'){
      result.samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+reverse+')',120000);
      return;
    }
    const check=kind==='quality';
    if(check)result.bytes=await p.ev('orbitBytes()');
    const raw=await p.ev('('+trace+')(...'+JSON.stringify([sequence,check,f.w])+')',180000);
    const {frames,states,work,ns,request}=raw;
    assert.equal(work.length,sequence.length);
    assert.deepEqual(states,f.ref.frames.map(r=>r.state));
    for(const item of work){
      assert.deepEqual(item.passes,f.ref.passes);
      assert.deepEqual(item,work[0]);
    }
    result.work=work[0];
    result.request=request;
    result.states=hash(states);
    if(check)result.frames=frames;
    else result.ns=ns;
  }));
  result.after=load();
  console.log(now(),kind,f.w,label,result.after.load[0]);
  return result;
}
function checkQuality(f,q){
  assert.deepEqual(q.header,f.header);
  assert.deepEqual(q.runs.map(r=>r.label),f.ids);
  const rejected=[];
  for(const run of q.runs){
    checkSetup(run.label==='three'?'three':'world',run);
    assert.deepEqual(run.device,f.ref.device);
    assert.deepEqual(run.work.passes,f.ref.passes);
    assert.equal(run.work.submits,run.label==='three'?2:1);
    assert.deepEqual(run.work.attachments,[
      {color:[['clear',run.label==='three'?'store':'discard']],depth:null},
      {color:[['clear','store']],depth:null}
    ]);
    assert.equal(run.states,hash(f.ref.frames.map(frame=>frame.state)));
    assert.ok(run.request.requiredFeatures.includes('timestamp-query'));
    assert.ok(run.bytes.complete&&run.bytes.liveBytes>f.w*f.w*9/16*20);
    assert.equal(run.frames.length,sequence.length);
    const misses={hdr:[],rgba:[]};
    for(const [i,frame] of run.frames.entries()){
      for(const [key,expected] of Object.entries(f.ref.frames[i])){
        if(Object.hasOwn(misses,key)&&frame[key]!==expected)misses[key].push(i+1);
        else assert.deepEqual(frame[key],expected);
      }
    }
    if(misses.hdr.length||misses.rgba.length){
      assert.equal(run.label,'peel');
      rejected.push({label:run.label,misses});
    }
  }
  return rejected;
}
if(mode==='--dry'){
  console.log(all.map(f=>f.header.info.world),plan);process.exit(0);
}
if(['--verify','--all'].includes(mode)){
  for(const f of all){
    assert.ok(!existsSync(file('quality',f.w)));
    const runs=[];
    for(const id of f.ids)runs.push(await visit(f,id,'quality'));
    const q={header:f.header,utc:now(),baseMs,extraMs,runs};
    save('quality',f.w,q);
    console.log(JSON.stringify({w:f.w,rejected:checkQuality(f,q)}));
  }
}
const rejected=all.flatMap(f=>checkQuality(f,open('quality',f)));
if(mode==='--verify')process.exit(0);
const labels=rejected.length?['world','three']:['world','three','peel'];
const orders=labels.length===3?
  labels.flatMap(a=>{const [b,c]=labels.filter(x=>x!==a);return [[a,b,c],[a,c,b]];}):
  [['world','three','three','world'],['three','world','world','three']];
for(const kind of ['probe','time']){
  if(!['--audit','--archive','--all','--'+kind].includes(mode))continue;
  for(const f of (kind==='probe'?all:all.toReversed())){
    const q=open('quality',f);
    const schedule=kind==='probe'?orders:[
      ['world','three','three','world'],['three','world','world','three'],
      ...(!rejected.length?[['peel','three','three','peel'],['three','peel','peel','three']]:[])];
    if(!['--audit','--archive'].includes(mode)){
      assert.ok(!existsSync(file(kind,f.w)));
      const data={header:f.header,utc:now(),quality:hash(q),schedule,runs:[]};
      for(const [round,row] of schedule.entries())for(const [i,label] of row.entries())
        data.runs.push(await visit(f,label,kind,!!((round+i)%2)));
      save(kind,f.w,data);
    }
    const data=open(kind,f);
    assert.equal(data.quality,hash(q));
    assert.deepEqual(data.schedule,schedule);
    assert.deepEqual(data.runs.map(r=>r.label),schedule.flat());
    const bins={};
    for(const [j,r] of data.runs.entries()){
      const k=kind==='time'&&j>=8?'vsPeel.':'';
      const s=bins[k+r.label]??={};
      const put=(k,v)=>(s[k]??=[]).push(v);
      const gate=q.runs.find(t=>t.label===r.label);
      checkSetup(r.label==='three'?'three':'world',r);
      assert.deepEqual(r.features.enabled.toSorted(),gate.features.enabled.toSorted());
      assert.deepEqual(r.device,gate.device);
      assert.ok(r.before.utc<r.after.utc&&r.boot>0);
      for(const record of [r.before,r.after]){
        assert.ok(record.load.length===3&&record.load.every(v=>Number.isFinite(v)&&v>=0));
        assert.ok(record.thermal===null||typeof record.thermal==='string');
      }
      put('boot',r.boot);
      if(kind==='probe'){
        assert.deepEqual(r.work,gate.work);
        assert.equal(r.states,gate.states);
        assert.deepEqual(r.request,gate.request);
        assert.equal(r.ns.length,sequence.length*4);
        assert.equal(r.ns[0],0);
        assert.ok(r.ns.every(t=>Number.isSafeInteger(t)&&t>=0));
        for(let i=16;i<sequence.length;i++){
          const [a,b,c,d]=r.ns.slice(i*4,i*4+4);
          assert.ok(a<=b&&c<=d&&a<d);
          if(i%8===0){
            assert.ok(Math.min(a,c)>=Math.max(r.ns[i*4-3],r.ns[i*4-1]));
            const batch=r.ns.slice(i*4,i*4+32);
            put('batchSpan',(Math.max(...batch)-Math.min(...batch))/8e6);
          }
          for(const [key,x] of Object.entries({hdr:b-a,display:d-c,span:Math.max(d,b)-Math.min(a,c),
              overlap:Math.max(0,Math.min(b,d)-Math.max(a,c)),tail:d-b})){
            put(key,x/1e6);if(i%8===0)put('afterFence.'+key,x/1e6);
          }
        }
      }else{
        let index=16;
        const reverse=!!((Math.floor(j/4)+j)%2);
        assert.deepEqual(r.samples.map(x=>x.n),reverse?[8,1]:[1,8]);
        for(const sample of r.samples){
          assert.equal(sample.rows.length,sample.n===1?32:8);
          for(const [cpu,latency,state] of sample.rows){
            index+=sample.n;
            checkMotion(state);
            assert.deepEqual(state,f.ref.frames[index-1].state);
            assert.ok(cpu>=0&&cpu<=latency&&latency>0);
            put(sample.n===1?'single':'batch',latency);
            put(sample.n===1?'submit':'submitPerBatchedFrame',cpu/sample.n);
            put(sample.n===1?'wait':'waitPerBatchedFrame',(latency-cpu)/sample.n);
          }
        }
      }
    }
    const stats=xs=>{
      const sorted=xs.toSorted((a,b)=>a-b),n=xs.length;
      return {n,mean:xs.reduce((a,b)=>a+b,0)/n,median:(sorted[(n-1)>>1]+sorted[n>>1])/2,
        p95:sorted[Math.ceil(n*.95)-1],p99:sorted[Math.ceil(n*.99)-1]};
    };
    const summarize=b=>Object.fromEntries(Object.entries(b).map(([k,v])=>[k,stats(v)]));
    const summary=Object.fromEntries(Object.entries(bins).map(([k,b])=>[k,summarize(b)]));
    for(const s of Object.values(summary))if(s.batch)s.fps=8000/s.batch.mean;
    console.log(JSON.stringify({w:f.w,kind,rejected,summary}));
  }
}
