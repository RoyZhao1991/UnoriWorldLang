import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay,diagnose,VIEW} from './util.mjs';
import {ports} from '../runtime/ports.js';
import {instantiate} from '../wl.mjs';
import {explainNetwork} from '../src/network.mjs';

const file=join(ROOT,'tests/transient-charge/main.wl');
const text=readFileSync(file,'utf8');
function create(opt=true,source=text){
  const c=compile(file,{opt,portable:true,verify:validate,readFile:overlay({[file]:source})});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  return {n:c.report.networks[0],run(u={}){api.write(u);w.tick();return api.read();},
    counters:()=>c.report.relationCache.map(r=>new Int32Array(w.X.memory.buffer)[r.base>>2])};
}
const total=o=>o.volts.map((v,i)=>v+o.low[i]);
const max=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));

// The middle electrode moves across each unit contact. Reduce the
// two outside Thevenin branches analytically in binary64. This uses
// neither the WL box routine nor its middle-first pivot schedule.
function advance(old,{gap,amps,delta,farads,shunts,density,reference}){
  const overlap=Math.max(0,1-Math.abs(gap)),g=density*overlap;
  const h=farads.map((f,j)=>f/delta+shunts[j]);
  const q=farads.map((f,j)=>old[j]*f/delta+shunts[j]*reference+(j?0:amps));
  const y=(q[1]+q[0]*g/(h[0]+g)+q[2]*g/(h[2]+g))/
    (h[1]+h[0]*g/(h[0]+g)+h[2]*g/(h[2]+g));
  const x=(q[0]+g*y)/(h[0]+g),z=(q[2]+g*y)/(h[2]+g);
  return {v:[x,y,z],currents:[g*(x-y),g*(y-z)],overlap};
}
test('a third-party electrical vocabulary advances the same spatial storage law through disconnections and changes of supply',t=>{
  for(const opt of [true,false]){
    const {n,run}=create(opt);
    assert.equal(n.spatial.module,'rc');
    assert.equal(n.spatial.candidates.length,6);
    assert.equal(n.balances.filter(e=>e.storage).length,3);
    assert.deepEqual(n.systems[0].steps.map(s=>s.pivot),['middle','right','left']);
    assert.match(explainNetwork(n),/capacity\(middle\).*previous\(middle\).*carry\(middle\).*delta/);
    let prior=[5,-3,8],expected=prior;
    let voltage=0,current=0,imbalance=0,reported=0;
    for(let k=0;k<4096;k++){
      const u={amps:[2,-1,0,4][Math.floor(k/53)%4],gap:[0,.25,.5,1,1.5,-.25][Math.floor(k/37)%6],
        delta:[1/64,1/128,1/32][k%3],density:[4,0,2][Math.floor(k/59)%3],
        farads:[1,2,.5],shunts:k%89<22?[0,0,0]:[.125,.0625,.25],reference:k%177<93?-2:1};
      const next=advance(expected,u);
      const o=run({...u,replace:k===0,initial:[5,-3,8]});
      assert.equal(o.code,0,JSON.stringify({k,u,o}));
      assert.equal(o.area,next.overlap);
      assert.equal(Math.abs(o.normal),next.overlap?1:0);
      const v=total(o);
      voltage=Math.max(voltage,max(v,next.v));
      current=Math.max(current,max(o.current,next.currents));
      reported=Math.max(reported,o.error);
      // Independent nodal balance from the *reported* state, including
      // the retained low part, the two probe directions and the shunts.
      const f=[o.current[0]-u.amps,o.current[1]-o.current[0],-o.current[1]];
      for(let j=0;j<3;j++)imbalance=Math.max(imbalance,Math.abs(
        f[j]+u.farads[j]*(v[j]-prior[j])/u.delta+u.shunts[j]*(v[j]-u.reference)));
      prior=v;expected=next.v;
    }
    assert.ok(voltage<1e-6&&current<3e-6&&imbalance<1e-5&&reported<1e-5);
    t.diagnostic(JSON.stringify({opt,steps:4096,voltage,current,imbalance,reported}));
  }
});

test('free isolated nodes keep charge, small increments survive many steps, and relation caches ignore storage history',()=>{
  const {run,counters}=create();
  const hi=2**24,base=[hi,5,-2],shunts=[0,0,0];
  let o=run({replace:true,initial:base,gap:1.5,shunts,amps:1,delta:1/64});
  assert.equal(o.code,0);
  assert.deepEqual(o.volts,base);assert.deepEqual(o.low,[1/64,0,0]);
  assert.deepEqual(counters(),[1,1,1,1,1,1]);
  for(let k=2;k<=4096;k++){
    o=run({replace:false});
    assert.equal(o.code,0);
    assert.deepEqual(total(o),[hi+k/64,5,-2]);
  }
  assert.deepEqual(counters(),[1,1,1,1,1,1]);
  o=run({amps:0,delta:1/128,farads:[7,3,.5]});
  assert.deepEqual(total(o),[hi+64,5,-2]);
  assert.deepEqual(counters(),[1,1,1,1,1,1]);
  run({gap:.5,replace:true,initial:[1,1,1]});
  assert.deepEqual(counters(),[2,2,1,2,2,2]);
});

