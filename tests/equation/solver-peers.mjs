// Test-only, common-kernel compute baseline. The caller supplies the WGSL
// plan, inputs and independently checked digest of each full destination.
// No camera, rasterization, physical reference or pixel readback is timed.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve,sep,join} from 'node:path';
import {createCompute} from '../../runtime/compute.js';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {startPeer,measure} from './solver-adapters/client.mjs';

const versions={world:'WorldLang',babylon:'8.30.0',three:'0.180.0'};
const ids=Object.keys(versions);
const orders=[[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]].map(o=>o.map(i=>ids[i]));
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const adapters=source('./solver-adapters/engines.mjs');

// TSL supplies bindings and entry. The only access conversion is the
// storage struct's mandatory .value member. No solver formula is rewritten.
function layout(code,n){
  const entry=/@compute\s+@workgroup_size\(\s*(\d+)\s*\)\s+fn\s+run\(\s*@builtin\(global_invocation_id\)\s+(\w+)\s*:\s*vec3u\s*\)\s*(\{[\s\S]*\})\s*$/.exec(code);
  assert.ok(entry,'Expected a final @compute fn run with one global_invocation_id');
  const size=Number(entry[1]);
  assert.ok(size>0&&size<=256);
  const bindings=new Array(n).fill(null);
  const lib=code.slice(0,entry.index).replace(
    /@group\(\s*0\s*\)\s*@binding\(\s*(\d+)\s*\)\s*var\s*<\s*storage\s*,\s*(read|read_write)\s*>\s*(\w+)\s*:\s*array\s*<\s*vec4f\s*>\s*;/g,
    (_,binding,access,name)=>{
      const i=Number(binding)-1;
      assert.equal(bindings[i],null,'Unexpected or repeated WGSL binding');
      assert.equal(access,i===0?'read_write':'read');
      bindings[i]=name;
      return '';
    });
  assert.ok(bindings.every(Boolean)&&new Set(bindings).size===n&&!lib.includes('@group'),'Expected vec4f storage bindings 1..N');
  const indexed=s=>s.replace(new RegExp('\\b('+bindings.join('|')+')(?=\\s*\\[)','g'),'$1.value')
    .replace(new RegExp('(arrayLength\\s*\\(\\s*&\\s*)('+bindings.join('|')+')(\\s*\\))','g'),'$1$2.value$3');
  const invoke='fn run('+entry[2]+':vec3u) -> void '+indexed(entry[3]);
  return {bindings,tsl:{size,lib:indexed(lib),entry:invoke}};
}

function prepare(plan,frames,expected,count,rounds,batch){
  assert.equal(plan.jobs.length,1);
  const [job]=plan.jobs;
  assert.ok(!job.rank&&!plan.readbacks?.length);
  assert.equal(job.rate,'frame');
  assert.ok(Number.isInteger(job.groups)&&job.groups>0&&job.groups<=65535);
  const names=[job.target,...job.reads];
  assert.equal(new Set(names).size,names.length);
  assert.equal(plan.buffers.length,names.length);
  const records=names.map(name=>{
    const b=plan.buffers.find(b=>b.name===name);
    assert.ok(b&&b.width===4&&Number.isInteger(b.count)&&b.count>0);
    assert.ok(!b.source&&!b.immutable&&b.type!=='i32'&&(b.capacity??b.count)===b.count);
    return {name,count:b.count};
  });
  const [output,...inputs]=records;
  const states=frames.length;
  assert.ok(states>0&&expected.length===states);
  for(const hash of expected)assert.match(hash,/^[0-9a-f]{64}$/);
  for(const n of [count,rounds,batch])assert.ok(Number.isSafeInteger(n)&&n>0);
  assert.ok(batch>1);
  const data=[],seen=new Map();
  for(const [i,b] of inputs.entries()){
    b.resident=states===1?i===0:frames.every(row=>row[b.name]===frames[0][b.name]);
  }
  const indices=frames.map(row=>inputs.map(({name,count})=>{
    const a=row[name];
    assert.ok(a instanceof Float32Array&&a.length===count*4,'Invalid storage input '+name);
    if(!seen.has(a)){
      seen.set(a,data.length);
      data.push(Buffer.from(a.buffer,a.byteOffset,a.byteLength));
    }
    return seen.get(a);
  }));
  const spec={plan,inputs,output,...layout(job.code,names.length),frames:indices,bytes:data.map(a=>a.byteLength)};
  const settings={states,count,rounds,batch,batchCycles:Math.ceil(rounds/batch)};
  const header={versions,orders,settings,expected,inputs,output,frames:indices,groups:job.groups,
    payloads:data.map(digest),spec:digest(JSON.stringify(spec)),kernel:digest(job.code),
    script:digest(source('./solver-peers.mjs')),adapters:digest(adapters),observer:digest(resources.toString()),
    client:digest(source('./solver-adapters/client.mjs')),runtime:digest(createCompute.toString())};
  return {spec,data,header};
}

