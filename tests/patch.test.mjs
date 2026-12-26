import test from 'node:test';
import assert from 'node:assert/strict';
import {build, diagnose, VIEW, ROOT} from './util.mjs';
import {planPatch} from '../src/patch.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {resolve} from 'node:path';
const shapes='use f from "std/profile"\n';
const material=`material M { surface(p){ return Surface{albedo:vec3(1.0),normal:p.normal} } }`;

test('pure expressions become WGSL with no triangle payload or per-tick sampler',()=>{
  const c=build(shapes+`patch Pipe[2](i,u,v){return f.lathe(u,v,f32(i)+1.0)}
  ${material}
  world {place Pipe[1] with M at translate(vec3(0.0))}`,{verify:validate});
  assert.ok(c.proof.ok);
  const mod=new WebAssembly.Module(c.wasm);
  for(const section of ['world.vertices','world.indices'])assert.equal(WebAssembly.Module.customSections(mod,section)[0].byteLength,0);
  assert.ok(!WebAssembly.Module.exports(mod).some(s=>s.name.startsWith('sample_')));
  assert.ok(c.wgsl.includes(c.meta.patches[0].fn));
  for (const [i,m] of c.meta.meshes.entries()) {
    assert.equal(m.variant,i);
    assert.equal(m.patch,0);
    assert.equal(m.grids.length,5);
    for (const [l,{u,v,err}] of m.grids.entries()){
      assert.equal(u,128>>l);
      assert.equal(v,1);
      assert.ok(err>=(i+1)*(1-Math.cos(Math.PI/u)));
    }
  }
});
test('the lowest-cost grid retains every original break and straight edge',()=>{
  const c=build(shapes+`patch Triangle(u,v) spans(3,1) {let q=f.polygon(u,3); return vec3(q.x,v,q.y)}
  patch Star(u,v) spans(10,1) {let q=f.star(u,5,0.3); return vec3(q.x,v,q.y)}
  patch Pleat(u,v) spans(1,8) {return vec3(u,v,f.zigzag(4.0*v))}
  patch Wave(u,v) {return vec3(u,v,f.wave(3.0*u))}`);
  const [a,b,d,e]=c.meta.meshes;
  for(const [m,u,v] of [[a,3,1],[b,10,1],[d,1,8]]) {
    assert.deepEqual(m.grids,[{u,v,err:0}]);
    assert.equal(m.lods[0][1],6*u*v);
  }
  assert.ok(e.grids.every(g=>g.v===1 && g.u>=8));
});
test('reject mutable inputs, bad arity, bad spans, degenerate bounds and sampled alias',()=>{
  for(const [s,reason] of [
    ['state h:f32=1.0\npatch P(u,v){return vec3(u,v,h)}',/state/],
    ['uniform h:f32=1.0\npatch P(u,v){return vec3(u,v,h)}',/uniform/],
    ['patch P(u){return vec3(u)}',/takes/],
    ['patch P(u,v){return vec2(u,v)}',/expected vec3/],
    ['patch P(u,v) spans(2,65){return vec3(u,v,1.0)}',/spans/],
  ]) assert.ok(diagnose(s+VIEW).some(d=>reason.test(d.message)),s);
  assert.throws(()=>build('patch P(u,v){return vec3(0.0)}'),/invalid surface/);
  assert.throws(()=>build('patch P(u,v){return vec3(u,0.0,0.0)}'),/invalid surface/);
  assert.throws(()=>build('patch P(u,v){return vec3(u,v,sin(u*TAU*128.0))}'),/varies too quickly/);
});
test('world and local coordinates round-trip under rotation and nonuniform scale',()=>{
  const c=build(`use space from "std/space"
  state back:vec3=vec3(0.0)
  on tick(_dt){
    let parent=transform(vec3(7.0,-3.0,13.0),yaw(0.94),vec3(2.0,0.1,7.0))
    back=space.local(parent,space.anchor(parent,vec3(-3.0,2.0,1.0)).pos)
  }`);
  const w=instantiate(c);w.init();w.tick();
  w.state('main.back').forEach((x,i)=>assert.ok(Math.abs(x-[-3,2,1][i])<1e-5));
});
test('overlay axes use the real GPU view projection across drags and window sizes',()=>{
  const c=compile(resolve(ROOT,'examples/courtyard/main.wl'),{verify:validate});
  assert.ok(c.proof.ok);
  const w=instantiate(c);w.init();w.key('KeyG',1);w.tick();
  for(const [width,height,dx,dy] of [[1920,1080,0,0],[1280,900,0.41,-0.45],[3840,2160,-0.85,0.25],[750,1080,0.4,-0.6]]){
    w.pointer(1,0,0,0,0,0); w.pointer(0,0,0,dx,dy,0); w.pointer(2,0,0,0,0,0);w.tick();
    w.view(0,width,height);
    const {hud}=w.drain();
    const axes=hud.filter(e=>e.line?.[4]===Math.fround(2.2));
    assert.equal(axes.length,9);
    const F=c.meta.layout.frame.addr>>2;
    const dot=(row,v)=>v.reduce((r,x,i)=>r+x*w.f32[F+row*4+i],w.f32[F+row*4+3]);
    for(const [axis,v] of [[0,[2,0,0]],[1,[0,2,0]],[2,[0,0,2]]]){
      const [,,x,y]=axes[axis].line;
      assert.ok(Math.abs(x-360*width/height*(1+dot(0,v)/dot(3,v)))<0.005);
      assert.ok(Math.abs(y-360*(1-dot(1,v)/dot(3,v)))<0.005);
    }
  }
});

test('parametric transitions preserve every fold and cover the parent grid once',()=>{
  for (const spans of [[1,1],[3,2],[7,8],[11,5],[64,1]]) {
    const {grids}=planPatch((u,v)=>[u,v,0.1*Math.sin(u*4+v*7)+0.25*u*u],false,spans);
    assert.ok(grids.length>1);
    for(let j=1;j<grids.length;j++){
      const fine=grids[j-1],coarse=grids[j];
      assert.ok(fine.err<=coarse.err);
      for(const [axis,n] of [['u',spans[0]],['v',spans[1]]]){
        const a=fine[axis],b=coarse[axis];
        assert.ok(a>=b && a%n===0 && b%n===0);
        const parent=x=>Math.floor((x*b+(a>>1))/a);
        let alive=0;
        for(let x=0;x<=a;x++){
          if((x*n)%a===0)assert.equal(parent(x)*a,x*b);
          if(x>0 && parent(x)!==parent(x-1))assert.equal(parent(x),++alive);
        }
        assert.equal(alive,b);
      }
    }
  }
});
