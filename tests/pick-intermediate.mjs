// Untimed intermediate-buffer verification, separate from the latency test.
// Every stage is read in full. A canonical miss plus exact nonempty f32 words
// is a lossless representation, so the entire GPU hash can be rebuilt offline.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,resolve,sep} from 'node:path';
import {launch} from './browser.mjs';
import {build,engines,controls,digest,expected} from './pick-engines-model.mjs';
import {sizes,targets,screenRay} from './pick-engines-peers.mjs';
import {versions,peerSha} from './pick-engines-browser.mjs';

const inputs=[...controls,...[15,16,1023,1024,32767,32768].map(id=>[
  (id%1024-512+.125)/512,(Math.floor(id/1024)-512-.125)/512
])];
const lengths=[65536,1024,32,1],spans=[16,1024,32768,1048576];
const sequence=lengths.map(n=>[Math.ceil(n/64),1,1,64,1,1]);
const MISS=0xbf800000;
const peer=readFileSync(new URL('./pick-engines-peers.mjs',import.meta.url));
const shell='<!doctype html><canvas width="320" height="320"></canvas><script type="module">import {setup} from "/peers.mjs";window.setup=setup;</script>';
function artifacts(){
  assert.equal(digest(peer),peerSha.module);assert.equal(digest(shell),peerSha.page);
  assert.deepEqual(targets,['leaves','blocks','batches','winner']);
  assert.deepEqual(targets.map(k=>sizes[k]),lengths);
  const {pages,builds}=build();
  return {pages,builds:{...builds,peerSha,versions,driver:digest(readFileSync(new URL(import.meta.url)))}};
}

// Independently visit every triangle. Intersect its constant-z plane then
// invert the affine triangle map, not the GPU's Moller-Trumbore test.
// Sort all contributing records once and compute every bucket directly
// from IDs, without using a GPU result or the previous level as input.
function oracle([x,y],overlap){
  const hits=[];
  for(let id=0;id<1048576;id++){
    let cx=id%1024-512,cy=Math.floor(id/1024)-512,z=0;
    if(overlap&&id===1048575){cx=0;cy=0;}
    if(overlap&&id===1048574){cx=.9375;cy=0;z=32;}
    const v=((512-z)*y-cy+.45)/.9;
    if(v<0||v>1)continue;
    const u=((512-z)*x-cx+.45)/.9-v*.5;
    if(u<0||u+v>1)continue;
    const t=(512-z)*Math.hypot(x,y,1);
    if(t>=.1&&t<=2048)hits.push([id,t,u,v]);
  }
  hits.sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
  assert.deepEqual(hits[0]??[-1,0,0,0],expected([x,y],overlap));
  const stages=spans.map(span=>{
    const selected=new Map();
    for(const hit of hits){
      const index=Math.floor(hit[0]/span);
      if(!selected.has(index))selected.set(index,hit);
    }
    return [...selected].sort((a,b)=>a[0]-b[0]);
  });
  return stages;
}

