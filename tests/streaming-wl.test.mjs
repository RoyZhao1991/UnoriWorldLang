import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,build} from './util.mjs';

function run(c,name='main'){
  const p=instantiate(c);
  p.init();
  const read=k=>p.state(name+'.'+k);
  const at=k=>c.meta.layout[k].addr>>2;
  const words=(k,n)=>{const i=c.meta.state[name+'.'+k].addr>>2;return [...p.i32.subarray(i,i+n)]};
  function view(){
    p.view(0,960,540);
    return {draw:p.i32[at('n_dyn')],visible:p.i32[at('n_visible')],lights:p.f32[at('frame')+39],batch:p.i32[at('insts')+3]};
  }
  return {read,words,view,tick:(n=1)=>{for(let i=0;i<n;i++)p.tick()},p};
}
function acceptance(id){
  const c=compile(join(ROOT,'acceptance','03',id+'.wl'),{verify:validate});
  assert.equal(c.proof.ok,true);
  return run(c,id);
}

test('03.04 procedural tile ownership moves between distant origins and the physical pool is reused',()=>{
  const {read,view,tick}=acceptance('03.04');
  const blob=read('blocks');
  for(let k=0;k<5;k++){
    assert.equal(read('loaded'),k+1);
    assert.equal(read('freed'),k);
    assert.equal(read('owner'),k%2);
    assert.equal(view().visible,64);
    if(k%2)assert.notDeepEqual(read('blocks'),blob);
    else assert.deepEqual(read('blocks'),blob);
    tick(90);
  }
});

test('03.05 model and finish change in the same frame as lamp and particle counts',()=>{
  const {read,words,view,tick,p}=acceptance('03.05');
  const low=view();
  assert.equal(low.visible,2);assert.equal(low.lights,1);
  assert.deepEqual(words('spent',4),[16,160,1,1]);
  tick(60);
  const high=view();
  assert.equal(high.visible,17);assert.equal(high.lights,2);
  assert.equal(read('tier'),1);
  assert.deepEqual(words('spent',4),[240,1888,16,2]);
  const a=p.meta.batches[low.batch],b=p.meta.batches[high.batch];
  assert.notEqual(a.mesh,b.mesh);
  assert.notEqual(a.mat,b.mat);
  tick(60);assert.deepEqual(view(),low);
});

test('03.06 coarse coverage survives a late page, a reversal and repeated predicted handoffs',()=>{
  const {read,tick,view}=acceptance('03.06');
  const fade=[0,0,0,0,.25,.5,.25,0];
  for(let t=0;t<120;t++){
    const a=fade[t%30]??0;
    assert.equal(read('after'),a);
    assert.equal(read('before'),1-a);
    assert.equal(view().visible,a>0?9:1);
    if(t>0)assert.equal(read('prefetched'),1);
    tick();
  }
  assert.equal(read('misses'),0);
});

test('03.08 in-flight costs remain reserved until a cancellation is acknowledged',()=>{
  const {read,tick}=acceptance('03.08');
  tick();
  assert.equal(read('held'),1);assert.equal(read('rejected'),1);
  assert.equal(read('resident'),-1);assert.equal(read('charge'),4096);
  tick(3);assert.equal(read('resident'),1);
  tick(3);assert.equal(read('resident'),0);
  assert.equal(read('recycled'),1);assert.equal(read('failures'),0);
});

test('streaming gives visible tiles priority, rejects malformed levels and retries failures',()=>{
  const {read}=run(build(`use s from "std/streaming" with {TILES:4,LEVELS:2}
    use p from "std/planet"
    state ranked:[i32;4]=[0;4]
    state errors:i32=0
    on start{
      let a=p.Address{}
      let cost=s.Cost{cpu:1}
      let v=s.View{eye:a}
      let b=s.Settings{limit:s.Cost{cpu:3},parallel:1}
      if s.bounds(4,a,1.0) || s.level(-1,0.0,cost) || s.level(0,1.0,cost){errors+=1}
      if s.level(0,0.0,s.Cost{lights: -1}){errors+=1}
      for i in 0..4{
        let x=if i==0 {500.0} else {0.0}
        let z=if i==0 { -2.0} else {if i==1 { -40.0} else { -10.0}}
        s.bounds(i,p.move(a,vec3(x,0.0,z)),1.0)
        s.level(i,0.0,cost)
        if s.level(i,0.0,cost){errors+=1}
      }
      let f=s.predict(v,vec3(500.0,0.0,0.0),1.0)
      s.update(v,f,b,0.0)
      for j in 0..s.count(){ranked[j]=s.candidate(j)}
      if s.target(0)!= -1 || s.pending()!=1{errors+=1}
      let old=s.page(2,0)
      if old.phase!=s.REQUEST || !s.release(2,0,old.ticket){errors+=1}
      s.update(v,f,b,0.0)
      if s.page(2,0).ticket==old.ticket || s.complete(2,0,old.ticket){errors+=1}
      if s.update(s.View{eye:a,forward:vec3(0.0)},v,b,0.0) || s.pending()!=1 {errors+=1}
      s.disable(2)
      if s.page(2,0).phase!=s.CANCEL || s.usage().cpu!=1{errors+=1}
    }`));
  assert.equal(read('errors'),0);
  assert.deepEqual(read('ranked'),[2,3,1,0]);
});

