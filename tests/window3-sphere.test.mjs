import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

test('std/window3 isolates equal-capacity imports, handles capacity one and hides expired slots',()=>{
  const c=build(`
    use left from "std/window3" with {CAPACITY:3}
    use right from "std/window3" with {CAPACITY:3}
    use latest from "std/window3" with {CAPACITY:1}
    input point:vec3=vec3(0.0)
    input channel:i32=0
    input age:i32=0
    output a:vec3=vec3(0.0)
    output b:vec3=vec3(0.0)
    output c:vec3=vec3(0.0)
    output sizes:vec3=vec3(0.0)
    output summary:vec4=vec4(0.0)
    output mean:vec3=vec3(0.0)
    output closest:vec3=vec3(0.0)
    on tick(_dt){
      if channel==1{left.push(point);latest.push(point)}
      if channel==2{right.push(point);latest.push(point)}
      if channel==3{left.clear()}
      a=left.recent(age)
      b=right.recent(age)
      c=latest.recent(age)
      let hit=left.query(vec3(0.0))
      let single=latest.query(point)
      sizes=vec3(f32(left.size()),f32(right.size()),f32(latest.size()))
      summary=vec4(f32(hit.count),f32(hit.age),hit.distance2,f32(single.age))
      mean=hit.mean
      closest=hit.nearest
    }`,{verify:validate});
  assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();const api=ports(p).api;
  const zero=[0,0,0],x=[1,0,0],y=[0,1,0],z=[0,0,1];
  function step(channel=0,point=zero,age=0){
    api.write({point,channel,age});p.tick();
    return api.read();
  }
  assert.deepEqual(step().summary,[0,-1,-1,-1]);
  step(1,zero);step(1,x);step(2,z);step(1,y);
  assert.deepEqual(step().summary,[3,2,0,0]);
  const q=step(1,z);
  assert.deepEqual(q.sizes,[3,1,1]);
  assert.deepEqual(q.summary,[3,0,1,0]);
  assert.deepEqual(q.closest,z);
  assert.deepEqual(q.mean,Array(3).fill(Math.fround(1/3)));
  assert.deepEqual(step(0,zero,1).a,y);
  assert.deepEqual(step(0,zero,2).a,x);
  for(const i of [-2147483648,-1,3,2147483647]){
    const {a,b,c}=step(0,zero,i);
    assert.deepEqual([a,b,c],[zero,zero,zero]);
  }
  step(2,x);
  const cleared=step(3);
  assert.deepEqual(cleared,{a:zero,b:x,c:x,sizes:[0,2,1],summary:[0,-1,-1,0],mean:zero,closest:zero});
  const old=step(0,zero,1);
  assert.deepEqual([old.a,old.b,old.c],[zero,z,zero]);
  assert.deepEqual(step(1,y).a,y);
  assert.deepEqual(step(0,zero,1).a,zero);
  assert.throws(()=>build('use q from "std/window3" with {CAPACITY:0}'),/E0211.*CAPACITY/);
});

const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((total,x,i)=>total+x*b[i],0);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
test('std/sphere builds closed, outward-facing spheres even after another mesh component',()=>{
  const c=build(`
    use s from "std/sphere"
    mesh Pair{
      s.unit(3,2)
      s.append(vec3(5.0,-1.5,0.25),1.5,7,5)
    }
    const points:[vec4;186]=mesh_triangles(Pair)
  `);
  const p=instantiate(c);p.init();
  const start=c.prog.consts.find(v=>v.name==='points').addr/4;
  function inspect(offset,faces,center,radius,vertices){
    const unique=new Set(),edges=new Map();
    for(let i=0;i<faces;i++){
      const tri=[0,4,8].map(j=>{
        const at=start+12*(i+offset)+j;
        const v=[...p.f32.subarray(at,at+3)];
        assert.ok(Math.abs(Math.hypot(...sub(v,center))-radius)<1e-6);
        unique.add(String(v));
        return v;
      });
      const [a,b,c]=tri;
      assert.ok(dot(cross(sub(b,a),sub(c,a)),sub(a,center))>0,'inward or degenerate face');
      for(let k=0;k<3;k++){
        const u=String(tri[k]),v=String(tri[(k+1)%3]),key=[u,v].sort().join('/');
        if(!edges.has(key))edges.set(key,v);
        else{assert.equal(edges.get(key),u);edges.set(key,null);}
      }
    }
    assert.ok([...edges.values()].every(v=>v===null));
    assert.equal(unique.size,vertices);
    assert.equal(unique.size-edges.size+faces,2);
  }
  inspect(0,6,[0,0,0],1,5);
  inspect(6,56,[5,-1.5,.25],1.5,30);
  for(const invalid of ['unit(2,3)','unit(3,1)','append(vec3(0.0),0.0,6,3)'])
    assert.throws(()=>build('use s from "std/sphere"\nmesh Bad{s.'+invalid+'}'),/E0252.*sphere needs/);
});
