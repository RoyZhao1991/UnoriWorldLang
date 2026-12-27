import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ROOT,run,diagnose} from './util.mjs';

const probe=(s,rate=60)=>run(`use basin from "std/basin" with {NX:177,NZ:121,DX:0.1,DEPTH:0.83,DAMPING:1.84}
program "Wave" {tick_rate:${rate}hz}
on start{${s}}
on tick(dt){basin.advance(dt)}`,0);
function field(p){
  const {addr,words}=p.meta.state['main.basin.cells'];
  return p.f32.subarray(addr/4,addr/4+words);
}
const drop=(x=0)=>`basin.push(vec2(${x}.0,0.0),0.45,0.8,vec2(0.0),0.5)`;
test('flux conserves volume, travels at shallow-water speed and reflects at the closed boundary',()=>{
  const p=probe(drop()), a=field(p);
  for(let i=1;i<=320;i++){
    p.tick();
    if(![60,90,142,160,320].includes(i))continue;
    let sum=0,peak=0,d=0;
    for(let j=0;j<a.length;j+=4){
      sum+=a[j]; const r=60-Math.floor(j/708);
      if((j/4)%177===88 && r>=0 && Math.abs(a[j])>peak){peak=Math.abs(a[j]);d=r*0.1}
    }
    assert.ok(Math.abs(sum)<0.00001);
    if(i===60||i===90)assert.ok(Math.abs(d-Math.sqrt(9.81*0.83)*i/60)<0.35);
    if(i===142)assert.ok(d>5.7 && peak>0.0008);
    if(i===160)assert.ok(d<5.3 && d>4.1);
    if(i===320)assert.ok(peak<0.0001);
  }
});
test('opposed sources superpose, CFL substeps stay finite at large dt',()=>{
  const ps=[drop(-1),drop(1),drop(-1)+';'+drop(1)].map(s=>probe(s,15));
  for(const p of ps)for(let i=0;i<10;i++)p.tick();
  const [l,r,both]=ps.map(field);
  let delta=0;
  for(let i=0;i<both.length;i+=4)delta=Math.max(delta,Math.abs(l[i]+r[i]-both[i]));
  assert.ok(delta<2e-7);
  const mid=4*(60*177+88);
  assert.ok(Math.abs(both[mid])>0.00005);
  for(let i=0;i<60;i++)ps[2].tick();
  assert.ok(both.every(v=>Math.abs(v)<1.1));
});
test('projectiles return to the sampled surface and pause freezes the simulation',()=>{
  const p=instantiate(compile(ROOT+'/examples/inlet/main.wl'));p.init();
  for(let i=0;i<177;i++)p.tick();
  assert.ok(p.state('main.released')>250);
  assert.equal(p.state('main.returns'),p.state('main.released'));
  assert.equal(p.state('main.hits'),0);
  p.key('KeyR',1);
  for(let i=0;i<140;i++)p.tick();
  assert.ok(p.state('main.hits')>300);
  const saved=field(p).slice();
  p.key('Space',1);p.tick();p.tick();
  assert.ok(field(p).every((x,i)=>x===saved[i]));
});
test('sampled fields require rectangular grids with bilinear neighbours',()=>{
  for(const w of [0,1,3,8]){
    const errors=diagnose(`state a:[vec4;8]=[vec4(0.0);8]
material Sheet {surface(f){return Surface{normal:f.normal,albedo:sample_field(a,${w},f.uv).xyz}}}
on view(_a){}`);
    assert.match(JSON.stringify(errors),/E0233/);
  }
});