test('the stored low word takes part in discharge, source cancellation and contact redistribution',()=>{
  const base=2**24;
  for(const opt of [true,false]){
    const {run}=create(opt);
    for(const source of [base,0]){
      const first=run({gap:2,farads:[1,1,1],delta:1,replace:true,initial:[base,0,0],shunts:[0,0,0],amps:.5});
      assert.deepEqual(total(first),[base+.5,0,0]);
      for(let k=1;k<=20;k++){
        const o=run({replace:false,shunts:[1,0,0],amps:source});
        assert.equal(o.code,0);
        assert.deepEqual(total(o),[source+(base+.5-source)/2**k,0,0]);
        assert.equal(o.error,0);
      }
    }
    // Equal high words, different charge below one ULP. Reconnect
    // both electrodes without any shunt to ground.
    run({gap:2,farads:[1,1,1],delta:1,replace:true,initial:[base,base,base],shunts:[0,0,0],amps:.5});
    const coupled=run({replace:false,gap:0,density:1,amps:0});
    assert.equal(coupled.code,0);
    // (I + Laplacian(path of length 3))^{-1} [1/2,0,0].
    assert.deepEqual(total(coupled),[base+5/16,base+1/8,base+1/16]);
    assert.deepEqual(coupled.current,[3/16,1/16]);
    assert.equal(coupled.error,0);
  }
});

test('continuous discharge converges at first order, with no state advance on invalid input',t=>{
  const {run}=create();
  const errors=[];
  for(const N of [4,8,16,32,64,128,256]){
    let o;
    for(let k=0;k<N;k++){
      o=run({gap:2,shunts:[1,0,0],farads:[1,1,1],initial:[1,0,0],replace:k===0,amps:0,delta:1/N});
      assert.equal(o.code,0);
    }
    const y=total(o)[0];
    assert.ok(Math.abs(y-(1+1/N)**(-N))<1e-6);
    errors.push(Math.abs(y-Math.exp(-1)));
  }
  for(let i=1;i<errors.length;i++)assert.ok(errors[i]<errors[i-1]*.54);
  const saved=total(run({replace:false,amps:1,delta:1/32}));
  for(const bad of [{delta:0},{delta:-1},{farads:[1,0,1]},{farads:[1,1,-1]}]){
    const o=run({delta:1/32,farads:[1,1,1],...bad});
    assert.equal(o.code,14);
    assert.deepEqual(total(o),saved);
  }
  assert.equal(run({farads:[1,1,1]}).code,0);
  t.diagnostic(JSON.stringify({continuousDischargeErrors:errors}));
});

test('advance rejects ambiguous time, improperly typed storage and generated-name collisions',()=>{
  const rc=readFileSync(join(ROOT,'tests/transient-charge/rc.wl'),'utf8');
  const dc=readFileSync(join(ROOT,'tests/spatial-library/dc.wl'),'utf8');
  const more={'rc.wl':rc.replace('../spatial-library/',''),'dc.wl':dc};
  const head=text.slice(0,text.indexOf('input initial'));
  for(const [source,re] of [
    [head.replace('advance delta','advance delta; advance amps'),/duplicate advance/],
    [head.replace('advance delta','advance left'),/time step/],
    [head.replace('solve left','solve left_carry,left'),/reserved compensation/],
    [head.replace('advance delta','advance missing'),/time step/]
  ]){
    const ds=diagnose(source+VIEW,more);
    assert.ok(ds.some(d=>d.code==='E0471'&&re.test(d.message)),JSON.stringify(ds));
  }
  for(const requested of ['left','ground']){
    const minimal='use rc from "rc.wl"\nnetwork only(left:rc.Site,ground:rc.Return,dt:f32){body left;environment ground;advance dt;solve '+requested+'}';
    const d=diagnose(minimal+VIEW,{...more,'rc.wl':more['rc.wl'].replace('->f32{return a.farads}','->i32{return 0}')});
    assert.ok(d.some(e=>e.message.includes('f32')),JSON.stringify(d));
    for(const status of ['',',status:f32=0.0']){
      const law=more['rc.wl'].replace('pub fn exposed','pub struct Invalid {gain:f32=0.0'+status+'}\npub fn exposed')
        .replace(/->dc.Exchange\{\s*return dc.exposed[^}]+}/,'->Invalid{return Invalid{}}');
      const errors=diagnose(minimal+VIEW,{...more,'rc.wl':law});
      assert.ok(errors.some(e=>e.message.includes(status?'i32':'status')),JSON.stringify(errors));
    }
  }
});
