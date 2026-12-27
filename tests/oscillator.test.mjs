import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT} from './util.mjs';

const sample=compile(join(ROOT,'examples/oscillator/main.wl'));
function experiment(){
  const p=instantiate(sample);
  p.init();
  const {api}=ports(p);
  return {p,read:values=>{api.write(values);p.tick();return api.read();}};
}

// Independent control integrates the second-order ODE in JS binary64
// with RK4. The two segments end exactly at the supplied change time.
// No calls to WorldLang, analytic formulas or oscillator drawing helpers.
function reference(start,m,k,ratio,duration) {
  let [x,v]=start;
  const count=Math.ceil(4096*duration);
  if (!count)return start;
  const h=duration/count;
  const b=2*ratio*Math.sqrt(k*m);
  const acc=(q,u)=>(-k*q-b*u)/m;
  for(let i=0;i<count;i++){
    const a1=acc(x,v);
    const v2=v+.5*h*a1,a2=acc(x+.5*h*v,v2);
    const v3=v+.5*h*a2,a3=acc(x+.5*h*v2,v3);
    const v4=v+h*a3,a4=acc(x+h*v3,v4);
    x+=h*(v+2*v2+2*v3+v4)/6;
    v+=h*(a1+2*a2+2*a3+a4)/6;
  }
  return [x,v];
}
const tolerance=[0.000002,0.00002]; // metres, metres per second
function match(actual,ref,peak) {
  for(let j=0;j<2;j++) {
    const error=Math.abs(actual[j]-ref[j]);
    peak[j]=Math.max(peak[j],error);
    assert.ok(error<tolerance[j],JSON.stringify({j,actual,ref,error}));
  }
}
test('independent RK4 control across the damping transition, extreme parameters and a change in mid-flight',t=>{
  const {read}=experiment();
  const peak=[0,0];
  let count=0;
  for(const [mass,stiffness,displacement] of [[.5,36,.12],[1,16,.1],[4,4,.05]]) {
    for(const zeta of [0,.18,.9,.99999,1,1.00001,1.1,1.8,2]) {
      for(const at of [0,.08,.42,1,2.3,4]) {
        for(const switchAt of [0,.39]) {
          const initial=[displacement,0];
          const s=read({mass,stiffness,displacement,zeta,seconds:at*2,switchAt});
          const boundary=Math.min(at,switchAt);
          const p=reference(initial,mass,stiffness,.18,boundary);
          match(s.experiment,reference(p,mass,stiffness,zeta,at-boundary),peak);
          match(s.reference,reference(initial,mass,stiffness,1,at),peak);
          count+=2;
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({states:count,maxAbsError:peak,tolerance}));
});

test('zero damping conserves energy. Passive damping dissipates energy. Critical and overdamped cases stay positive',()=>{
  const {read}=experiment();
  for(const zeta of [0,.2,1,2]) {
    let last=.08;
    let crossing=false;
    for(let i=0;i<=240;i++){
      const s=read({seconds:i/30,zeta});
      if(zeta===0)assert.ok(Math.abs(s.joules[1]-.08)<1e-6);
      else assert.ok(s.joules[1]<=last+1e-7);
      if(s.experiment[0]<0)crossing=true;
      if(zeta===2&&i>10)assert.ok(s.experiment[0]>s.reference[0]);
      if(zeta===1)assert.deepEqual(s.experiment,s.reference);
      last=s.joules[1];
    }
    assert.equal(crossing,zeta<1);
  }
});

test('piecewise update keeps position and velocity continuous. Scrubbing and play reuse the cached trajectories',()=>{
  const {p,read}=experiment();
  const original=read({seconds:2,zeta:.18});
  const changed=read({switchAt:1,zeta:1.8});
  assert.deepEqual(changed.experiment,original.experiment);
  assert.equal(changed.sampleCount,original.sampleCount+1);
  const next=read({seconds:3});
  assert.equal(next.sampleCount,changed.sampleCount);
  assert.notDeepEqual(next.experiment,read({switchAt:0}).experiment);
  const clock=read({seconds:2,playingPaused:true});
  const pointer=(kind,x,y)=>p.pointer(kind,(x-640)/360,(360-y)/360,0,0,0);
  pointer(1,914.5,312);pointer(2,914.5,312);
  const sampled=read({});
  assert.ok(Math.abs(sampled.sampleTime-2)<1e-5);
  assert.equal(sampled.sampleCount,clock.sampleCount);
  pointer(1,289,557);pointer(2,289,557);
  const critical=read({});
  assert.equal(critical.ratio,1);
  assert.deepEqual(critical.reference,critical.experiment);
  p.key('KeyR',true);p.key('KeyR',false);
  assert.deepEqual(read({}).experiment,clock.experiment);
  p.view();p.drain();
});