function serve(modules,spec,data){
  const plan=JSON.stringify(spec);
  return createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname.slice(1);
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    const send=(type,body)=>{res.setHeader('Content-Type',type);res.end(body);};
    if(ids.includes(path)){
      const runtime=path==='world'?createCompute.toString():'';
      return send('text/html;charset=utf-8','<!doctype html><canvas width="320" height="180"></canvas>'+
        '<script type=module>import {'+path+'} from "/engines.mjs";'+runtime+'\n'+
        'window.initSolver=async check=>('+startPeer+ ')('+path+',await (await fetch("/spec")).json(),'+
        (runtime?'createCompute':'null')+',check);</script>');
    }
    if(path==='spec')return send('application/json',plan);
    if(/^input\/\d+$/.test(path)){
      const bytes=data[Number(path.slice(6))];
      if(bytes)return send('application/octet-stream',bytes);
    }
    if(path==='engines.mjs')return send('application/javascript',adapters);
    const file=resolve(modules,path);
    if(file.startsWith(modules+sep)&&/^(three|@babylonjs\/core)\/.*\.js$/.test(path)){
      try{return send('application/javascript',readFileSync(file));}catch{}
    }
    res.writeHead(204);res.end();
  });
}

function uploads(inputs,resident){
  return inputs.reduce((s,b)=>s+(b.resident===resident?b.count*16:0),0);
}
function consistent(v,device){
  assert.deepEqual(v.device,device);
  assert.equal(device.isFallbackAdapter,false);
  assert.equal(v.version,v.id==='three'?'180':versions[v.id]);
  assert.ok(v.navigation>=v.first&&v.first>0);
  assert.deepEqual(v.errors,[]);
}
function check(v,device,header){
  consistent(v,device);
  const {expected,groups,inputs,output}=header;
  assert.ok(v.trace.allocations.complete);
  assert.ok(v.trace.allocations.liveBytes>=output.count*32+uploads(inputs,true)+uploads(inputs,false));
  const bytes=uploads(inputs,false);
  assert.deepEqual(v.trace.frames,expected.map(digest=>({bytes,dispatches:[[groups,1,1]],digest})));
}

async function collect({spec,data,header},modules,probe){
  for(const [id,name] of [['babylon','@babylonjs/core'],['three','three']]){
    assert.equal(JSON.parse(readFileSync(join(modules,name,'package.json'))).version,versions[id]);
  }
  const server=serve(modules,spec,data),checks=[],rows=[];
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    const base='http://127.0.0.1:'+server.address().port+'/';
    for(const [i,order] of [ids,...(probe?[]:orders)].entries()){
      const browser=await launch({width:320,height:180,developer:false});
      try{
        for(const id of order){
          const p=await browser.page('about:blank');
          try{
            if(!i)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+resources+')()'});
            const start=performance.now();
            await p.cdp('Page.navigate',{url:base+id});
            assert.ok(await p.until('!!window.initSolver',30000));
            const v=await p.ev('window.initSolver('+(!i)+')',120000);
            v.navigation=performance.now()-start;
            const device=checks[0]?.device??v.device;
            if(!i){
              check({id,...v},device,header);
              checks.push({id,...v});
            }else{
              consistent({id,...v},device);
              const samples=await p.ev('('+measure+')('+JSON.stringify(header.settings)+','+!!(i%2)+')',180000);
              assert.deepEqual(samples.errors,[]);
              rows.push({id,...v,...samples});
            }
            assert.deepEqual(p.errors(),[]);
          }catch(error){
            console.error('solver peer',id,p.errors().slice(0,3));throw error;
          }finally{await p.close();}
        }
      }finally{await browser.close();}
    }
  }finally{server.close();}
  return {header,utc:new Date().toISOString(),checks,rows};
}