test('streaming declines a non-overlapping upgrade and rejects overflowing charges',()=>{
  const {read}=run(build(`use s from "std/streaming" with {TILES:2,LEVELS:2}
    use p from "std/planet"
    state failures:i32=0
    on start{
      let a=p.Address{}
      let v=s.View{eye:a,height:50.0}
      let z=s.View{eye:a,height:1080.0}
      let cost=s.Cost{cpu:2147483647}
      let cap=s.Settings{limit:cost}
      s.bounds(0,p.move(a,vec3(0.0,0.0,-10.0)),1.0)
      s.level(0,0.0,cost)
      s.level(0,50.0,cost)
      s.update(v,v,cap,0.0)
      s.complete(0,0,s.page(0,0).ticket)
      s.update(v,v,cap,0.0)
      s.update(z,z,cap,0.2)
      if s.page(0,0).weight!=1.0 || s.pending()!=0 || s.usage().cpu!=2147483647 {failures+=1}
      s.disable(0)
      s.bounds(1,p.move(a,vec3(0.0,0.0,-10.0)),1.0)
      s.level(1,0.0,s.Cost{cpu:4})
      s.update(v,v,s.Settings{limit:s.Cost{cpu:4}},0.0)
      if s.pending()!=0 || s.usage().cpu!=2147483647 {failures+=1}
    }`));
  assert.equal(read('failures'),0);
});

test('03.07 a hundred thousand bounded objects are indexed, moved, removed, queried and drawn',()=>{
  const {tick,p,read,view}=acceptance('03.07');
  const addr=k=>p.meta.state['03.07.idx.'+k].addr>>2;
  const n=read('visible');
  assert.ok(n>100&&n<4096);
  assert.equal(view().draw,n);
  const moved=new Set();
  for(let t=1;t<=4;t++){
    tick();
    for(let k=0;k<100;k++)moved.add(t*100+k);
    const [x,y,z]=read('eye');
    const actual=Array.from(p.i32.subarray(addr('hits'),addr('hits')+read('visible'))).sort((a,b)=>a-b);
    const expected=[];
    const slope=Math.tan(Math.PI/8);
    let nearby=0;
    for(let i=0;i<100000;i++){
      const r=moved.has(i);
      if(r&&i%10===0)continue;
      const a=i%100-50-x+(r?4*Math.sin(Math.floor(i/100)/60):0);
      const b=Math.floor(i/100)%100-50-y;
      const depth=z+3*Math.floor(i/10000)-(r?.4*Math.cos(Math.floor(i/100)/60):0);
      if(a*a+b*b+depth*depth<=12.35**2)nearby++;
      const clip=(v,s)=>Math.abs(v)<=depth*s+.35*Math.hypot(1,s);
      if(depth<=14.35&&depth>=-.25&&clip(a,slope*16/9)&&clip(b,slope))expected.push(i);
    }
    assert.equal(p.i32[addr('total')],100000-t*10);
    assert.equal(read('nearby'),nearby);
    assert.deepEqual(actual,expected);
    assert.ok(read('tested')<20000 && p.i32[addr('evaluated')]<20000);
    assert.equal(view().draw,actual.length);
  }
});

test('spatial queries handle collisions, oversized spheres, straddling negative cells and changes of layer',()=>{
  const {read}=run(build(`use idx from "std/spatialindex" with {CAPACITY:8,LAYERS:3,CELL:1.0}
    state bad:i32=0
    state hits:i32=0
    on start{
      if idx.put(-1,vec3(0.0),0.0) || idx.put(0,vec3(0.0), -1.0) || idx.has(8){bad+=1}
      for i in 0..8{idx.put(i,vec3(-2.0+f32(i)*0.125,0.0,0.0),0.125)}
      if idx.sphere(vec3(-2.125,0.0,0.0),0.0)!=1 || idx.result(0)!=0{bad+=1}
      idx.put(3,vec3(100.0,0.0,0.0),101.0)
      idx.put(4,vec3(100.0,0.0,0.0),2.0)
      idx.erase(0)
      idx.erase(7)
      if idx.result(0)!= -1 || idx.count()!=6{bad+=1}
      hits=idx.sphere(vec3(0.0),0.1)
      if idx.result(0)!=3 || idx.result(1)!= -1{bad+=1}
      if idx.sphere(vec3(0.0), -1.0)!= -1 || idx.result(0)!= -1 {bad+=1}
      if idx.frustum(Camera{eye:vec3(1.0),look:vec3(1.0)},1.0)!= -1{bad+=1}
    }`));
  assert.equal(read('hits'),1);assert.equal(read('bad'),0);
});