function rebuild(n,entries){
  const words=new Uint32Array(n*4);
  for(let i=0;i<n;i++)words[4*i]=MISS;
  for(const [index,value] of entries)words.set(value,index*4);
  return digest(words);
}
function verifyStages(stages,ref){
  assert.equal(stages.length,4);
  const first=new Map();
  for(const [j,{key,count,sha,entries}] of stages.entries()){
    assert.equal(key,targets[j]);assert.equal(count,lengths[j]);
    assert.equal(entries.length,ref[j].length,key+' nonempty');
    for(const [k,[index,words]] of entries.entries()){
      const [slot,goal]=ref[j][k];
      assert.equal(index,slot,key+' bucket');
      assert.ok(words.length===4&&words.every(w=>Number.isInteger(w)&&w>=0&&w<=0xffffffff));
      const value=new Float32Array(Uint32Array.from(words).buffer);
      assert.equal(value[0],goal[0],key+' ID');
      for(const i of [1,2,3])assert.ok(Math.abs(value[i]-goal[i])<=(i===1?.00025:.0002),key+' distance/weights');
      if(j===0)first.set(goal[0],words);
      else assert.deepEqual(words,first.get(goal[0]),key+' winner must carry exactly the candidate bits');
    }
    assert.equal(rebuild(count,entries),sha,key+' full buffer');
  }
}
function audit(data,builds){
  assert.deepEqual(data.builds,builds);
  assert.equal(data.pages.length,6);
  const contexts=[];
  let bytes=0,nonempty=0,records=0;
  for(const [k,page] of data.pages.entries()){
    const overlap=k>=3;
    assert.deepEqual([page.name,page.overlap],[engines[k%3],overlap]);
    assert.equal(page.device.isFallbackAdapter,false);
    assert.ok(page.device.vendor&&page.device.agent&&page.device.architecture);
    assert.deepEqual(page.device,data.pages[0].device);
    assert.equal(page.centers,builds[overlap?'overlap':'grid'].centers);
    assert.deepEqual(page.seed,[[16384,1,1,64,1,1]]);
    assert.equal(page.rows.length,inputs.length);
    if(k%3===0)contexts.push(inputs.map(point=>oracle(point,overlap)));
    for(const [i,row] of page.rows.entries()){
      assert.deepEqual(row.cursor,inputs[i]);
      assert.deepEqual(row.ray,screenRay(row.cursor));
      assert.deepEqual(row.dispatches,sequence);
      verifyStages(row.stages,contexts[+overlap][i]);
      assert.deepEqual(row.stages,data.pages[k-k%3].rows[i].stages,page.name+' byte mismatch at '+i);
      const winner=row.stages[3].entries[0]?.[1]??[MISS,0,0,0];
      assert.deepEqual(row.returned,winner,'CPU readback');
      for(const stage of row.stages){
        records+=stage.count;nonempty+=stage.entries.length;bytes+=stage.count*16;
      }
    }
  }
  const ids=stages=>stages.map(stage=>stage.map(([,v])=>v[0]));
  const ties=ids(contexts[1][0]),near=ids(contexts[1][1]);
  assert.deepEqual(ties,[[524800,1048575],[524800,1048575],[524800,1048575],[524800]]);
  assert.deepEqual(near,[[524801,1048574],[524801,1048574],[524801,1048574],[1048574]]);
  return {scope:'Untimed full intermediate buffers, 09.01',device:data.pages[0].device,
    layouts:2,engines,queries:inputs.length*6,stages:targets,records,nonempty,bytes,workgroup:[64,1,1],ties,near};
}

// Install before initialization to associate the literal WGSL workgroup size
// with the actual pipeline bound to each dispatch, including asynchronous
// pipelines. These hooks only observe calls. No buffers or kernels are changed.
function observe(){
  const source=new WeakMap(),pipelines=new WeakMap(),passes=new WeakMap();
  const trace=window.pickDispatches=[];
  function watch(C,name,fn){
    const orig=C.prototype[name];
    C.prototype[name]=function(...args){
      const result=orig.apply(this,args);
      fn(this,args,result);
      return result;
    };
  }
  watch(GPUDevice,'createShaderModule',(_,[desc],mod)=>source.set(mod,desc.code));
  for(const name of ['createComputePipeline','createComputePipelineAsync']){
    watch(GPUDevice,name,(_,[desc],pipeline)=>{
      const code=source.get(desc.compute.module)??'';
      const sizes=[...code.matchAll(/@workgroup_size\s*\(\s*(\d+)u?(?:\s*,\s*(\d+)u?)?(?:\s*,\s*(\d+)u?)?\s*\)/g)];
      const set=p=>{
        if(sizes.length===1)pipelines.set(p,[+sizes[0][1],+(sizes[0][2]??1),+(sizes[0][3]??1)]);
      };
      if(name.endsWith('Async'))pipeline.then(set,()=>{});else set(pipeline);
    });
  }
  watch(GPUComputePassEncoder,'setPipeline',(enc,[p])=>passes.set(enc,pipelines.get(p)));
  watch(GPUComputePassEncoder,'dispatchWorkgroups',(enc,[x,y=1,z=1])=>trace.push([x,y,z,...(passes.get(enc)??[])]));
}
async function inspect(name,overlap,points,keys){
  const world=name==='world';
  const api=world?{
    device:wl.renderer.device,read:key=>wl.world.compute.read(key),
    async query(cursor){wl.io.write({cursor});await wl.step(1);return wl.io.read().hit;}
  }:await window.setup(name,overlap);
  const errors=[];
  api.device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  const {vendor,architecture,isFallbackAdapter}=api.device.adapterInfo;
  const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),
    b=>b.toString(16).padStart(2,'0')).join('');
  const raw=a=>new Uint32Array(a.buffer,a.byteOffset,a.byteLength/4);
  const centers=await hash(await api.read('centers'));
  const seed=window.pickDispatches.splice(0).filter(v=>v[0]===16384);
  const rows=[];
  for(const cursor of points){
    const returned=Array.from(raw(Float32Array.from(await api.query(cursor))));
    const dispatches=window.pickDispatches.splice(0);
    const ray=Array.from(await api.read('query'));
    const stages=[];
    for(const key of keys){
      const data=await api.read(key),words=raw(data),count=words.length/4,entries=[];
      for(let i=0;i<count;i++){
        const p=i*4;
        if(words[p]===0xbf800000&&words[p+1]===0&&words[p+2]===0&&words[p+3]===0)continue;
        entries.push([i,Array.from(words.subarray(p,p+4))]);
        if(entries.length>8)throw Error(key+' unexpected noncanonical records '+JSON.stringify(entries));
      }
      stages.push({key,count,sha:await hash(data),entries});
    }
    rows.push({cursor,returned,dispatches,ray,stages});
  }
  if(errors.length)throw Error(errors.join('\n'));
  return {name,overlap,device:{vendor,architecture,isFallbackAdapter,agent:navigator.userAgent},seed,centers,rows};
}