function stats(values){
  const a=values.toSorted((x,y)=>x-y),q=p=>a[Math.ceil(p*a.length)-1];
  return {n:a.length,median:(a[(a.length-1)>>1]+a[a.length>>1])/2,p95:q(.95),p99:q(.99)};
}
function audit(sample,header){
  assert.deepEqual(sample.header,header);
  const {checks,rows}=sample,device=checks[0].device;
  assert.deepEqual(checks.map(c=>c.id),ids);
  for(const checkRow of checks)check(checkRow,device,header);
  assert.deepEqual(rows.map(r=>r.id),orders.flat());
  const {settings:{count,states,batch,rounds,batchCycles},expected}=header;
  for(const [i,r] of rows.entries()){
    consistent(r,device);
    assert.deepEqual(r.trace,{});
    assert.equal(r.before,expected.at(-1));
    assert.deepEqual(r.blocks.map(b=>b.block),Math.floor(i/ids.length)%2?[1,batch]:[batch,1]);
    for(const b of r.blocks){
      assert.equal(b.after,expected.at(-1));
      assert.equal(b.samples.length,states*(b.block===1?rounds:batchCycles));
      for(const [submit,elapsed] of b.samples)
        assert.ok(Number.isSafeInteger(submit)&&Number.isSafeInteger(elapsed)&&elapsed>=submit&&submit>=0&&elapsed>0);
    }
  }
  const result={};
  for(const {id,trace} of checks){
    const list=rows.filter(r=>r.id===id);
    const samples=(n,set=list)=>set.flatMap(r=>r.blocks.find(b=>b.block===n).samples);
    const rate=set=>{
      const s=samples(batch,set);
      return count*batch*s.length/s.reduce((sum,[,elapsed])=>sum+elapsed,0);
    };
    result[id]={millionsPerSecond:rate(list),visits:list.map(r=>rate([r])),
      latencyUs:stats(samples(1).map(row=>row[1])),submitUs:stats(samples(1).map(row=>row[0])),
      startupMs:stats(list.map(r=>r.first)),navigationMs:stats(list.map(r=>r.navigation)),
      peakBytes:trace.allocations.peakBytes,liveBytes:trace.allocations.liveBytes,
      residentBytes:uploads(header.inputs,true),uploadPerFrame:uploads(header.inputs,false)};
  }
  return result;
}

// frames[k][bufferName] is a full Float32Array. Reusing the identical view
// across every frame denotes a resident input. For a single frame only the
// first read is resident. expected[k] hashes the entire raw output buffer.
// --probe validates without recording timings. --audit reads no GPU or npm files.
export async function solverPeers({plan,frames,expected,count,mode='--audit',path,
  modules=process.env.WL_PEER_MODULES??'../speed-ref/node_modules',rounds=4,batch=8}){
  assert.ok(['--probe','--measure','--audit'].includes(mode));
  if(mode!=='--probe')assert.ok(path,'Supply a path for archived samples');
  if(mode==='--measure')assert.ok(!existsSync(path),'Use a fresh file');
  const task=prepare(plan,frames,expected,count,rounds,batch);
  if(mode==='--audit')return audit(JSON.parse(readFileSync(path)),task.header);
  const data=await collect(task,resolve(modules),mode==='--probe');
  if(mode==='--probe')return data.checks;
  const result=audit(data,task.header);
  writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  return result;
}