test('gas transports heat, consumes fuel and dissipates without a source',()=>{
  const p=run(`use plume from "std/plume"
    on start{plume.inject(vec2(0.5,0.13),vec2(0.12,0.08),vec2(0.0,0.37),vec3(0.4,1.0,0.85))}
    on tick(dt){plume.advance(dt,vec2(0.0,0.08),2.0,1.51,2.82,5.0)}`,0);
  const {addr,words}=p.meta.state['plume.field'];
  const a=p.f32.subarray(addr/4,addr/4+words);
  function total(){
    let d=0,h=0,f=0,y=0;
    for(let i=0;i<a.length;i+=4){
      d+=a[i];h+=a[i+1];f+=a[i+2];y+=a[i]*Math.floor(i/(4*96));
    }
    return {d,h,f,y:y/d};
  }
  const start=total();
  for(let i=0;i<25;i++)p.tick();
  const mid=total();
  assert.ok(mid.y>start.y+5 && mid.f<start.f/2);
  for(let i=0;i<160;i++)p.tick();
  const end=total();
  assert.ok(end.h<mid.h/40 && end.d<mid.d/5 && a.every(Number.isFinite));
});

test('configured modules isolate arrays, dimensions, forcing and independent heat sources',()=>{
  const p=run(`use a from "std/basin" with {NX:21,NZ:15,DX:0.25}
    use b from "std/basin" with {NX:9,NZ:7,DX:0.08}
    use hot from "std/plume" with {W:23,H:16}
    use cold from "std/plume" with {W:23,H:16}
    on start{
      a.push(vec2(0.0),0.5,0.8,vec2(0.0),0.2)
      hot.inject(vec2(0.5),vec2(0.17),vec2(0.0),vec3(0.1,0.8,0.4))
    }
    on tick(dt){
      a.advance(dt)
      b.advance(dt)
      hot.advance(dt,vec2(0.0),1.0,1.0,1.0,2.0)
      cold.advance(dt,vec2(0.0),1.0,1.0,1.0,2.0)
    }`,4);
  for(const [key,count,active] of [['a.cells',315,true],['b.cells',63,false],['hot.field',368,true],['cold.field',368,false]]){
    const x=p.state('main.'+key);
    assert.equal(x.length,4*count);
    assert.ok(x.every(Number.isFinite));
    assert.equal(x.some(v=>v!==0),active);
  }
});

test('a particle stream stays bounded and a second stream can move oppositely',()=>{
  const p=run(`use one from "std/particles" with {CAPACITY:1}
    use two from "std/particles" with {CAPACITY:2}
    state result:vec3=vec3(0.0)
    state rejected:bool=false
    on start{
      one.spawn(vec3(0.0),vec3(0.0),0.1,0)
      rejected=!one.spawn(vec3(42.0),vec3(0.0),0.1,1)
      two.spawn(vec3(5.0),vec3(0.0),0.1,2)
      two.spawn(vec3(0.0),vec3(0.0),0.1,3)
      two.remove(0)
    }
    on tick(dt){
      let a=one.step(0,dt,vec3(0.0,1.0,0.0),vec3(0.0),0.0)
      let b=two.step(0,dt,vec3(0.0,-1.0,0.0),vec3(0.0),0.0)
      result=vec3(a.pos.y,b.pos.y,f32(b.tag))
    }`,20);
  const [a,b,tag]=p.state('main.result');
  assert.ok(p.state('main.rejected') && a>0 && b===-a && tag===3);
});

test('options work on ordinary modules, preserve singleton imports and reject bad inputs',()=>{
  const defs={'cell.wl':'@option(1) pub const WIDTH:i32=3\nstate x:i32=0\npub fn inc(){x+=WIDTH}\npub fn val()->i32{return x}'};
  const p=run(`use a from "cell.wl"
    use b from "cell.wl"
    use c from "cell.wl" with {WIDTH:7}
    state n:i32=0
    on start{a.inc();c.inc();n=b.val()+c.val()}`,0,{},defs);
  assert.equal(p.state('main.n'),10);
  for(const arg of ['NX:0','NX:2.5','NZ:1','DX:0.0','DAMPING:0','NZ:3,NZ:4','UNKNOWN:5','NX:1+2']){
    const d=diagnose('use bad from "std/basin" with {'+arg+'}\non view(_a){}');
    assert.ok(d.some(x=>['E0202','E0211'].includes(x.code)),arg);
  }
  assert.ok(diagnose('use f from "cell.wl" with {}\non view(_a){}',{'cell.wl':defs['cell.wl']+'\nuse rec from "cell.wl" with {WIDTH:2}'}).some(d=>d.code==='E0201'));
});
