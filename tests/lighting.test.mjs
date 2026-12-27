import test from 'node:test';
import assert from 'node:assert/strict';
import {lightSlabs} from '../runtime/render.js';
import {build,diagnose,rng,VIEW,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';

test('label_mask masks are surface-only, literal, bounded and interned',()=>{
  const mask='label_mask("江|海",0,vec2(0.5),0.0)';
  const stage=`mesh Q { quad(vert(vec3(0.0)),vert(vec3(1.0,0.0,0.0)),vert(vec3(1.0)),vert(vec3(0.0,1.0,0.0))) }
    material M { surface(f) { return Surface { albedo:vec3(${mask}+${mask}),normal:f.normal } } }
    world { place Q with M at translate(vec3(0.0)) }`;
  assert.deepEqual(build(stage).meta.labels,['江','海']);
  assert.throws(()=>build(stage.replaceAll('江|海',Array(129).fill('X').join('|'))),/128 label/);
  assert.throws(()=>build(stage.replaceAll('江|海','X||Z')),/literal labels/);
  for(const code of [`on tick(_dt) { let _v=${mask} }`,`sky(_d) { return vec3(${mask}) }`])
    assert.ok(diagnose(code+VIEW).some(d=>d.code==='E0240'));
});

test('all in-range lights survive conservative bins, including bit 31 and coincident centres',()=>{
  const random=rng(209), a=new Float32Array(32*8), grid=new Float32Array(264), b=new Uint32Array(grid.buffer);
  for(let n=5;n<=32;n++){
    for(let i=0;i<n;i++)a.set([random()*80-40,n===8?0:random(),random()*40,random()*7],i*8);
    lightSlabs(grid,b,a,0,n);
    for(let i=0;i<n;i++) for(let j=0;j<120;j++){
      let mask=-1;
      for(let k=0;k<3;k++){
        const q=a[i*8+k]+a[i*8+3]*(j<2?j*2-1:random()*2-1);
        const x=Math.fround(Math.fround(Math.fround(q)-grid[k])*grid[4+k]);
        const bin=Math.max(0,Math.min(63,Math.floor(x)));
        mask&=b[8+4*bin+k];
      }
      assert.ok(mask&(1<<i));
    }
  }
});

test('static visibility reuse observes camera range, shadow activity, resize, reflection and dynamic draws',()=>{
  const c=compile(mem,src(`
    mesh Quad { quad(vert(vec3(0.0)),vert(vec3(1.0,0.0,0.0)),vert(vec3(1.0,1.0,0.0)),vert(vec3(0.0,1.0,0.0))) }
    material M { surface(f) { return Surface{normal:f.normal,albedo:vec3(1.0)} } }
    world { place Quad with M at translate(vec3(0.0)) }
    state i:i32=0
    on tick(_dt) { i+=1 }
    on view(_a) {
      camera {eye:vec3(0.0,1.0,6.0),look:vec3(0.0),range:if i==2 {1.0} else {40.0}}
      if i<3 { sun {dir:vec3(0.0,1.0,0.0)} }
      if i==4 { reflection {height:0.0} }
      if i==6 { draw Quad with M at translate(vec3(0.0)) }
    }`));
  const obj=instantiate(c);
  obj.init();
  const stats=()=>Array.from(obj.i32.slice(c.meta.layout.stats.addr/4,c.meta.layout.stats.addr/4+20));
  for(let i=0;i<9;i++){
    obj.view();const first=stats();
    obj.view();assert.deepEqual(stats(),first);
    assert.equal(first[0],i===2?0:i===6?2:1);
    assert.equal(first[16],i===4?1:0);
    assert.equal(first[4]+first[8]+first[12]>0,i<3);
    obj.view(0,360,720);obj.view();assert.deepEqual(stats(),first);
    obj.tick();
  }
});

test('opaque shadow draws share geometry across finishes, but not across displacement or glass',()=>{
  const c=compile(mem,src(`use form from "std/form"
    mesh Q { form.box(vec3(0.0),vec3(1.0),NO_ROTATION); displaced(0.2,0.1) }
    material A { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}} }
    material B { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1)}} }
    material C { displace(v){return v.normal*0.1} surface(f){return Surface{normal:f.normal,albedo:vec3(0.6)}} }
    material Glass blend {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),opacity:0.4}}}
    world {
      place Q with A at translate(vec3(0.0))
      place Q with B at translate(vec3(0.1))
      place Q with C at translate(vec3(0.2))
      place Q with Glass at translate(vec3(0.3))
    }
    on view(_a) { camera {eye:vec3(0.0,1.0,5.0),look:vec3(0.0)};sun {dir:vec3(0.0,1.0,0.0)} }
  `));
  const p=instantiate(c);p.init();p.view();
  const stats=i=>Array.from(p.i32.subarray(c.meta.layout.stats.addr/4+i*4,c.meta.layout.stats.addr/4+i*4+3));
  assert.deepEqual(stats(0),[4,48,4]);
  for(let i=1;i<=3;i++)assert.deepEqual(stats(i),[3,36,2]);
});

const grid='field.volume(vec3(-2.0),vec3(2.0),0.25)';
const lamp='field.source(vec3(-0.75,0.0,0.0),vec3(0.05),vec3(1.0,0.0,0.0))';
const field=body=>build(`use field from "std/light"\nworld { ${body} }`);
test('stationary volume scatters red across a gap, with absorbing walls and black border',()=>{
  const raw=body=>new Uint8Array(WebAssembly.Module.customSections(new WebAssembly.Module(field(body).wasm),'world.light')[0]);
  const src=grid+';'+lamp, open=raw(src), wall=raw(src+';field.wall(vec3(0.0),vec3(0.14,2.0,2.0))');
  assert.equal(open.length,18**3*4);
  const pixel=(x,y=9,z=9)=>4*(x+18*y+324*z);
  const x=pixel(11);
  assert.ok(open[x]>0 && open[x]<open[pixel(6)]);
  assert.equal(wall[x],0);
  assert.equal(wall[pixel(9)+3],255);
  assert.ok(wall[pixel(10)+3]>wall[x+3]);
  assert.ok(open.every((c,i)=>i%4===0||c===0));
  for(let i=0;i<18;i++)for(let j=0;j<18;j++)for(const edge of [0,17])
    for(const k of [pixel(i,j,edge),pixel(i,edge,j),pixel(edge,i,j)])assert.equal(open[k]+wall[k+3],0);
  assert.deepEqual(raw(src),open);
  assert.equal(field(grid).meta.lightGrid,undefined);
});

test('light volume rejects bad stage, order, budget, bounds and negative energy during compilation',()=>{
  assert.throws(()=>build(`use field from "std/light"\non tick(_dt){ ${lamp} }`),/place|world/);
  for(const [body,reason] of [[lamp,/first/],[grid+';'+grid,/one light/],[grid.replace('0.25','0.0'),/bounds/],
    [grid.replace('0.25','0.01'),/256 cells/],[grid.replace('0.25','0.04'),/524288/],
    [grid+';'+lamp.replace('1.0','-1.0'),/invalid radiant/],
    [grid.replace('0.25','0.7')+';'+lamp.replace('-0.75','2.1'),/outside/]])
    assert.throws(()=>field(body),reason);
});

test('folded environment round trips both hemispheres to within 0.001 texel',()=>{
  const src=build('sky(_d){return vec3(0.0)}').wgsl;
  const scale=Number(src.match(/a,b,d.z<0.0\)\*([0-9.]+)/)[1]);
  const [,a,b]=src.match(/let a=\(uv-0.5\)\*\(([0-9.]+)\/([0-9.]+)/);
  const sign=x=>x<0?-1:1, rnd=rng(367), f=Math.fround;
  assert.ok(scale>0.4 && scale<0.5);
  let peak=0;
  for(let i=0;i<=65536;i++){
    const v=i<6?[+(i%3===0),+(i%3===1),+(i%3===2)].map(x=>i<3?x:-x):[rnd()*2-1,rnd()*2-1,rnd()*2-1];
    const [x,y,z]=v.map(x=>x/v.reduce((t,x)=>t+Math.abs(x),0));
    const unpack=t=>f((f(0.5+scale*t)-0.5)*a/b);
    const u=unpack(z<0?(1-Math.abs(y))*sign(x):x);
    const w=unpack(z<0?(1-Math.abs(x))*sign(y):y);
    const h=f(1-Math.abs(u)-Math.abs(w));
    const dir=[u+sign(u)*Math.min(h,0),w+sign(w)*Math.min(h,0),h];
    peak=Math.max(peak,224*Math.hypot(...dir.map((q,k)=>q/Math.hypot(...dir)-v[k]/Math.hypot(...v))));
  }
  assert.ok(peak<0.001,peak);
});

test('constant zero fog effects can be removed, even through named constants',()=>{
  const flags=body=>{
    const {meta}=compile(mem,src(`const K:f32=0.25
      fn weather(f:f32) {fog {color:vec3(0.2),${body}}}
      on view(a) {
        camera {eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
        if a>0.5 {weather(a)}
        else {fog {color:vec3(0.1)}}
      }`));
    return [!!meta.shafts,!!meta.rain];
  };
  assert.deepEqual(flags('shafts:K-K,rain:0.0'),[false,false]);
  assert.deepEqual(flags('shafts:K,rain:K-K'),[true,false]);
  assert.deepEqual(flags('rain:f,shafts:-0.0'),[false,true]);
  assert.deepEqual(flags('rain:K,shafts:f'),[true,true]);
});
