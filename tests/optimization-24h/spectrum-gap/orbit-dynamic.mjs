// Match the real sky program, then alter only its camera declaration.
// Check the final grade binding rather than inferring the frame buffer
// from a write size. Direct WGSL modules and all content stay unchanged.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {load} from './changed.mjs';
import {compile,defaultRead} from './ref/src/compile.mjs';
import {validate} from './ref/verify/index.mjs';
import {ROOT} from './ref/tests/util.mjs';
import {hash,session,capture,controls} from './ref/tests/mesh-relief/build.mjs';
import {sequence,bind} from './ref/tests/industry-orbit/build.mjs';
import {checkMotion,checkSetup} from './ref/tests/industry-orbit/verify.mjs';
const [action='audit',width='1920',group='motion']=process.argv.slice(2);
const w=Number(width);
assert.ok([1920,3840].includes(w));
assert.ok(['record','audit','check'].includes(action));assert.match(group,/^[a-z]+$/);
process.env.WL_PROFILE_CADENCE='64';
function observeFrame(){
  const groups=new WeakMap(),p=GPUDevice.prototype,g=p.createBindGroup;
  const enc=GPURenderPassEncoder.prototype,set=enc.setBindGroup;
  let frame;
  p.createBindGroup=function(desc){
    const b=g.call(this,desc);
    const data=desc.entries.find(x=>x.binding===0)?.resource?.buffer;
    if(data?.size===448)groups.set(b,data);
    return b;
  };
  enc.setBindGroup=function(i,group){
    if(i===0&&groups.has(group))frame=groups.get(group);
    return set.apply(this,arguments);
  };
  const q=GPUQueue.prototype,send=q.submit,copy=q.writeBuffer;
  let list=[],submits=0;
  q.submit=function(){submits++;return send.apply(this,arguments);};
  q.writeBuffer=function(b,offset,src,start=0,n=undefined){
    if(b.size===448)list.push([b,offset,n===undefined?src.byteLength-start*(src.BYTES_PER_ELEMENT??1):n*(src.BYTES_PER_ELEMENT??1)]);
    return copy.apply(this,arguments);
  };
  globalThis.frameUpdates=()=>{
    if(!frame)throw Error('No bound frame');
    const writes=list.filter(x=>x[0]===frame).map(x=>x.slice(1));
    const other=list.length-writes.length;
    const result={writes,other,submits};
    submits=0;list=[];return result;
  };
}
const path=join(ROOT,'examples/equation-orbit/main.wl');
const original=defaultRead(path);
const folder=resolve(group+'-'+w);
if(action==='record'){assert.ok(!existsSync(folder));mkdirSync(folder);}
const archived=JSON.parse(readFileSync('orbit-test/quality-'+w+'.json'));
for(const moving of [false,true]){
  const source=moving?original.replace('camera{eye:vec3(0.0,0.0,','camera{eye:vec3(sin(phase)*0.1,0.0,'):original;
  assert.equal(source!==original,moving);
  const c=compile(path,{portable:true,verify:validate,readFile:p=>resolve(p)===path?source:defaultRead(p)});
  assert.deepEqual(c.diags.json(),[]);assert.equal(c.meta.emptyDepth,true);
  let baseline;
  for(const key of ['ref','test']){
    const {webPage}=await load(process.cwd(),key,'../src/web');
    const {build}=await load(process.cwd(),key,'industry-orbit/build');
    const {pages:traced}=build(w,true),{pages:plain}=build(w,false);
    const marker=plain.world.indexOf('<head>')+6;
    const fragment=traced.world.slice(marker,marker+traced.world.length-plain.world.length);
    assert.ok(fragment.startsWith('<script>')&&fragment.endsWith('</script>'));
    const page=webPage(c).replace('<head>','<head>'+fragment);
    if(!moving)assert.equal(hash(page),hash(traced.world));
    const instrumented=page.replace('</head>','<script>('+observeFrame+')();</script></head>');
    assert.notEqual(instrumented,page);
    const header={w,key,moving,page:hash(page),source:hash(source),wasm:hash(c.wasm),instrumented:hash(instrumented),sequence};
    const file=join(folder,(moving?'move':'fixed')+'-'+key+'.json');
    if(action==='check'){console.log('checked',w,moving,key,header.page);continue;}
    if(action==='record'){
      if(Date.now()<Number(process.env.WL_AFTER_MS)||!(Date.now()<Number(process.env.WL_UNTIL_MS)-14500))throw Error('Outside window');
      const data={header,utc:new Date().toISOString(),rows:[],traces:[],writes:[]};
      await session(w,{world:instrumented},async open=>open('world',async(p,start)=>{
        const setup=await bind('world',p,w,start);
        Object.assign(data,setup,{bytes:await p.ev('orbitBytes()')});
        await p.ev('orbitPasses();frameUpdates();true');
        for(const k of sequence){
          const frame=await capture(p,w,k);
          const {trace,writes}=await p.ev('({trace:orbitPasses(),writes:frameUpdates()})');
          data.rows.push(frame);data.traces.push(hash(trace));data.writes.push(writes);
        }
        data.errors=await p.ev('wl.renderer.errors');data.end=new Date().toISOString();
      }),process.env.WL_PEER_MODULES);
      writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
    }
    const run=JSON.parse(readFileSync(file));assert.deepEqual(run.header,header);
    assert.equal(run.rows.length,112);assert.deepEqual(run.errors,[]);checkSetup('world',run);
    const tick=controls();
    for(const [i,v]of run.rows.entries()){
      assert.deepEqual(checkMotion(v.state),tick(sequence[i]));
      assert.equal(run.traces[i],hash(archived.world.passes));
      const r=run.writes[i];
      assert.equal(r.other,0);assert.equal(r.submits,2);
    }
    if(!moving)assert.deepEqual(run.rows,archived.world.frames);
    const updates=run.writes.flatMap(r=>r.writes);
    console.log(moving,key,updates.length,updates.reduce((a,b)=>a+b[1],0),hash(run.rows));
    if(key==='ref')baseline=run;
    else {
      for(const name of ['rows','device','bytes','traces'])assert.deepEqual(run[name],baseline[name]);
      assert.ok(run.writes.every(r=>r.writes.length===Number(moving)));
      assert.ok(baseline.writes.every(r=>r.writes.length===Number(moving)+1));
    }
  }
}
