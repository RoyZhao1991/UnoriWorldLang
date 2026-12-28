import {path,load} from './paths.mjs';
const {focus}=await load('tests/focus.mjs');
const {instantiate}=await load('wl.mjs');
const {instanceRays}=await load('runtime/ray-geometry.js');
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const F=Math.fround,hash=a=>createHash('sha256').update(a).digest('hex');
const snapshots={};
function read(file){
 const bytes=readFileSync(path('evidence/'+file+'.json'));
 snapshots[file]=hash(bytes);return JSON.parse(bytes);
}
const measurements=read('projection/field/quality'),prior=read('projection/quality');
const cert=read('projection/certificate'),other=read('continuation/forward');
export const refs=other.rows.concat(cert.points.map(p=>({...p,kind:'hidden'})));
assert.equal(refs.length,164);
const entry=path('acceptance/07/functions/triptych/main.wl');
const wl=readFileSync(entry,'utf8').replace('rayMediumDepth:1','rayMediumDepth:1,raySunPaths:9');
snapshots.program=hash(wl);
assert.equal(snapshots.program,measurements.info.trace.source);
const c=focus(wl,{entry});
assert.deepEqual(c.diags.json(),[]);
const M=new WebAssembly.Module(c.wasm),m=c.meta;
snapshots.wasm=hash(c.wasm);
snapshots.archivedWasm=measurements.info.trace.wasm;
if(process.env.WL_PIN_WASM==='1')assert.equal(snapshots.wasm,snapshots.archivedWasm);
assert.ok(!m.deltaPlanes);
function section(name){
 const [bytes]=WebAssembly.Module.customSections(M,'world.'+name);
 return bytes;
}
const sections={vertices:section('vertices'),indices:section('indices')};
const frames=new Map();
for(const width of new Set(refs.map(r=>r.w))){
 const p=instantiate(c);p.init();
 const w=width,tx=refs.filter(q=>q.w===w).map(r=>r.t);
 for(let i=0;i<=Math.max(...tx);i++){
  if(i)p.tick();
  if(!tx.includes(i))continue;
  p.view(0,w,w*9/16);
  const base=m.layout.frame.addr/4;
  const f=Array.from(p.f32.slice(base,base+40)),phase=p.f32[m.layout.uniforms.addr/4];
  let elapsed=0;for(let t=0;t<i;t++)elapsed=F(elapsed+F(1/60));
  assert.equal(phase,elapsed);
  const object=instanceRays(m,sections,p.f32,p.i32,m.nStatic).find(o=>o.positions.every((v,i)=>i%3!==2||v===12));
  assert.ok(object&&object.indices.length===6);
  const b=Array.from(object.indices).map(i=>Array.from(object.positions.slice(3*i,3*i+3)));
  if(!snapshots.panel)snapshots.panel=b;else assert.deepEqual(snapshots.panel,b);
  frames.set(w+'/'+i,{phase,cam:[f[20],f[25]],sun:f.slice(32,35),light:f[36]});
 }
}
snapshots.frames=hash(JSON.stringify([...frames]));
export const source=snapshots;
export const frame=p=>frames.get(p.w+'/'+p.t);
export function gpu(p){
 const row=(runs,k)=>runs.rows.find(a=>a.k===k&&a.w===p.w&&a.t===p.t).points.find(a=>a.x===p.x&&a.y===p.y&&a.kind===p.kind);
 const err=r=>r.rgb.reduce((a,b)=>a+b,0)/p.rgb.reduce((a,b)=>a+b,0)-1;
 return {trace:err(row(prior,'trace')),projected:err(row(prior,'projected')),field:err(row(measurements,'projected'))};
}
// Two lawful sequences for the multiply/add portion. No attempt to infer
// a particular backend's contraction, denormal or inverse-sqrt policy.
export function receiver(q,fused=false){
 const {cam}=frame(q),{x,y,w}=q,h=w*9/16;
 const ndc=[F(F((x+.5)/w)*2-1),F(1-F((y+.5)/h)*2)];
 const dir=[F(cam[0]*ndc[0]),F(cam[1]*ndc[1]),-1];
 const acc=(a,b,c)=>F((fused?a*b:F(a*b))+c);
 const dot=(a,b)=>acc(a[2],b[2],acc(a[1],b[1],F(a[0]*b[0])));
 const inv=F(1/Math.sqrt(dot(dir,dir)));
 const d=dir.map((v,i)=>F((i===2?-v:v)*inv)),p=[2*dir[0],2*dir[1],F(2+2*F(-1+F(.002)))];
 const triangles=[source.panel.slice(0,3),source.panel.slice(3)];
 const shear=d.slice(0,2).map(v=>F(v/d[2]));
 const edge=(a,b)=>{
   if(a[0]>b[0]||a[0]===b[0]&&a[1]>b[1])return -edge(b,a);
   return acc(a[1],b[0],-F(a[0]*b[1]));
 };
 let nearest=Infinity;
 for(const tri of triangles){
   const points=tri.map(v=>v.map((u,i)=>F(u-p[i])));
   const [a,b,c]=points.map(v=>v.slice(0,2).map((u,i)=>acc(-v[2],shear[i],u)));
   const w=[edge(b,c),edge(c,a),edge(a,b)];
   if(w.some(v=>v<0)&&w.some(v=>v>0))continue;
   const den=F(F(w[0]+w[1])+w[2]),det=F(den*d[2]);
   const t=F(dot(w,points.map(v=>v[2]))/det);
   nearest=Math.min(nearest,t);
 }
 assert.ok(Number.isFinite(nearest));
 const hit=p.map((v,i)=>acc(nearest,d[i],v));
 return {ndc,dir,p,d,hit};
}
