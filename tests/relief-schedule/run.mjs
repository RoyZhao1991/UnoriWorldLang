import assert from 'node:assert/strict';
import {cpus,loadavg,totalmem,release} from 'node:os';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {quality,sequence,checkSetup} from '../mesh-relief/verify.mjs';
import {hash,peers,bind} from '../mesh-relief/build.mjs';
import {resolved} from '../relief-cold/distance.mjs';
import {masked} from '../relief-cold/coverage.mjs';
import {pagesFor,visit} from './page.mjs';
import {summary} from './summary.mjs';

const [mode='audit',dir=join(ROOT,'evidence/relief-schedule'),count='3']=process.argv.slice(2);
const rounds=Number(count);
const patches=process.argv[5]?.split(',')??[];
assert.ok(patches.every(p=>['shadows','bloom','cinema'].includes(p)));
assert.equal(patches.length,new Set(patches).size);
assert.ok(['record','audit','check'].includes(mode)&&[1,2,3].includes(rounds));
const widths=[1920,3840];
const read=path=>JSON.parse(readFileSync(join(dir,path)));
const save=(path,data)=>writeFileSync(join(dir,path),JSON.stringify(data)+'\n',{flag:'wx'});
const gates=new Map();
const order=round=>{
  const list=peers.slice(round).concat(peers.slice(0,round));
  return list.concat(list.toReversed());
};

// Same queue-fence method as orbit-peer/timings. Also time the original
// 16 start-up inputs instead of dropping that prefix. Exactly 112 draws.
async function measure(inputs,reverse){
  const {device,draw,state}=app;
  const q=device.queue,blocks=[];
  const count=()=>globalThis.wl?.renderer.gpuTimes.length??0;
  const before=count();
  let step=0;
  for(const [batch,length] of [[1,16],...(reverse?[[8,8],[1,32]]:[[1,32],[8,8]])]){
    const rows=[];
    for(let i=0;i<length;i++){
      const t=performance.now();
      for(let j=0;j<batch;j++)draw(inputs[step++]);
      const sent=performance.now();
      await q.onSubmittedWorkDone();
      rows.push([sent-t,performance.now()-t,state()]);
    }
    blocks.push({batch,rows});
  }
  if(step!==inputs.length||globalThis.wl&&(wl.trap||wl.lost||wl.renderScale!==1||
    wl.renderer.errors.length)||globalThis.errs?.length)throw Error('invalid frame');
  return {blocks,before,after:count(),contractsAfter:contractCount};
}

for(const w of widths){
  const gate=await quality(w,false,dir,'resolved',resolved);
  assert.equal(gate.summary.eligible,true);
  const previous=JSON.parse(readFileSync(join(ROOT,'evidence/relief-cold/quality-resolved-'+w+'.json')));
  for(const id of peers){
    const {frames,work}=gate.data.engines[id];
    assert.deepEqual(frames,previous.engines[id].frames);
    const prior=previous.engines[id].work;
    if(id==='world'&&patches.length){
      // Only the named diagnostic candidates may omit these archived
      // passes. Preserve order, targets, sample counts, the full mesh,
      // both AO passes, the explicit distance resolve and the output.
      const remove={shadows:[0,1,2],bloom:[12,13,14,15,16,17,18],cinema:[5,6,8,9]};
      const excluded=new Set(patches.flatMap(k=>remove[k]));
      assert.equal(prior.length,20);
      assert.deepEqual(work,prior.filter((_,i)=>!excluded.has(i)));
      continue;
    }
    assert.deepEqual(work,prior);
    assert.equal(work.length,id==='world'?20:5);
    assert.equal(work.filter(p=>p.draws.length===0).length,id==='world'?3:0);
    const draws=work.flatMap(p=>p.draws);
    assert.equal(draws.filter(([k,n,m])=>k==='drawIndexed'&&n===6144&&m===72).length,id==='world'?2:1);
    assert.equal(draws.filter(([,n,m])=>n===3&&m===1).length,id==='world'?16:5);
  }
  const page=pagesFor(w);
  assert.deepEqual(page.info,gate.data.header.info);
  const expected=gate.data.engines.world.frames;
  const header={w,quality:hash(gate.data),frames:hash(expected),sequence,
    page:page.output,removedProbe:page.probe,measure:hash(measure.toString()),bind:hash(bind.toString()),
    visit:hash(visit.toString()),versions:gate.data.header.versions,rounds};
  if(patches.length)header.patches=patches;
  gates.set(w,{header,...page,gate});
  console.log('gate',w,expected.length,gate.summary.eligible,header.frames);
}
if(mode==='check')process.exit(0);
const cpu=()=>cpus().reduce((s,c)=>{
  for(const [k,v] of Object.entries(c.times))s[k]=(s[k]??0)+v;
  return s;
},{});
function validate(run,id,i,gate){
  assert.equal(run.id,id);
  checkSetup(id,run);
  const ref=gate.data.engines[id];
  assert.deepEqual(run.device,ref.device);
  assert.deepEqual(run.features.enabled.toSorted(),ref.features.enabled.toSorted());
  assert.equal(run.contracts,1);assert.equal(run.contractsAfter,1);
  assert.ok(run.before>=0&&run.after>=run.before);
  if(id!=='world')assert.equal(run.after,0);
  assert.deepEqual(run.blocks.map(b=>[b.batch,b.rows.length]),[[1,16],...(i>=3?[[8,8],[1,32]]:[[1,32],[8,8]])]);
  let step=0;
  for(const {batch,rows} of run.blocks)for(const [sent,elapsed,state] of rows){
    step+=batch;
    assert.ok(Number.isFinite(elapsed)&&elapsed>0&&sent>=0&&sent<=elapsed);
    assert.deepEqual(state,ref.frames[step-1].state);
  }
  assert.equal(step,sequence.length);
}

