// Reproduce the final checkpoint of the interleaved queues. All intermediate
// ticks and previous readbacks must also match the archived experiment.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {toolchain} from './architecture-build.mjs';
import {file} from './architecture-replay.mjs';
import {replay,runBatch} from './beam-cost.mjs';
import {openPages} from './scatter-beam.mjs';
import {frame,diff,stats} from './grazing-replay.mjs';

const ids=['previous','current'],archive=join(ROOT,'evidence/grazing');
export const sequence=Array.from({length:18},(_,i)=>({n:i<9?1:8,order:([0,3,5,6].includes(i%9%8)===(i<9))?ids:ids.toReversed()}));
const read=path=>JSON.parse(readFileSync(path));
async function capture({name,h,rows},pages){
  const w=h*16/9,shots={},cfg=JSON.stringify({name,width:w,height:h,warmup:0,frames:8});
  let state;
  const changes={};
  await openPages(w,pages,async open=>open('previous',a=>open('current',async b=>{
    const active={previous:a,current:b};
    for(const [index,row] of rows.entries()){
      const {i,key,g}=row,p=active[key],group=sequence[i];
      assert.equal(i,Math.floor(index/2));assert.equal(key,group.order[index%2]);assert.equal(g.n,group.n);
      const sample=await p.ev('('+runBatch+')('+cfg+','+g.n+')',90000);
      for(const k of ['frames','bytes','triangles','adapter','browser'])assert.deepEqual(sample[k],g[k]);
      assert.deepEqual(await p.ev('[wl.hash(),wl.world.metrics().ticks]'),row.state);
      if(i===2||i===5)assert.deepEqual(await p.ev('('+replay+')(0,'+w+','+h+')',90000),row.shot);
      if(i!==17)continue;
      const {hdr,rgba,...metrics}=await p.ev('(wl.step(0),('+frame+')(0,'+w+'))',90000);
      state??=metrics;assert.deepEqual(metrics,state);
      shots[key]={hdr,rgba};assert.deepEqual(shots[key],row.shot);
    }
    for(const k of ['hdr','rgba'])changes[k]=shots.previous[k]===shots.current[k]?[]:await diff([a,b],k);
  })));
  return {name,h,...state,...shots,changes};
}
export function verifyTail({name,h,rows},tail=read(join(archive,name+'-'+h+'-tail.json'))){
  assert.equal(rows.length,sequence.length*2);
  assert.deepEqual([tail.name,tail.h,tail.ticks],[name,h,144]);
  assert.ok(!tail.adapter.fallback&&tail.wasm>0);
  const before=read(join(archive,name+'-'+h+'-1.json')).runs[0].groups[0];
  assert.equal(tail.wasm,before.after.wasm);
  for(const [j,row] of rows.slice(-2).entries()){
    assert.deepEqual([row.i,row.key],[17,sequence[17].order[j]]);
    assert.deepEqual([tail.state,tail.ticks],row.state);
    assert.deepEqual([tail.faces,tail.bytes,tail.adapter],[row.g.triangles,row.g.bytes,row.g.adapter]);
    assert.deepEqual(tail[row.key],row.shot);
  }
  const result={name,h,ticks:tail.ticks};
  for(const k of ['hdr','rgba']){
    for(const id of ids)assert.match(tail[id][k],/^[a-f0-9]{64}$/);
    const m=result[k]=stats(tail.changes[k],k,h*16/9);
    assert.equal(!m.changed,tail.previous[k]===tail.current[k]);
    assert.ok(m.ulps<=1,'more than one representable step');
  }
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const record=process.argv[2]==='record',dest=process.argv[3]??archive;
  const previous=await toolchain(),current=await toolchain(ROOT,{historical:false});
  if(record){
    assert.ok(process.argv[3],'supply a new output directory for the replay');
    mkdirSync(dest,{recursive:true});
  }
  for(const h of [2160,1080])for(const name of ['breakwater','veil']){
    const pair={previous:previous.build(file(name)),current:current.build(file(name))};
    const data=read(join(archive,name+'-'+h+'-paired.json')),path=join(dest,name+'-'+h+'-tail.json');
    assert.deepEqual([data.name,data.h],[name,h]);
    for(const key of ids)assert.deepEqual(pair[key].info,data.info[key]);
    if(record)assert.ok(!existsSync(path),'output already exists: '+path);
    const tail=record?await capture(data,{previous:pair.previous.page,current:pair.current.page}):read(path);
    if(dest!==archive)assert.deepEqual(tail,read(join(archive,name+'-'+h+'-tail.json')));
    console.log(JSON.stringify(verifyTail(data,tail)));
    if(record)writeFileSync(path,JSON.stringify(tail)+'\n',{flag:'wx'});
  }
}
