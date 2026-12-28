// node tests/equation/dispatch.mjs --check | --measure new-file | --audit file
// Compare identical 9- and 25-start searches, including all output words.
// Only the preflight tabs observe actual workgroup dispatch dimensions.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {digest} from '../scatter-beam.mjs';
import {edition} from './edition.mjs';
import {runCost} from './cost.mjs';

const ids=['ungrouped','grouped'];
const build=id=>edition(false,id==='grouped');
function describe({id,c,key,evidence}){
 const job=c.meta.compute.jobs[0],grouped=id==='grouped';
 if(!grouped)assert.deepEqual(key,evidence.key);
 else{
  assert.notEqual(key.page,evidence.key.page);
  assert.deepEqual({...key,page:evidence.key.page,wasm:evidence.key.wasm},evidence.key);
 }
 const records=job.records??1,groups=job.groups??1024;
 assert.equal(records,grouped?4:1);
 assert.equal(groups,grouped?256:1024);
 assert.match(job.code,/@workgroup_size\(64\)/);
 const perQuery=4/records;
 return {records,groups,validSearches:key.n*perQuery,invalidLanes:(16384-key.n)*perQuery};
}
async function gate({a,b,n}){
 const g=wl.world.compute;
 const decode=s=>new Float32Array(Uint8Array.fromBase64(s).buffer);
 const hash=async words=>new Uint8Array(await crypto.subtle.digest('SHA-256',words)).toHex();
 const pass=GPUComputePassEncoder.prototype,dispatch=pass.dispatchWorkgroups,calls=[];
 g.write('queries',decode(a));g.write('options',decode(b));
 try{
  pass.dispatchWorkgroups=function(x,y=1,z=1){calls.push([x,y,z]);return dispatch.call(this,x,y,z);};
  g.tick(wl.prog.meta.tick);
 }finally{pass.dispatchWorkgroups=dispatch;}
 const all=await g.read('results');
 if(wl.trap||wl.lost||wl.renderer.errors.length)throw Error('invalid device');
 return {calls,valid:await hash(all.subarray(0,n*16)),padding:await hash(all.subarray(n*16))};
}
function paddingHash({n,plan}){
 const pad=new Float32Array((plan.slots-n)*16);
 for(let i=15;i<pad.length;i+=16)pad[i]=3;
 return digest(pad);
}
function check({header,starts,checks}){
 const {versions}=header,padding=paddingHash(header);
 assert.deepEqual(versions.grouped.reference,versions.ungrouped.reference);
 assert.deepEqual(checks.map(c=>c.id),ids);
 for(const {id,adapter,tests} of checks){
  const v=versions[id];
  assert.deepEqual(adapter,v.adapter);
  assert.deepEqual(tests.map(t=>t.k),starts);
  for(const {k,outputs} of tests){
   const expected={calls:[[v.dispatch.groups,1,1]],valid:v.reference[k].hash,padding};
   assert.deepEqual(outputs,[expected,expected],id+' preflight failed with '+k+' starts');
  }
 }
}
// Recover the old GPU bytes from the old CPU words and stored XOR stream
// only when a mismatch needs an actionable counterexample.
async function failure({p,id,args,path,error}){
 const {n,k,plan,a,b}=args;
 const saved=JSON.parse(readFileSync(new URL('../../evidence/equation/search.json',import.meta.url)));
 const data=new Float32Array(plan.slots*16);
 const prog=instantiate((await build('ungrouped')).c);prog.init();
 const api=ports(prog).api;
 const decode=s=>new Float32Array(Uint8Array.from(Buffer.from(s,'base64')).buffer);
 const queries=decode(a),options=decode(b);
 for(let i=0;i<n;i++){
  api.write({parameters:queries.subarray(i*4,i*4+4),settings:options.subarray(i*4,i*4+4)});
  prog.tick();
  const {first,second,third,fourth}=api.read();
  data.set([...first,...second,...third,...fourth],i*16);
 }
 const index=saved.key.choices.findIndex(([budget])=>budget===k);
 assert.equal(digest(data.subarray(0,n*16)),saved.reports.cpu[index].digest);
 const corrected=Buffer.from(data.buffer);
 const delta=gunzipSync(Buffer.from(saved.deltas[index],'base64'),{maxOutputLength:n*64});
 for(let j=0;j<delta.length;j++)corrected[j]^=delta[j];
 assert.equal(digest(corrected.subarray(0,n*64)),args.expected);
 for(let j=n*16+15;j<data.length;j+=16)data[j]=3;
 const raw=await p.ev("(async()=>new Uint8Array((await wl.world.compute.read('results')).buffer).toBase64())()",60000);
 const got=Buffer.from(raw,'base64');
 let byte=0;
 while(byte<corrected.length&&got[byte]===corrected[byte])byte++;
 const row=Math.floor(byte/64);
 const record=x=>x.subarray(row*64,row*64+64).toString('hex');
 const counterexample={id,k,error:String(error),row,byte,query:queries.slice(row*4,row*4+4),
  options:options.slice(row*4,row*4+4),expected:record(corrected),actual:record(got)};
 writeFileSync(path+'.mismatch-'+Date.now()+'.json',JSON.stringify(counterexample,null,2)+'\n',{flag:'wx'});
}
async function verify({open,header,inputs,starts,path}){
 const checks=[];
 for(const id of ids){
  const p=await open(id);
  try{
   await p.ready(45000);
   const adapter=await p.ev('wl.world.metrics().adapter'),tests=[];
   for(const k of starts){
    const args=inputs(id,k,0),outputs=[];
    for(let i=0;i<2;i++){
     const result=await p.ev('('+gate+')('+JSON.stringify(args)+')',90000);
     if(result.valid!==args.expected||result.padding!==paddingHash(args)){
      const error=Error('mismatched '+id+' digest with '+k+' starts');
      await failure({p,id,args,path,error});
      throw error;
     }
     outputs.push(result);
    }
    tests.push({k,outputs});
   }
   assert.deepEqual(p.errors(),[]);
   checks.push({id,adapter,tests});
  }finally{await p.close();}
 }
 check({header,starts,checks});
 return checks;
}
await runCost({ids,filename:'dispatch.json',reference:'search',build,describe,gate,verify,failure,audit:check});