async function acquire(pages,modules){
  for(const [name,pkg] of [['three','three'],['babylon','@babylonjs/core']])
    assert.equal(JSON.parse(readFileSync(join(modules,pkg,'package.json'))).version,versions[name]);
  const server=createServer((req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname;
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('Content-Security-Policy',"default-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' data: blob:");
    const send=(v,t='text/html')=>{res.setHeader('Content-Type',t+'; charset=utf-8');res.end(v);};
    if(key==='/blank')return send('<!doctype html>');
    if(key==='/peers.mjs')return send(peer,'application/javascript');
    if(key==='/other')return send(shell);
    if(Object.hasOwn(pages,key.slice(1)))return send(pages[key.slice(1)]);
    const file=resolve(modules,'.'+key);
    if(file.startsWith(modules+sep)&&file.endsWith('.js')&&
      (key.startsWith('/three/')||key.startsWith('/@babylonjs/core/'))){
      try{return send(readFileSync(file),'application/javascript');}catch{res.writeHead(404);res.end();return;}
    }
    res.writeHead(204);res.end();
  });
  const results=[];
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/';
    for(const overlap of [false,true]){
      const browser=await launch({width:320,height:320,developer:false});
      try{
        for(const name of engines){
          console.error(overlap?'overlap':'grid',name);
          const p=await browser.page(url+'blank');
          try{
            await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
            await p.cdp('Page.navigate',{url:url+(name==='world'?(overlap?'overlap':'grid')+'?manual=1&size=320x320':'other')});
            if(name==='world')await p.ready(30000);
            else assert.ok(await p.until('!!window.setup'),'peer setup');
            const row=await p.ev('('+inspect+')('+[name,overlap,inputs,targets].map(x=>JSON.stringify(x)).join(',')+')',90000);
            if(name==='world')assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
            assert.deepEqual(p.errors(),[]);
            assert.deepEqual(row.seed,[[16384,1,1,64,1,1]]);
            assert.deepEqual(row.rows[0].dispatches,sequence);
            results.push(row);
          }catch(e){console.error(p.errors().slice(0,3));throw e;}
          finally{await p.close();}
        }
      }finally{await browser.close();}
    }
  }finally{server.close();server.closeAllConnections();}
  return results;
}

function selfTest(){
  for(const overlap of [false,true])for(const cursor of inputs){
    const ref=oracle(cursor,overlap);
    const stages=ref.map((r,i)=>{
      const entries=r.map(([idx,hit])=>[idx,Array.from(new Uint32Array(Float32Array.from(hit).buffer))]);
      return {key:targets[i],entries,sha:rebuild(lengths[i],entries),count:lengths[i]};
    });
    verifyStages(stages,ref);
    const bad=structuredClone(stages);bad[0].sha='0'.repeat(64);
    assert.throws(()=>verifyStages(bad,ref));
    if(ref[0].length>1){
      const removed=structuredClone(stages);
      removed[0].entries.pop();removed[0].sha=rebuild(removed[0].count,removed[0].entries);
      assert.throws(()=>verifyStages(removed,ref));
      const changed=structuredClone(stages);
      changed[1].entries[0][1][2]++;
      changed[1].sha=rebuild(changed[1].count,changed[1].entries);
      assert.throws(()=>verifyStages(changed,ref));
    }
  }
  console.log('CPU references, full-buffer reconstruction and rejection controls passed');
}

const [mode='--check',file,external='../speed-ref/node_modules']=process.argv.slice(2);
assert.ok(['--check','--audit','--run'].includes(mode));
const {pages,builds}=artifacts();
if(mode==='--check')selfTest();
else if(mode==='--run'){
  assert.ok(file&&!existsSync(file),'Choose a new evidence file');
  const data={builds,pages:await acquire(pages,resolve(external))};
  const result=audit(data,builds);
  writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result,null,2));
}else console.log(JSON.stringify(audit(JSON.parse(readFileSync(file)),builds),null,2));