// Coarse process-category snapshots outside all browser visits. No paths or user data.
function background(){
  const groups={};
  const lines=execFileSync('ps',['-A','-o','pcpu=,comm='],{encoding:'utf8'}).trim().split('\n');
  for(const line of lines){
    const [value,...name]=line.trim().split(/\s+/);
    const exe=name.join(' ').split('/').at(-1);
    const group=/^(mds|mdworker|fseventsd)/.test(exe)?'indexing':
      /GPU/.test(exe)?'gpuHelpers':/Chrome/.test(exe)?'chrome':
      /WindowServer/.test(exe)?'windowServer':exe==='node'?'node':'other';
    groups[group]=Math.round(10*((groups[group]??0)+Number(value)))/10;
  }
  return groups;
}
const archive=[];
for(let round=0;round<rounds;round++)for(const w of (round%2?widths.toReversed():widths)){
  const {gate,header,pages}=gates.get(w),ids=order(round);
  const file='round-'+(round+1)+'-'+w+'.json';
  const expected={...header,round:round+1,ids};
  if(mode==='record'){
    assert.ok(!existsSync(join(dir,file)));
    const host={model:cpus()[0].model,cores:cpus().length,totalmem:totalmem(),kernel:release(),node:process.version};
    const t=performance.now();
    const world=masked();
    const compileAndEmitMs=performance.now()-t;
    assert.ok(world.length>0);
    const data={header:expected,host,compileAndEmitMs,utc:new Date().toISOString(),loadavg:loadavg(),cpu:cpu(),background:background(),runs:[]};
    for(const [i,id] of ids.entries()){
      await visit(w,pages,id,async(p,setup)=>{
        const sample=await p.ev('('+measure+')('+JSON.stringify(sequence)+','+(i>=3)+')',120000);
        const run={id,...setup,...sample};
        validate(run,id,i,gate);
        data.runs.push(run);
      });
      console.log(round+1,w,id,'ok');
    }
    Object.assign(data,{end:new Date().toISOString(),cpuEnd:cpu(),backgroundEnd:background()});
    save(file,data);
  }
  const data=read(file);
  assert.deepEqual(data.header,expected);
  assert.deepEqual(data.runs.map(r=>r.id),ids);
  for(const [i,r] of data.runs.entries())validate(r,ids[i],i,gate);
  assert.ok(data.compileAndEmitMs>0&&Date.parse(data.end)>Date.parse(data.utc));
  if(archive.length){
    assert.deepEqual(data.host,archive[0].host);
    assert.ok(Date.parse(data.utc)>=Date.parse(archive.at(-1).end));
  }
  archive.push(data);
}
console.log('Checked',archive.length,'blocks of 6 visits per block');

const result=summary(gates,archive);
for(const row of result.widths)console.log(row.w,row.ratios);
if(mode==='record')save('summary.json',result);
assert.deepEqual(read('summary.json'),result);
