// Exact frame, HUD and storage comparisons for every acceptance page
// changed by the scheduling work. This is a correctness run, never timed.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {overlay,ROOT} from './util.mjs';
import {openPages} from './scatter-beam.mjs';
import {digest} from './pick-engines-model.mjs';
import {replay} from './pick-history.mjs';

const before=JSON.parse(readFileSync(join(ROOT,'evidence/pick/before-pages.json')));
const after=JSON.parse(readFileSync(join(ROOT,'evidence/portable70.json'))).results;
const ids=[...Object.keys(before),'09.01-hdr','09.02-hdr','02.07-hdr'];
const width=640,height=360;
const hits=[524800,0,1048575,301699,301699,-1,-1,524800];
const points=[[0,0],[-512,-512],[511,511],[131,-218],[384,0],[.4,.4],[1024,0],[0,0]]
  .map(([x,y],i)=>({cursor:[x/512,y/512],active:i!==4}));
const inputs=id=>id.startsWith('09.01')?points:[{},{},{}];
function build(ids){
  const result={};
  for(const id of ids){
    const file=join(ROOT,'acceptance',id.slice(0,2),id.slice(0,5)+'.wl');
    // The 22 originals have no temporal target. Each extra composition
    // exercises the standard cinema path with the same workload.
    const opts={portable:true};
    if(id.endsWith('-hdr'))opts.readFile=overlay({[file]:s=>s+'\ncinema {contrast:1.0}\n'});
    const c=compile(file,opts);
    result[id]={page:webPage(c),release:digest(webPage(compile(file,{...opts,release:true}))),schema:digest(JSON.stringify(c.meta.compute))};
  }
  return result;
}
const old=replay('initial',`
import {join} from 'node:path';
import {compile} from './src/compile.mjs';
import {webPage} from './src/web.mjs';
import {overlay,ROOT} from './tests/util.mjs';
import {digest} from './tests/pick-engines-model.mjs';
console.log(JSON.stringify((${build})(${JSON.stringify(ids)})));
`),live=build(ids);
const pages={},builds={};
for(const id of ids){
  const a=old[id],b=live[id];
  assert.equal(a.schema,b.schema,id);
  if(!id.endsWith('-hdr')){
    assert.equal(a.release,before[id],id);
    assert.equal(b.release,after.find(r=>r.id===id).sha256,id);
  }
  pages[id+'-old']=a.page;pages[id+'-live']=b.page;
  builds[id]={old:digest(a.page),live:digest(b.page),release:[a.release,b.release],schema:a.schema};
}

async function sample(inputs,hdr,w,h){
  const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),
    n=>n.toString(16).padStart(2,'0')).join('');
  const text=new TextEncoder(),rows=[];
  for(const input of inputs){
    if('cursor' in input)wl.io.write(input);
    await wl.step(1);
    const rgba=await wl.pixels(0),m=wl.world.metrics();
    if(wl.trap||wl.lost||wl.recovered||wl.renderScale!==1||rgba.length!==w*h*4)throw Error('unexpected playback');
    const svg=document.getElementById('hud').outerHTML;
    const row={state:wl.hash(),tick:m.ticks,outputs:wl.io?.read?.()??{},rgba:await sha(rgba),
      hud:await sha(text.encode(svg)),gpu:m.gpuKnownBytes,clock:m.bytes.clock??null,storage:m.bytes.storage,wasm:m.wasmBytes};
    if(hdr){
      const c=wl.world.cinema;
      if(c.save().patch.taa!==0)throw Error('TAA already enabled');
      const n=c.stats.frames;
      let saved;
      // Read the last history target without drawing an extra frame.
      c.set({taa:.5});
      try{saved=c.snapshot();}finally{c.set({taa:0});}
      const frame=(await saved).temporal;
      if(frame.w!==w||frame.h!==h||frame.image.length!==w*h*8||c.stats.frames!==n)throw Error('unexpected HDR target');
      row.hdr=await sha(frame.image);
    }
    const g=await wl.world.compute.snapshot();
    row.steps=g.steps;row.buffers=await Promise.all(g.data.map(v=>v===null?null:sha(v)));
    rows.push(row);
  }
  return {rows,adapter:wl.world.metrics().adapter};
}

function check(id,a,b){
  assert.deepEqual(a.adapter,b.adapter);
  assert.equal(a.rows.length,inputs(id).length);
  assert.equal(b.rows.length,a.rows.length);
  if(id.endsWith('-hdr')&&id!=='09.01-hdr'){
    for(const key of ['hdr','rgba'])assert.ok(new Set(b.rows.map(row=>row[key])).size>1,id+' static '+key);
  }
  if(id.startsWith('09.01'))assert.equal(new Set(b.rows.map(row=>row.hud)).size,5);
  for(const [i,x] of a.rows.entries()){
    const y=b.rows[i],telemetry=id==='10.01';
    assert.equal(x.clock,null);
    assert.ok([0,16].includes(y.clock));
    assert.equal(y.gpu,x.gpu+y.clock,id);
    if(id.startsWith('09.01')){
      assert.equal(y.clock,0);assert.equal(y.outputs.hit[0],hits[i]);
    }
    if(telemetry){
      assert.equal(y.clock,16);
      for(const r of [x,y])assert.ok(Object.values(r.outputs).flat().every(Number.isFinite));
    }
    assert.ok(y.buffers.length>0);
    const values=[y.rgba,y.hud,...y.buffers.filter(v=>v!==null)];
    if(id.endsWith('-hdr'))values.push(y.hdr);
    for(const value of values)assert.match(value,/^[a-f0-9]{64}$/);
    // 10.01 publishes actual wall-clock timings, heap use and the newly
    // counted step uniform. Preserve both samples, including state hashes.
    const equivalent=r=>{
      const {clock,gpu,state,outputs,...rest}=r;
      return telemetry?rest:{state,outputs,...rest};
    };
    assert.deepEqual(equivalent(x),equivalent(y),id+' frame '+i);
  }
}
const [mode,file=join(ROOT,'evidence/pick/playback.json')]=process.argv.slice(2);
assert.ok(['--audit','--run'].includes(mode));
const header={builds,width,height,points,probe:digest(sample.toString())};
if(mode==='--run'){
  const results={};
  await openPages(width,pages,async visit=>{
    for(const id of ids){
      const run=which=>visit(id+'-'+which,p=>p.ev('('+sample+')('+[JSON.stringify(inputs(id)),id.endsWith('-hdr'),width,height].join(',')+')',60000));
      const a=await run('old'),b=await run('live');
      check(id,a,b);
      results[id]={a,b};
      console.error(id,'ok');
    }
  });
  writeFileSync(file,JSON.stringify({header,results})+'\n',{flag:'wx'});
}
const data=JSON.parse(readFileSync(file));
assert.deepEqual(data.header,header);assert.deepEqual(Object.keys(data.results),ids);
for(const [id,{a,b}] of Object.entries(data.results))check(id,a,b);
console.log(JSON.stringify({programs:ids.length,frames:ids.reduce((n,id)=>n+inputs(id).length,0),hdr:ids.filter(id=>id.endsWith('-hdr')).reduce((n,id)=>n+inputs(id).length,0)}));
