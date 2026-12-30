// Diagnostic build only. Count the two lowered sine polynomials by their
// f32.nearest range reduction, plus every sqrt in the affected function.
// Instrumenting changes costs; no timing is taken on these instances.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compile} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {encode} from '../../../src/wasm.mjs';
import {indexMath} from '../../../src/index-math.mjs';
import {validate} from '../../../verify/index.mjs';
import {instantiate} from '../../../wl.mjs';

const source=fileURLToPath(new URL('../active-ranges/wave.wl',import.meta.url));
const classic=process.argv.includes('--classic');
const configs=[false,true].map(flag=>compile(source,{portable:true,verify:validate,indexMath:flag,
  indexLattice:!classic,indexPackets:!classic}));
assert.ok(configs.every(c=>c.proof.ok));
assert.deepEqual(configs[0].meta.stateRange,configs[1].meta.stateRange);
assert.equal(configs[0].wgsl,configs[1].wgsl);
assert.deepEqual(configs[0].meta.compute,configs[1].meta.compute);
const ir=configs[0].ir,plan=indexMath(ir,validate,{lattice:!classic,packets:!classic});
assert.deepEqual(plan.report,configs[1].report.indexMath);
assert.deepEqual(plan.report[0].groups.map(g=>g.classes),[22026,2554]);
assert.ok(plan.report[0].scratchBytes<(classic?256:560)*1024);
if(!classic){
  assert.ok(plan.passive.reduce((n,data)=>n+data.length,0)<17*1024);
  assert.equal(plan.report[0].packetMinimum,7662);
  assert.deepEqual(plan.report[0].groups.map(g=>g.inductionWidth),[512,512]);
  assert.deepEqual(plan.report[0].groups[0].packetMirror,{width:512,sum:512});
}
const c=v=>({o:'c',t:'i32',v});
const ops=['f32.nearest','f32.sqrt'];
function count(e,name){
  if(!e?.o)return 0;
  const hit=name.endsWith('*')?e.op?.startsWith(name.slice(0,-1)):e.op===name||e.o===name;
  return Number(!!hit)+['a','b','c'].reduce((n,k)=>n+count(e[k],name),0);
}
function probe(optimized,variant=plan){
  const base=variant.memBytes,lowered=new Map();
  function walk(list){
    return list.flatMap(s=>{
      const row={...s};
      for(const k of ['body','th','el'])if(row[k])row[k]=walk(row[k]);
      const statements=[];
      for(const [slot,name] of ops.entries()){
        const n=Number(s.o===name)+['e','i','a','c','lo'].reduce((a,k)=>a+count(s[k],name),0);
        if(!n)continue;
        const off=base+4*slot;
        const a={o:'ld',a:c(0),t:'i32',off};
        statements.push({o:'st',a:c(0),t:'i32',off,e:{o:'b',op:'i32.add',a,b:c(n),t:'i32'}});
      }
      return [...statements,row];
    });
  }
  for(const [original,lowering] of variant.lowered){
    const f=optimized?lowering:original;
    lowered.set(original,{...f,body:walk(f.body)});
  }
  const wasm=encode(ir,{memBytes:base+ops.length*4,
    indexMath:{lowered,passive:optimized?variant.passive:[]}});
  const p=instantiate({...configs[0],wasm});
  p.i32.set(instantiate(configs[0]).i32.subarray(0,ir.memBytes/4));
  const counters=new Int32Array(p.i32.buffer,base,ops.length);
  return {p,counters};
}
const scalar=probe(false),grouped=probe(true);
const probes=[scalar,grouped];
const runs=[...configs.map(instantiate),...probes.map(r=>r.p)];
const [start,end]=configs[0].meta.stateRange;
const bytes=runs.map(p=>Buffer.from(p.i32.buffer,start,end-start));
const rows=[];
for(let step=0;step<=32;step++){
  const key=({3:'KeyD',8:'KeyF',11:'KeyD',16:'KeyR'})[(step-1)%16+1];
  for(const run of probes)run.counters.fill(0);
  for(const p of runs){
    if(step===0)p.init();
    else{if(key){p.key(key,1);p.key(key,0);}p.tick();}
  }
  for(const b of bytes.slice(1))assert.ok(bytes[0].equals(b),'state mismatch '+step);
  const n=runs[0].state('wave.samples');
  const a=[...scalar.counters],b=[...grouped.counters];
  assert.deepEqual(a.slice(0,2),[2*n,n]);
  const full=n===plan.report[0].count;
  const first=runs[0].state('wave.first');
  // Count distinct squared horizontal coordinates independently per row,
  // including partial first and last rows. No compiler ordinal metadata.
  const seen=new Set();
  if(!full&&!classic)for(let k=first;k<first+n;k++)
    seen.add(Math.floor(k/512)*65537+(k%512-256)**2);
  const expected=classic?(full?[24580,0]:a):(full?[24580,22026]:[seen.size+2554,seen.size]);
  assert.deepEqual(b.slice(0,2),expected.slice(0,2));
  rows.push({step,first,n,scalar:a,grouped:b});
}
const builds=configs.map(m=>{
  const html=webPage(m);
  return {wasm:m.wasm.length,html:Buffer.byteLength(html),memory:instantiate(m).i32.buffer.byteLength,
    fingerprint:createHash('sha256').update(html).digest('hex')};
});
const evidence={ops,builds,plan:plan.report,rows};
if(process.argv[2]&&!process.argv[2].startsWith('--'))
  writeFileSync(process.argv[2],JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log({builds,full:rows[8],partial:rows[1]});
