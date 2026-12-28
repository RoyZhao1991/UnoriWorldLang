// The authored WL normals, compared on real WebGPU against value-only
// differentiations in binary64. Test the scalar and vector weight paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,overlay,mem,VIEW} from './util.mjs';
import {Diags} from '../src/diag.mjs';
import {check} from '../src/check.mjs';
import {normalGradient} from '../src/normal-gradient.mjs';
import {wgslFunctions} from '../src/wgsl-functions.mjs';
import {renderTemplate} from '../src/render-functions.mjs';
import {webPage} from '../src/web.mjs';
import {openPages} from './scatter-beam.mjs';
import {focus} from './focus.mjs';
import {read} from './normal-reference/read.mjs';

const entry=join(ROOT,'examples/ribbon/main.wl'),source=readFileSync(entry,'utf8');
const vector=`use s from "std/stock"
material Glass medium two_sided {
  surface(f){
    let p=f.world
    return Medium{normal:mix(p,p.zyx,smoothstep(-0.5,0.5,p)),boundary:true}
  }
}
world {place s.Block with Glass at Transform{}}`+VIEW;
function emit(file,text,name){
  const diags=new Diags(),prog=check(file,overlay({[file]:text}),diags);
  assert.deepEqual(diags.json(),[]);
  const fn=prog.batches.find(b=>b.mat.name==='Glass').mat.fns.surface;
  const shader=normalGradient(fn,{
    ex(e){
      if(e.ref?.k==='uniform'){
        assert.equal(e.ref.name,'phase');
        return 'tint.x';
      }
      if(e.k==='bool')return String(e.v);
      assert.equal(e.k,'float');
      return e.v+'f';
    },ty:t=>t.k==='vec'?t.name+'f':t.name
  },name);
  assert.ok(shader);
  return shader;
}
const {sin,cos}=Math;
const normalize=v=>v.map(t=>t/Math.hypot(...v));
const blend=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u);
function smooth(lo,hi,x){
  const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));
  return t*t*(3-2*t);
}
function ripple(x,y,t,gain){
  const a=16*x+2*y+1.25*sin(6.2*y+2.1*x+.41*t)+.72*sin(5.7*y-3.4*x-.64*t)+.81*t;
  const b=23*y-2.8*x+1.2*cos(7.8*x-1.5*y-.25*t)+.59*sin(7.9*x+3.25*y+.37*t)-.79*t;
  return normalize([gain*.0074*sin(a),gain*.0082*sin(b),1]);
}
function field([x,y],t){
  const q=y+.063*sin(4*x+t*.7)+.031*cos(7.3*x-t);
  const a=ripple(x-3,y+.6,t,1.2),b=ripple(x-2.5,y,-t*.75,.9),c=ripple(x-3.6,y-.6,t*1.4,1.6);
  return normalize(blend(blend(a,b,smooth(-.46,-.14,q)),c,smooth(.14,.46,q)));
}
const channels=p=>p.map((q,i)=>q+(p[2-i]-q)*smooth(-.5,.5,q));
const dx=[1,.25,0],dy=[-.5,1,.25];
function reference(fn,p,t){
  const slope=d=>{
    const h=1e-5,at=k=>fn(p.map((q,i)=>q+h*k*d[i]),t);
    const a=at(-2),b=at(-1),c=at(1),e=at(2);
    return a.map((v,i)=>(v-8*b[i]+8*c[i]-e[i])/(12*h));
  };
  return [fn(p,t),slope(dx),slope(dy)];
}
test('07.03 continuous glass and component ramps preserve GPU normals and both derivatives',async t=>{
  const helper=wgslFunctions(renderTemplate)('safe_normalize3',['vec3f'],'vec3f');
  const shader=`struct NormalGradient { n:vec3f, dx:vec3f, dy:vec3f }
${helper}
${emit(entry,source,'paneSlope')}
${emit(mem,vector,'componentSlope')}
@group(0) @binding(0) var<storage,read> inputs:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> out:array<NormalGradient>;
@compute @workgroup_size(1) fn compare(@builtin(global_invocation_id) id:vec3u){
  let p=inputs[id.x*3u];
  let dx=inputs[id.x*3u+1u].xyz;
  let dy=inputs[id.x*3u+2u].xyz;
  out[id.x*2u]=paneSlope(p.xyz,vec3f(0.,0.,1.),p.wwww,dx,dy);
  out[id.x*2u+1u]=componentSlope(p.xyz,vec3f(0.,0.,1.),p.wwww,dx,dy);
}`;
  const samples=[];
  for(const x of [2.25,3.5,4.125])for(const y of [-.625,-.375,-.25,0,.25,.375,.625])
    for(const time of [0,.625,2.25])samples.push({p:[x,y,.125],time});
  const input=samples.flatMap(({p,time})=>[...p,time,...dx,0,...dy,0]);
  let result;
  await openPages(320,{pane:webPage(focus(source,{entry}))},open=>open('pane',
    async p=>{result=await p.ev('('+read+')(...'+JSON.stringify([shader,input,samples.length])+')');}));
  assert.ok(!result.adapter.fallback);
  assert.equal(result.rows.length,samples.length*24);
  let max=0;
  for(const [i,{p,time}] of samples.entries())for(const [j,fn] of [field,channels].entries()){
    const expected=reference(fn,p,time);
    for(const [a,v] of expected.entries())for(const [k,value] of v.entries()){
      const actual=result.rows[i*24+j*12+a*4+k];
      max=Math.max(max,Math.abs(actual-value));
    }
  }
  t.diagnostic(JSON.stringify({points:samples.length,max}));
  assert.ok(max<1e-5);
});
