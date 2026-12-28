import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,build,diagnose,mem,src,VIEW} from './util.mjs';
import {equationModel,isolateModel} from '../src/equation-model.mjs';
import {ports} from '../runtime/ports.js';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {target,forward} from './triptych-reference.mjs';

const map=(code,t,name='project',more={})=>equationModel(mem,name,[t],src(code+VIEW,more).readFile);
const close=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<=e,a+' vs '+b);
const use=file=>'use field from "'+join(ROOT,'tests',file,'cobalt.wl')+'"';
const consumer=`
input q:vec2=vec2(0.0)
input phase:f32=0.0
input goal:vec2=vec2(0.0)
input tolerance:f32=0.00001
output status:i32=0
output branch:i32=0
output point:vec2=vec2(0.0)
on tick(_dt){
  status=project_status(q,phase)
  if project_valid(q,phase){point=project(q,phase)}
  branch=project_branch_status(q,goal,phase,tolerance)
}`;
function instrument(source){
  const c=build(source,{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return {c,read(options){api.write(options);p.tick();return api.read();}};
}

// Independent vector construction. Resolve normalized tangent and normal
// components at each interface, with no momentum-jump coefficient or
// offset decomposition shared with the generated map.
function ray(q,[x,y],slope,{front,back,receiver,ior,center}){
  function snell(incoming,N,eta){
    const d=N.map(v=>v/Math.hypot(...N));
    const cosine=d.reduce((s,x,i)=>s+x*incoming[i],0);
    assert.ok(cosine>0);
    const tangent=d.map((x,i)=>(incoming[i]-cosine*x)*eta);
    const normal=Math.sqrt(1-Math.hypot(...tangent)**2);
    return d.map((x,i)=>tangent[i]+normal*x);
  }
  const inside=snell([x,y,Math.sqrt(1-x*x-y*y)],[0,0,1],1/ior);
  const out=snell(inside,[...slope,1],ior);
  const entry=q.map((v,i)=>v-(back-front)*inside[i]/inside[2]);
  const point=q.map((v,i)=>v+center[i]+(receiver-back)*out[i]/out[2]);
  return {entry,point};
}

const field=`pub fn tilt(q:vec2,t:f32)->vec2{
  return vec2(0.053*sin(1.2*q.x-0.8*q.y+t),0.07*cos(0.7*q.x+0.4*q.y-0.5*t))
}
pub fn incident(t:f32)->vec2{return vec2(0.2*sin(t),-0.3*cos(0.7*t))}`;
test('different indices, finite distances, imported fields and time-varying directions reproduce vector Snell and central differences',()=>{
  for(const [front,back,receiver,ior,cx,cy,t] of [
    [-2,0,3,1.333,-4,1.2,.35],[1.1,1.55,8.2,1.65,.31,2,-1.8],
    [0,.2,1,.85,.5,-.7,1.1],[2,3.5,5,1,-.2,1,2.1]
  ]){
    const text=`use m from "./normal.wl"
optics project exit_field {
  front:${front},back:${back},receiver:${receiver},ior:${ior},
  center:vec2(${cx},${cy}),half:vec2(4.0),slope:m.tilt,beam:m.incident
}`;
    const model=map(text,t,'project',{'normal.wl':field});
    const ref=([u,v])=>ray([u,v],[.2*Math.sin(t),-.3*Math.cos(.7*t)],
      [.053*Math.sin(1.2*u-.8*v+t),.07*Math.cos(.7*u+.4*v-.5*t)],
      {front,back,receiver,ior,center:[cx,cy]}).point;
    for(let j=0;j<17;j++){
      const q=[Math.cos(.77*j),Math.sin(.44*j)],z=model.eval(...q);
      ref(q).forEach((x,i)=>close(x,z[i]));
      const h=1e-5;
      for(const k of [0,1]){
        const a=q.slice(),b=q.slice();a[k]+=h;b[k]-=h;
        const hi=ref(a),lo=ref(b);
        hi.forEach((x,i)=>close((x-lo[i])/(2*h),z[2+2*i+k],2e-9));
      }
    }
    const inverse=isolateModel(model,[-1,1,-1,1]);
    const p=ref([.12,-.21]),r=inverse.solve(p);
    assert.equal(r.status,'isolated');assert.equal(r.roots.length,1);
    close(r.roots[0].point[0],.12);close(r.roots[0].point[1],-.21);
    assert.equal(inverse.solve(p,{limit:0,cold:true}).status,'unresolved');
    const absent=inverse.solve([100,100]);
    assert.equal(absent.status,'isolated');assert.equal(absent.roots.length,0);
  }
});

const params='front:0.0,back:1.0,receiver:2.0,ior:1.5,center:vec2(0.0),half:vec2(1.0),beam:sun,slope:tilt';
const simple=`fn sun(t:f32)->vec2{return vec2(t,0.0)}
fn tilt(q:vec2,t:f32)->vec2{return vec2(q.y*4.0,0.0)}
optics project exit_field {${params}}`;

test('geometric gates distinguish invalid directions, critical angles, outside faces, back-facing and nonfinite rays',()=>{
  const {read}=instrument(simple+consumer);
  for(const [q,phase,code] of [
    [[0,0],1,1],[[1,0],0,3],[[-.8,0],.6,4],[[0,-.75],.6,5],
    [[0,.25],0,6],[[0,Math.sqrt(.8)/4],0,6]
  ]){
    const r=read({q,phase});assert.equal(r.status,code);assert.equal(r.branch,code);
  }
  for(const [decl,phase,code] of [
    [simple.replace('ior:1.5','ior:0.8'),.8,2],
    [simple.replace('receiver:2.0','receiver:3e38'),.8,7],
    [simple.replace(params,params+',axial:0.8'),0,1]
  ])assert.equal(instrument(decl+consumer).read({phase}).status,code);
  const m=map(simple,0);
  assert.throws(()=>m.image([-.1,.1,.25,.3]),/positive lower bound/);
});

test('a steep transmitting normal can share the flat coefficient with the OTHER quadratic root',()=>{
  const t=.6,k=1.5**2-1,inside=Math.sqrt(1.5**2-t*t),flat=Math.sqrt(1-t*t);
  const slope=2*t/(inside-flat);
  const d=inside+t*slope,n=1+slope*slope;
  close(d+Math.sqrt(d*d-k*n)+n*(flat-inside),0,4e-15);
  const q=[0,slope/4];
  const expected=ray(q,[t,0],[slope,0],{front:0,back:1,receiver:2,ior:1.5,center:[0,0]}).point;
  const z=map(simple,t).eval(...q);
  assert.ok(z.every(Number.isFinite));expected.forEach((v,i)=>close(v,z[i]));
  const r=instrument(simple+consumer).read({q,phase:t,goal:expected});
  assert.equal(r.status,0);assert.equal(r.branch,0);
  expected.forEach((v,i)=>close(v,r.point[i],1e-6));
});

test('valid forward rays, singular inverse branches and failed residuals are distinct',()=>{
  // At normal incidence with n=1.5, a slope gradient of two and unit
  // receiver spacing cancels the derivative of the local exit coordinate.
  const {read}=instrument(simple.replace('q.y*4.0','q.x*2.0')+consumer);
  const r=read({q:[0,0],phase:0});
  assert.equal(r.status,0);assert.equal(r.branch,8);
  assert.equal(read({q:[.2,0],goal:[10,20]}).branch,9);
  assert.equal(read({q:[.2,0],tolerance:0}).branch,9);
});

test('literals, callbacks, implicit state and axial consistency are checked',()=>{
  const cases=[
    [simple.replace('slope:tilt','slope:0.1'),'E0464'],
    [simple.replace(',beam:sun',''),'E0464'],
    [simple.replace(params,params+',axial:-0.8'),'E0464'],
    [simple.replace('fn sun(t:f32)','fn sun()').replace('vec2(t,0.0)','vec2(0.0)'),'E0221'],
    [simple.replace('vec2{return vec2(t,0.0)','vec3{return vec3(t,0.0,0.0)'),'E0203'],
    ['state x:f32=0.1\n'+simple.replace('vec2(t,0.0)','vec2(x,0.0)'),'E0461']
  ];
  for(const [s,code] of cases){
    const ds=diagnose(s+VIEW);assert.ok(ds.some(e=>e.code===code),JSON.stringify(ds));
  }
});

test('the generated equation feeds dynamic inverse and candidate checks in a WL compute kernel',()=>{
  const c=build(simple+`
uniform t:f32=0.0
storage goals:[vec2;4]
storage candidates:[vec4;20]
storage times:[f32;1] from t
storage verified:[i32;4]
compute roots frame -> candidates = inverse(project,goals,[-0.2,0.2,-0.1,0.1],[8,8],t)
compute check(i) frame -> verified {
  let head=candidates[5*i]
  if head.y!=0.0 || head.x<1.0{return -1}
  return project_branch_status(candidates[5*i+1].xy,goals[i],times[0],0.00001)
}`,{portable:true});
  assert.equal(c.meta.compute.live.length,1);
  assert.match(c.meta.compute.jobs.at(-1).code,/project_branch_status/);
  assert.equal(c.report.opticalModels[0].inverse.coverage,'not certified');
  assert.equal(c.report.opticalModels[0].inverse.clipped,false);
});

test('historical moving field: continuous projection, derivatives, isolated roots, orientation and boundary counterexample',()=>{
  const before=use('equation'),after=use('optical-exit');
  const domain=[-1.92,.72,-.29,.29];
  for(const [x,y,w,t] of [[140,29,320,0],[1372,96,1920,.5000001788139343],[3283,125,3840,.01666666753590107]]){
    const a=map(before,t),b=map(after,t);
    for(let i=0;i<64;i++){
      const u=-1.92+2.64*i/64,v=.28*Math.sin(i*2.561);
      const old=a.eval(u,v),current=b.eval(u,v),physics=forward(u+3.6,v+.6,t);
      current.forEach((z,k)=>close(z,old[k],5e-14));
      const [px,py,xx,xy,yx,yy]=current;
      close(px,physics.receiver[0]);close(py,physics.receiver[1]);
      close(xx*yy-xy*yx,physics.jacobian);
    }
    const p=target(x,y,w).slice(0,2);
    const [r,s]=[a,b].map(model=>isolateModel(model,domain).solve(p));
    for(const z of [r,s])assert.equal(z.status,'isolated');
    assert.equal(s.roots.length,3);
    assert.deepEqual(s.roots.map(q=>q.orientation),r.roots.map(q=>q.orientation));
    s.roots.forEach((q,i)=>q.point.forEach((z,k)=>close(z,r.roots[i].point[k],1e-10)));
  }
  const {read}=instrument(after+`
input q:vec2=vec2(0.0)
input phase:f32=0.0
output code:i32=0
on tick(_dt){code=field.project_status(q,phase)}`);
  assert.equal(read({q:[0,0],phase:0}).code,0);
  assert.equal(read({q:[3.911345501261405-3.6,.33739982700819554-.6],phase:-3.016664505004883}).code,4);
});

test('grazing propagation avoids large cancelling offsets and rejects an inconsistent axial cosine',()=>{
  const phase=Math.fround(.999998),q=[0,0];
  const text=simple.replace('q.y*4.0','0.3');
  const r=instrument(text+consumer).read({phase,q});
  const ref=ray(q,[phase,0],[Math.fround(.3),0],{front:0,back:1,receiver:2,ior:1.5,center:[0,0]});
  assert.equal(r.status,0);
  close(r.point[0],ref.point[0],5e-7);
  const wrong=text.replace(params,params+',axial:0.00165');
  assert.equal(instrument(wrong+consumer).read({phase,q}).status,1);
});
