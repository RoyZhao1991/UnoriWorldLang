// CPU only. Invoke node oracle.mjs to type-check and compile both pure WL
// versions, then measure convergence independently of the generated code.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {check} from '../../src/check.mjs';
import {Diags} from '../../src/diag.mjs';
import {normalGradient} from '../../src/normal-gradient.mjs';
import {mem,overlay,VIEW} from '../util.mjs';
import {compile} from '../../src/compile.mjs';

const read=f=>readFileSync(new URL(f+'.wl',import.meta.url),'utf8');
export const helpers=read('helpers');
export const material={nested:read('nested'),flat:read('flat')};
export function program(mode='nested'){
  assert.ok(mode==='nested'||mode==='flat');
  return 'use s from "std/stock"\n'+(mode==='nested'?helpers:'')+material[mode]+
    '\nworld {place s.Block with Water at Transform{}}\n'+VIEW;
}
const slots={
  ex(e){
    if(e.k==='bool')return String(e.v);
    assert.equal(e.k,'float');
    return e.v+'f';
  },
  ty:t=>t.k==='vec'?t.name+'f':t.name
};
export function gradient(mode='nested',name='testSlope'){
  const d=new Diags(),prog=check(mem,overlay({[mem]:program(mode)}),d);
  assert.deepEqual(d.json(),[]);
  const fn=prog.batches.find(b=>b.mat.name==='Water').mat.fns.surface;
  return normalGradient(fn,slots,name);
}

const sample=(point,face,tint,dx,dy)=>({point,face,tint,dx,dy});
// All inputs are binary32-exact. The last pair exercises linearity in d.
export const cases=[
  sample([0,0,0],[0,0,1],[0,0,0,0],[1,0,0],[0,1,0]),
  sample([.75,-.375,.125],[0,0,1],[.75,.25,.5,.375],[.5,-.25,0],[0,1,0]),
  sample([-.5,.625,-.375],[-1,0,0],[0,.5,.25,1],[0,1,-.5],[0,.75,.25]),
  sample([.25,.125,1.5],[0,-1,0],[1,0,.5,.125],[.25,0,.75],[-.5,0,.125]),
  sample([-1.25,1.125,-.625],[0,0,-1],[.25,.625,.875,.5],[1,.5,-.25],[-.5,1,.75]),
  sample([.0625,-.25,.75],[1,0,0],[1,1,1,1],[0,0,0],[.25,.25,.25]),
  sample([-.25,-.5,.5],[0,1,0],[.125,.375,.625,.875],[1,0,-.5],[-.5,0,.25])
];

// Evaluate values only. Directional derivatives below use perturbed
// points and do not duplicate the compiler's chain or normalization rules.
function wave([x,y,z],[a,b,c],t){
  const phi=x*a+y*b+z*c+t;
  return [Math.sin(phi+y*c-z*b),Math.cos(z*a-x*c-phi),Math.sin(phi+(x*b-y*a)/2)];
}
function normal([x,y,z],[u,v,w],[r,g,b,t]){
  const q=[y/2+r,z/2+g,x/2+b];
  const [a0,a1,a2]=wave([x,y,z],q,t);
  const [b0,b1,b2]=wave([q[0]+a0/4,q[1]+a1/4,q[2]+a2/4],[z,x,y],z/2);
  const h=[u+a0/4-b0/8+(a1*b2-a2*b1)/16,
           v+a1/4-b1/8+(a2*b0-a0*b2)/16,
           w+a2/4-b2/8+(a0*b1-a1*b0)/16];
  const length=Math.hypot(...h);
  // For unit faces, |a|, |b| <= sqrt(3), |cross(a,b)| <= 3.
  assert.ok(length>.16);
  return h.map(x=>x/length);
}
export function oracle(sample){
  return estimate(sample,1/1024);
}
function estimate({point,face,tint,dx,dy},h){
  const column=d=>{
    const at=k=>normal(point.map((x,i)=>x+k*h*d[i]),face,tint);
    const m2=at(-2),m=at(-1),p=at(1),p2=at(2);
    return p.map((v,i)=>(8*(v-m[i])-(p2[i]-m2[i]))/(12*h));
  };
  return {n:normal(point,face,tint),dx:column(dx),dy:column(dy)};
}
export function convergence(){
  const error=(x,y)=>Math.max(...x.map((v,i)=>Math.abs(v-y[i])));
  const inner=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const delta=[],axes=['dx','dy'];
  for(const h of [1/64,1/128,1/256,1/512]){
    let worst=0;
    for(const s of cases){
      const coarse=estimate(s,h),fine=estimate(s,h/2);
      for(const axis of axes)worst=Math.max(worst,error(coarse[axis],fine[axis]));
    }
    delta.push(worst);
  }
  const values=cases.map(oracle);
  const tangent=Math.max(...values.flatMap(v=>axes.map(axis=>Math.abs(inner(v.n,v[axis])))));
  assert.ok(delta.at(-1)<1e-9&&tangent<1e-10);
  for(let i=1;i<delta.length;i++)assert.ok(delta[i]<delta[i-1]/10);
  assert.ok(Math.hypot(...values.at(-2).dx)===0);
  assert.ok(error(values.at(-1).dy,values.at(-1).dx.map(x=>-x/2))<1e-10);
  return {cases:values.length,delta,tangent};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const report=convergence();
  for(const mode of ['nested','flat']){
    const {wasm}=compile(mem,{readFile:overlay({[mem]:program(mode)})});
    assert.ok(WebAssembly.validate(wasm));
    const code=gradient(mode);
    assert.ok(code,mode+' needs a generated normal gradient');
    report[mode]={wasmBytes:wasm.length,slopeBytes:code.length};
  }
  console.log(JSON.stringify(report,null,2));
}
