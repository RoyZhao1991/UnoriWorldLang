import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {session,bind,peers,hash,capture,controls} from '../mesh-relief/build.mjs';
import {checkSetup,passes} from '../mesh-relief/verify.mjs';
import {checkMotion} from '../industry-orbit/verify.mjs';
import {compose} from './coverage.mjs';
import {install} from './tap.mjs';

const w=1920;
const trials=[
  {phase:'boot',method:'encoder',iterations:5,gap:0},
  {phase:'dynamic',method:'serial',iterations:2,gap:0},
  {phase:'dynamic',method:'serial',iterations:2,gap:600}
];
const variants=['native','control','opaque'];
function pageSet(variant,trial){
  const {pages}=compose(w,true,variant);
  const {phase,method,iterations}=trial;
  const script=`<script>(${install})("${method}",${iterations},"${phase}");</script>`;
  for(const id of peers)pages[id]=pages[id].replace('<head>','<head>'+script);
  return pages;
}
const reverse=(seq,round)=>round?[...seq].reverse():seq;
function validate(record,trial,variant){
  const {id,setup,replay,snap,errors,elapsed}=record;
  checkSetup(id,setup);
  assert.deepEqual(errors,[]);
  if(trial.gap)assert.ok(elapsed>=trial.gap-1);
  const {original,index,trace,copies,after,contract}=replay;
  assert.ok(index>=0);
  assert.equal(copies.length,trial.iterations);
  assert.equal(contract>0,id!=='world'&&variant!=='native');
  assert.deepEqual(original[index].trace,trace);
  for(const row of original){
    const {colors,bindings,depth}=row.trace;
    assert.deepEqual(colors.map(c=>c.map(v=>Array.isArray(v)?v.slice(1):v).slice(0,3)),
      ['rg11b10ufloat','rg16float'].map(fmt=>[[fmt,w,w*9/16,4],[fmt,w,w*9/16,1],'clear']));
    assert.deepEqual(depth.slice(1),['clear',0]);
    assert.deepEqual(depth[0].slice(1),['depth32float',w,w*9/16,4]);
    assert.deepEqual(bindings.filter(r=>r[0].startsWith('draw')).map(r=>[r[1],r[2]??1]),[[6144,72],[3,1]]);
  }
  if(trial.phase==='boot'){
    assert.equal(index,0);assert.equal(snap,null);
  }else{
    assert.equal(index,original.length-1);
    assert.deepEqual(checkMotion(snap.state),controls()(''));
    assert.equal(snap.hdr,original[index].hdr);
    assert.ok(snap.peak>1&&snap.coverage===w*w*9/16);
  }
  for(const item of [original[index],...copies]){
    const {rgb,z,both,sky,mixed,interior}=item.toAfter;
    for(const value of Object.values(item.toAfter))assert.ok(Number.isInteger(value)&&value>=0&&value<=w*w*9/16);
    assert.equal(rgb+z-both,sky+mixed+interior);
    assert.ok(both<=rgb&&both<=z);
    assert.equal(rgb===0,item.hdr===after.hdr);
    assert.equal(z===0,item.distance===after.distance);
  }
}
async function measure(pages,order,trial,variant){
  const rows=[];
  await session(w,pages,async open=>{
    for(const id of order)await open(id,async(p,t)=>{
      const setup=await bind(id,p,w,t);
      await p.ev('work();true');
      const elapsed=trial.gap?await p.ev(`(async()=>{const start=performance.now();await new Promise(done=>setTimeout(done,${trial.gap}));return performance.now()-start})()`):0;
      let snap=null;
      if(trial.phase==='dynamic'){
        assert.equal(await p.ev('armReplay()'),true);
        snap=await capture(p,w,'');
        passes(w,id,await p.ev('work()'));
      }
      const replay=await p.ev('replayScene()',90000);
      const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
      const row={id,setup,elapsed,snap,replay,errors};
      validate(row,trial,variant);
      rows.push(row);
    });
  },process.env.WL_PEER_MODULES);
  return rows;
}
const [mode,dir=join(ROOT,'evidence/relief-cold')]=process.argv.slice(2);
assert.ok(['record','audit'].includes(mode));
const summary=[];
for(const round of [0,1])for(const [k,trial] of trials.entries()){
  for(const variant of reverse(variants,round)){
    const order=reverse(peers,round),pages=pageSet(variant,trial);
    const header={round,trial,variant,order,pages:hash(pages),probe:hash(measure.toString())};
    const file=join(dir,'cold-'+round+'-'+k+'-'+variant+'.json');
    if(mode==='record'&&!existsSync(file)){
      mkdirSync(dir,{recursive:true});
      const rows=await measure(pages,order,trial,variant);
      writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),header,rows})+'\n',{flag:'wx'});
    }
    const saved=JSON.parse(readFileSync(file));
    assert.deepEqual(saved.header,header);
    assert.deepEqual(saved.rows.map(r=>r.id),order);
    for(const row of saved.rows){
      validate(row,trial,variant);
      const {copies,original,index}=row.replay;
      const frames=[original[index],...copies].map(f=>f.toAfter);
      summary.push({round,k,variant,id:row.id,frames});
    }
    console.log(round,k,variant,summary.slice(-3).map(x=>x.id+' '+x.frames.map(r=>r.rgb).join('/')).join(' '));
  }
}
for(const variant of variants)for(let k=0;k<trials.length;k++){
  const x=summary.filter(s=>s.variant===variant&&s.k===k);
  const records=x.flatMap(s=>s.frames);
  console.log(JSON.stringify({variant,k,original:x.map(s=>s.frames[0].rgb),
    maxRGB:Math.max(...records.map(r=>r.rgb)),maxDistance:Math.max(...records.map(r=>r.z)),
    nonIdentical:records.filter(r=>r.rgb).length,n:records.length}));
}
