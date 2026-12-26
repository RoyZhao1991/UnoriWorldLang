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
