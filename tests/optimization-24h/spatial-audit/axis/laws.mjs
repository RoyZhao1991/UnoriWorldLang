import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {ROOT,mem,overlay,VIEW} from './base/tests/util.mjs';
import {compile} from './base/src/compile.mjs';
import {instantiate} from './base/wl.mjs';
import {validate} from './base/verify/index.mjs';
import {sha,build} from './base/tests/optimization-24h/spatial/harness.mjs';
import assert from 'node:assert/strict';
export const law=resolve(ROOT,'lib/spatial.wl');
export const reference=readFileSync(law,'utf8');
const start=reference.indexOf('  let d=min(a.hi');
const stop=reference.indexOf('  if d.x==0.0');
const end=reference.indexOf('  if encloses(a,b){return');
assert.ok(start>=0&&stop>start&&end>stop);
const lazy=['x','y','z'].map(v=>'  let '+v+'=min(a.hi.'+v+',b.hi.'+v+')-max(a.lo.'+v+',b.lo.'+v+')\n  if '+v+'<0.0{return Relation{kind:APART}}\n').join('');
const normal=reference.slice(start,stop);
const classify=reference.slice(stop,end);
const decimal=classify.replaceAll('d.','');
const shared=prefix=>['x','y','z'].map(v=>'  let '+v+'0='+prefix+v+'==0.0\n').join('')+classify.replaceAll(/d\.([xyz])==0\.0/g,'$10').replaceAll('d.',prefix);
const incident=shared('').replace(
 '  if x0&&y0&&z0{return Relation{kind:POINT}}\n  if (x0&&y0)||(y0&&z0)||(z0&&x0){return Relation{kind:EDGE}}',
 '  if x0&&y0{return Relation{kind:if z0{POINT}else{EDGE}}}\n  if z0&&(x0||y0){return Relation{kind:EDGE}}');
assert.notEqual(incident,shared(''));
const tail=reference.indexOf('\n}',end);
const nested=lazy.split('\n').filter(r=>r.includes('  let ')).map((r,i)=>'  '.repeat(i)+r+'\n'+'  '.repeat(i+1)+'if !('+'xyz'[i]+'<0.0){').join('\n')+'\n'+
 (incident+reference.slice(end,tail)).split('\n').map(line=>'      '+line).join('\n')+
 '\n      }\n    }\n  }\n  return Relation{kind:APART}';
export const texts={
 nested:reference.slice(0,start)+nested+reference.slice(tail),
 old:reference,
 staged:reference.slice(0,start)+lazy+decimal+reference.slice(end),
 reuse:reference.slice(0,start)+normal+shared('d.')+reference.slice(end),
 selective:reference.slice(0,start)+lazy+incident+reference.slice(end),
 combined:reference.slice(0,start)+lazy+shared('')+reference.slice(end),
};
export const harness=`use geo from "std/spatial"
input lowA:vec3=vec3(0.0)
input highA:vec3=vec3(1.0)
input lowB:vec3=vec3(1.0)
input highB:vec3=vec3(2.0)
output kind:i32=0
output axis:i32=0
output areaBits:i32=0
output status:i32=0
on tick(_dt){
 let r=geo.relate(geo.Box{lo:lowA,hi:highA},geo.Box{lo:lowB,hi:highB})
 kind=r.kind
 axis=r.axis
 areaBits=bits(r.area)
 status=r.status
}
`+VIEW;
export const version=(p,kind)=>({readFile:overlay({[law]:texts[kind],[p.file??mem]:p.text})});
export const execution=(p,kind,opts={})=>build(p,{...version(p,kind),...opts});
export const module=(p,kind,opt=true)=>compile(p.file??mem,{...version(p,kind),opt,portable:true,verify:validate});
export function direct(kind,opt=true,code=harness){
 const c=module({text:code},kind,opt);
 assert.deepEqual(c.diags.json(),[]);
 if(opt)assert.ok(c.proof.ok);
 const w=instantiate(c);w.init();
 const pos=s=>c.meta.state['main.'+s].addr>>2;
 const input=['lowA','highA','lowB','highB'].map(pos),out=['kind','axis','areaBits','status'].map(pos);
 const tick=w.X.tick;
 function run(v){
  for(let j=0;j<4;j++){
   const i=input[j];w.f32[i]=v[3*j];w.f32[i+1]=v[3*j+1];w.f32[i+2]=v[3*j+2];
  }
  tick();
  return out.map(i=>w.i32[i]);
 }
 const state=Buffer.from(w.X.memory.buffer).subarray(...w.meta.stateRange);
 const meta={kind,opt,law:sha(texts[kind]),wasmBytes:c.wasm.length,ir:c.report.ir,memory:w.X.memory.buffer.byteLength,shader:sha(c.wgsl)};
 return {run,out,input,state,c,w,meta};
}
