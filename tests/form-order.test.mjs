import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {digest} from './scatter-beam.mjs';

function make(){
  const c=compile(join(ROOT,'examples/form-order/main.wl'),{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return {p,c,api,tick(v={}){
    if(Object.keys(v).length)api.write(v);
    p.tick();
    return api.read();
  },motion(){
    const {addr,words}=p.meta.state['main.points'];
    const data=Buffer.from(p.i32.buffer,addr,words*4);
    assert.equal(words,12288*6);
    return digest(data);
  }};
}

// Binary64 inverse of the two-cell implicit balance. Direct dimensions
// and closed-form areas, no library geometry or sparse factorization.
function heat([a,b],gap,seconds){
  const area=gap?0:.06*.04;
  const link=area/(.008/6+.008/180+.0009);
  const film=44*(2*(.06*.04+.06*.016+.04*.016)-area);
  const power=seconds<9?16:0;
  const left=2.8*60,right=8*60;
  const h=left+film+link,c=right+film+link;
  const x=a*left+24*film+power,y=b*right+24*film;
  const q=h*c-link*link;
  const v=[(x*c+y*link)/q,(y*h+x*link)/q];
  return {v,area,power,flow:link*(v[0]-v[1])};
}

test('form/order: cell storage, contact, typed history, ballistic reference and force arbitration',t=>{
  const app=make(),history=[[24,24]];
  const model=app.c.report.networks[0];
  assert.equal(model.spatial.candidates.length,3);
  assert.equal(model.retained.clock,'program tick');
  const err={},track=(k,x)=>err[k]=Math.max(err[k]??0,Math.abs(x));
  let v=history[0],scatter=0,highest=0,free=0;
  const f=Math.fround;
  let gap=false,restored=0;
  const particle=new Float32Array(app.p.i32.buffer,app.p.meta.state['main.points'].addr,6);
  for(let i=0;i<2880;i++){
    if([132,482,1143,1647,1786,1968].includes(i))gap=!gap;
    const y=particle[1],vy=particle[4];
    const o=app.tick({gap});
    assert.equal(o.status,0);assert.equal(o.beat,(i+1)%1440);
    const r=heat(v,gap,(i%1440)/60);v=r.v;
    const actual=[o.hot,o.cold];history.push(actual);
    for(const j of [0,1])track('temperature',actual[j]-v[j]);
    assert.equal(o.degree,Math.round(o.hot));assert.equal(o.power,r.power);
    track('area',o.area-r.area);track('watts',o.flow-r.flow);
    if(gap){assert.equal(o.area,0);assert.equal(Math.abs(o.flow),0);}
    const delta=Math.min(i%120,120-i%120)/60;
    track('height',o.ballY+.5*9.81*delta**2);
    assert.equal(o.reference,f(-9.81));
    const phase=i%1440,release=phase>=300&&phase<525;
    const rising=release&&phase<380;
    assert.deepEqual([o.force,o.mode],rising?[f(1.6),2]:release?[f(-9.81),0]:[0,3]);
    if(phase>=380&&phase<=397){
      const velocity=f(vy+f(f(-9.81)*f(1/60)));
      assert.equal(particle[4],velocity);
      assert.equal(particle[1],f(y+f(velocity*f(1/60))));
      restored++;
    }
    if(!release)assert.equal(o.excursion,0);
    if(o.excursion>0)scatter++;
    if(o.force>0&&o.reference<0)free++;
    highest=Math.max(highest,o.excursion);
    if(i%5===0)for(let lag=0;lag<=480;lag+=60){
      const [a,b]=history[Math.max(0,i+1-lag)];
      assert.deepEqual([o['history-record-hot-'+lag],o['history-record-cold-'+lag]],[a,b]);
    }
  }
  assert.ok(err.height<2e-6&&err.temperature<2e-5&&err.area<1e-9&&err.watts<2e-5,JSON.stringify(err));
  assert.ok(scatter>400&&highest>2&&free===160&&restored===36);
  const counter=rows=>rows.map(r=>app.p.i32[r.base>>2]);
  const relations=counter(app.c.report.relationCache);
  assert.deepEqual(relations,[7,7,7]);
  t.diagnostic(JSON.stringify({ticks:2880,samples:12288,err,scatter,highest,free,restored,relations}));
});

test('form/order: material edits never modify geometry dynamics, guide release, stop or replay',t=>{
  const a=make(),b=make(),initial=a.motion();
  let changed=0,checked=0;
  const same=o=>{const q={...o};delete q.coating;return q;};
  for(let i=0;i<760;i++){
    const lift=i<46?1.6:i<61?3.2:i<527?.4:2.7;
    const inputs={lift,paused:i>=64&&i<88,gap:i>=70&&i<416};
    const x=a.tick(inputs),y=b.tick({...inputs,finish:1+(Math.floor(i/75)%3)});
    assert.deepEqual(same(x),same(y));
    if(x.coating!==y.coating)changed++;
    if(i%6===0){assert.equal(a.motion(),b.motion());checked++;}
    if(i===46){assert.equal(x.flight,0);assert.equal(x.force,Math.fround(3.2));}
    if(i===61){assert.equal(x.flight,15);assert.equal(x.force,Math.fround(.4));}
    if(i===63){
      const start=a.motion();
      for(let j=0;j<37;j++)assert.deepEqual(a.tick({paused:true}),x);
      assert.equal(a.motion(),start);
    }
    if(i===300||i===755)assert.equal(a.motion(),initial);
  }
  assert.ok(changed>360);
  const [lo,hi]=a.c.meta.stateRange;
  const raw=new Uint8Array(a.p.i32.buffer);
  const saved=raw.slice(lo,hi);
  function replay(){
    for(let i=0;i<520;i++)a.tick({lift:i>99?3.1:.8,gap:i%100>25});
    return [a.p.hash(),a.motion()];
  }
  const expected=replay();
  raw.set(saved,lo);
  assert.deepEqual(replay(),expected);
  t.diagnostic(JSON.stringify({checked,changed,replay:expected}));
});

test('form/order: manual lift during free fall reclaims only acceleration and preserves momentum',()=>{
  const a=make();
  const p=new Float32Array(a.p.i32.buffer,a.p.meta.state['main.points'].addr,6);
  let o;
  for(let i=0;i<386;i++)o=a.tick();
  assert.equal(o.mode,0);
  const [x,y,z,vx,vy,vz]=p;
  const f=Math.fround,t=f(1/60),v=f(vy+f(f(.8)*t));
  o=a.tick({finish:3,lift:.8,gap:true});
  assert.equal(o.mode,2);assert.equal(o.area,0);
  assert.deepEqual([...p],[f(x+f(vx*t)),f(y+f(v*t)),f(z+f(vz*t)),vx,v,vz]);
  for(let i=0;i<79;i++)o=a.tick();
  assert.equal(o.mode,0);
  assert.equal(o.force,o.reference);
});
