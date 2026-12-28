import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {ROOT,build,diagnose,VIEW,rng} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

const example=join(ROOT,'examples/optical-model/main.wl');
const close=(x,y,tol=4e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
const pair=(x,y)=>x.forEach((v,i)=>close(v,y[i]));

// Independent reference: normalize the incoming direction, apply Snell's
// angular law twice, intersect the planes, then multiply power coefficients
// separately for the two fixed polarizations. No compiler model is used.
function ray(q,d,n,thickness,gap){
  const radius=Math.hypot(d[0],d[1]);
  const az=radius===0?[1,0]:[d[0]/radius,d[1]/radius];
  const a=Math.atan2(radius,d[2]),b=Math.asin(Math.sin(a)/n);
  const c=Math.asin(n*Math.sin(b));
  const advance=(p,t,h)=>p.map((v,i)=>v+h*Math.tan(t)*az[i]);
  const exit=advance(q,b,thickness),p=advance(exit,c,gap);
  function power(i,j,x,y){
    const u=Math.cos(x),v=Math.cos(y),num=4*i*j*u*v;
    return [num/(i*u+j*v)**2,num/(i*v+j*u)**2];
  }
  const first=power(1,n,a,b),last=power(n,1,b,c);
  return {exit,p,transmission:(first[0]*last[0]+first[1]*last[1])/2};
}

const slab='optics window slab {front:0.0,back:1.0,receiver:2.0,ior:1.5,center:vec2(0.0),half:vec2(1.0)}';
const consumer=`
input p:vec2=vec2(0.0)
input d:vec3=vec3(0.0,0.0,1.0)
output code:i32=0
output weight:f32=0.0
output entry:vec2=vec2(0.0)
output departure:vec2=vec2(0.0)
output dest:vec2=vec2(0.0)
output columns:vec4=vec4(0.0)
on tick(_dt){
  code=window_status(p,d)
  weight=window_transmission(p,d)
  if window_valid(p,d){
    entry=window_entry(p,d)
    departure=window_exit(p,d)
    let jet=window_eval(entry,d)
    columns=vec4(jet.dx,jet.dy)
    dest=window(entry,d)
  }
}`;
function instrument(n,opt=true){
  const c=build(slab.replace('1.5',String(n))+consumer,{opt,portable:true});
  assert.equal(c.report.equations[0].strategy,'affine');
  assert.equal(c.report.equations[0].updates,1);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return (q,d)=>{api.write({p:q,d});p.tick();return api.read();};
}

test('parallel interfaces: independent angular transport, inverse, Jacobian and Fresnel power',()=>{
  const random=rng(351);
  for(const n of [1,1.5,.8]){
    const sample=instrument(n);
    for(let i=0;i<64;i++){
      const q=[random()*.4-.2,random()*.4-.2];
      const d=i===0?[0,0,1]:[(random()-.5)*.5,(random()-.5)*.5,1];
      const {p,exit,transmission}=ray(q,d,n,1,1);
      for(const scale of [1,13,.125]){
        const r=sample(p,d.map(x=>x*scale));
        assert.equal(r.code,0);
        pair(r.entry,q);pair(r.departure,exit);pair(r.dest,p);
        close(r.weight,transmission);
        assert.deepEqual(r.columns,[1,0,0,1]);
      }
    }
  }
  // Brewster incidence: the p component crosses both faces losslessly.
  const brewster=ray([0,0],[1.5,0,1],1.5,1,1);
  close(instrument(1.5,false)(brewster.p,[1.5,0,1]).weight,brewster.transmission);
});

test('both aperture boundaries and critical or invalid rays have explicit status and zero weight',()=>{
  const glass=instrument(1.5),rare=instrument(.8);
  for(const [fn,p,d,code] of [
    [glass,[0,0],[0,0,0],1],[glass,[0,0],[.1,0,-1],1],[glass,[0,0],[1,0,0],1],
    [rare,[0,0],[.9,0,.3],2],[rare,[0,0],[.8,0,.6],2],
    [glass,[1,0],[0,0,1],3],[glass,[0,-1],[0,0,1],3],
    [glass,[.5,0],[1.15,0,1],4],[glass,[0,-.5],[0,-1.15,1],4]
  ]){
    const r=fn(p,d);
    assert.equal(r.code,code);
    assert.equal(r.weight,0);
  }
});

test('optics geometry is checked in f32 and errors point to the declaration',()=>{
  const cases=[
    ['slab','wedge','unknown optical model'],['back:1.0','back:0.0','back must follow'],
    ['receiver:2.0','receiver:1.000000001','receiver must follow'],['ior:1.5','ior:-0.3','positive'],
    ['ior:1.5','ior:1e30','square'],['center:vec2(0.0)','center:vec2(1e20)','aperture'],
    ['half:vec2(1.0)','half:vec2(0.0,1.0)','aperture'],['half:vec2(1.0)','half:1.0','vec2'],
    ['ior:1.5','ior:k','literal'],['ior:1.5','ior:1.0,ior:1.1','duplicate'],
    ['ior:1.5','index:1.5','unknown slab parameter'],['ior:1.5,','','missing slab parameter']
  ];
  for(const [was,now,reason] of cases){
    const [e]=diagnose(slab.replace(was,now)+VIEW);
    assert.equal(e.code,'E0464');assert.equal(e.line,1);assert.ok(e.message.includes(reason),e.message);
  }
  assert.ok(diagnose(slab+'\nfn window_exit(){}'+VIEW).some(e=>e.code==='E0202'));
});

test('configured imports derive independent laws with public companions',()=>{
  const module='@option pub const index:f32=1.5\npub '+slab.replace('ior:1.5','ior:index');
  const src=`use a from "./lens.wl" with {index:1.0}
use b from "./lens.wl" with {index:1.5}
output result:vec2=vec2(0.0)
on tick(_dt){
  let q=vec2(0.0)
  let d=vec3(0.0,0.0,1.0)
  result=vec2(a.window_transmission(q,d),b.window_transmission(q,d))
}`;
  const c=build(src,{portable:true},{'lens.wl':module});
  const p=instantiate(c);p.init();p.tick();
  pair(p.state('main.result'),[1,.9216]);
  assert.deepEqual(c.report.opticalModels.map(m=>m.inputs.ior),[1,1.5]);
});

test('standalone interactive example, analytic provenance and differentiable equation',()=>{
  const c=compile(example,{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  const [m]=c.report.opticalModels;
  assert.equal(m.model,'slab');assert.equal(m.name,'plate');
  assert.equal(m.strategy,'analytic');assert.ok(m.functions.includes('plate_entry'));
  const x=instantiate(c);x.init();x.tick();x.view(0,1280,720);
  assert.equal(x.state('main.status'),0);
  x.key('Space',1);
  for(let i=0;i<60;i++)x.tick();
  x.view(0,1280,720);
  assert.equal(x.state('main.status'),4);
  assert.equal(x.state('main.power'),0);
  const d=[.3,.1,.9],q=[.01,-.3],map=equationModel(example,'plate',[d]);
  const {back,front,receiver,ior}=m.inputs;
  const {p}=ray(q,d,ior,back-front,receiver-back);
  const r=map.eval(...q);
  pair(r.slice(0,2),p);assert.deepEqual([...r.slice(2)],[1,0,0,1]);
});

test('the same derived helpers lower into a pure compute kernel without a host call',()=>{
  const c=build(slab+`
storage samples:[vec4;3]
compute rays(i) tick -> samples {
  let p=vec2(0.1*f32(i),0.0)
  let d=vec3(0.0,0.0,1.0)
  return vec4(window_exit(p,d),window_transmission(p,d),f32(window_status(p,d)))
}`,{portable:true});
  const [job]=c.meta.compute.jobs;
  assert.deepEqual(job.reads,[]);
  assert.match(job.code,/fn f_\d+_window_transmission\(/);
  assert.match(job.code,/fn f_\d+_window_status\(/);
  assert.doesNotMatch(job.code,/window_(solve|search)|NaN|Infinity/);
});

test('grazing rays retain weak nonzero transmitted power',()=>{
  const c=build(slab.replace('receiver:2.0','receiver:1.0000001192092896')
    .replace('half:vec2(1.0)','half:vec2(14.0)')+consumer,{portable:true});
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  const dz=1e-8,n=1.5;
  api.write({d:[1,0,dz]});p.tick();
  const {code,weight}=api.read();
  assert.equal(code,0);
  // Leading term as cos(incidence) tends to zero from above.
  close(weight/(dz*dz),8*(1+n**4)/(n*n-1),.0001);
});
