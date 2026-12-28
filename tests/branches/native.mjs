// Exercise one pure WL inverse through two backends. The geometric fixture
// generator and binary64 interval certifier never enter a timed program.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readFileSync,writeFileSync} from 'node:fs';
import {compile} from '../../src/compile.mjs';
import {instantiate} from '../../wl.mjs';
import {webPage} from '../../src/web.mjs';
import {ports} from '../../runtime/ports.js';
import {validate} from '../../verify/index.mjs';
import {ROOT} from '../util.mjs';
import {digest,openPages} from '../scatter-beam.mjs';
import {collect,build,ticks} from './fold-lines.mjs';
import {certify} from '../projection/cert/disks.mjs';

const mode=process.argv[2]??'--audit';
assert.ok(['--audit','--measure','--cpu'].includes(mode));
const filename=process.argv[3]??join(ROOT,'evidence/branches/native.json');
const file=join(ROOT,'tests/branches/seed.wl');
const c=compile(file,{portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);
assert.ok(c.proof.ok);
const p=instantiate(c);p.init();
const api=ports(p).api;
const round=Math.fround;
const cases=[],index=new Map();
function add(x,y){
  const d=[round(x),round(y)],key=d.join('/');
  if(!index.has(key)){index.set(key,cases.length);cases.push(d);}
  return index.get(key);
}
const boundary=[[0,1],[1,0],[-1,2],[2,-1],[0,0],[1,1],[1e-30,1],[1,1e-30],[1e32,1e32]];
boundary.forEach(d=>add(...d));
const all=[];
for(const t of ticks){
  const f=collect(t);
  const m=build(f,{refine:0,margin:0,jTol:1e-5,fTol:1e-8});
  for(const q of f.pixels)for(const axis of [0,1]){
    const pair=m.pair(q,axis);
    if(pair)add(pair.target-pair.lo.weak,pair.hi.weak-pair.target);
  }
  all.push({f,m});
}
assert.ok(cases.length<=32768&&cases.length>=11516);
const input=new Float32Array(cases.flat());
const cpu=new Float32Array(4*cases.length);
for(const [i,d] of cases.entries()){
  api.write({d});p.tick();
  cpu.set(api.read().answer,4*i);
}
function verify(data){
  assert.equal(data.length,4*cases.length);
  let residual=0,relative=0,verified=0,charts=0,secondAxis=0,corrections=0;
  for(const [i,[left,right]] of cases.entries()){
    const [a,b,c,code]=data.subarray(i*4,i*4+4);
    if(i<5){
      assert.equal(code,[2,3,4,4,6][i]);
      assert.deepEqual([a,b,c],i===0?[0,0,1.5]:i===1?[-1.5,0,0]:[0,0,0]);
      continue;
    }
    assert.equal(code,+(left>right));
    assert.ok(a<b&&b<c);
    const u=Math.min(left,right)/(left+right);
    for(const x of code?[-c,-b,-a]:[a,b,c]){
      const err=Math.abs(x*x*(3-2*x)-u);
      residual=Math.max(residual,err);
      if(Math.abs(x)<1)relative=Math.max(relative,err/u);
    }
  }
  assert.ok(residual<3e-6&&relative<1e-5,'inverse residual '+residual+' / '+relative);
  const seed=(left,right)=>{
    const id=index.get([round(left),round(right)].join('/'));
    assert.ok(Number.isInteger(id));
    const [a,b,c,v]=data.subarray(id*4,id*4+4);
    assert.ok(v===0||v===1);
    charts++;
    return [a+v,b+v,c+v];
  };
  for(const {m,f} of all)for(const q of f.pixels){
    const r=m.query(q,seed);
    if(!certify(f.model,...q.p,r.roots,3))throw Error(JSON.stringify([q,r.roots.length]));
    if(r.used===2)secondAxis++;
    verified+=r.roots.length;
    corrections+=r.evals;
  }
  assert.equal(verified,34548);
  return {verified,charts,secondAxis,corrections,residual,relative,digest:digest(data)};
}
// Preserve every GPU word without duplicating CPU values. The replay
// recertifies the actual output even when WebGPU is unavailable.
function toggleCPU(buffer){
  const other=Buffer.from(cpu.buffer),out=Buffer.alloc(other.length);
  assert.equal(buffer.length,other.length);
  for(let i=0;i<out.length;i++)out[i]=other[i]^buffer[i];
  return out;
}
const page=webPage(c);
const head={source:digest(readFileSync(file)),lib:digest(readFileSync(join(ROOT,'lib/fold.wl'))),
  wasm:digest(c.wasm),page:digest(page),inputs:digest(input),n:cases.length,cpu:verify(cpu)};
console.log('CPU',head.n,head.cpu);
if(mode==='--measure'){
  const run=async encoded=>{
    const array=Uint8Array.fromBase64(encoded);
    const gpu=wl.world.compute;
    gpu.write('distances',new Float32Array(array.buffer,array.byteOffset,array.length/4));
    if(await wl.step(1))throw Error('step');
    const a=await gpu.read('seeds',0,array.byteLength/8);
    return new Uint8Array(a.buffer,a.byteOffset,a.byteLength).toBase64();
  };
  await openPages(320,{native:page},async open=>open('native',async browser=>{
    const encoded=Buffer.from(input.buffer).toString('base64');
    const value=await browser.ev('('+run+')('+JSON.stringify(encoded)+')',60000);
    const bytes=Uint8Array.from(Buffer.from(value,'base64'));
    const data=new Float32Array(bytes.buffer);
    const gpu=verify(data),adapter=await browser.ev('wl.world.metrics().adapter');
    assert.ok(!adapter.fallback);
    let changed=0,max=0;
    for(let i=0;i<data.length;i++)if(cpu[i]!==data[i]){
      assert.ok(i%4!==3);changed++;max=Math.max(max,Math.abs(cpu[i]-data[i]));
    }
    console.log('GPU',gpu,{changed,max});
    const delta=gzipSync(toggleCPU(bytes)).toString('base64');
    writeFileSync(filename,JSON.stringify({head,gpu,changed,max,adapter,delta},null,2)+'\n');
  }));
}else if(mode==='--audit'){
  const saved=JSON.parse(readFileSync(filename));
  assert.deepEqual(head,saved.head);
  const bytes=toggleCPU(gunzipSync(Buffer.from(saved.delta,'base64')));
  const data=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
  assert.deepEqual(verify(data),saved.gpu);
  const diff=data.map((x,i)=>Math.abs(x-cpu[i]));
  assert.equal(diff.filter(x=>x>0).length,saved.changed);
  assert.equal(diff.reduce((a,b)=>Math.max(a,b),0),saved.max);
  assert.ok(!saved.adapter.fallback&&saved.gpu.verified===34548);
  assert.ok(saved.gpu.relative<1e-5&&saved.gpu.residual<3e-6);
}
