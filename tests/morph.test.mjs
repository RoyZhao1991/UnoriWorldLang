import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {run,ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {sampleData,sampleLines,sampleMesh,samplePixels,matchSamples} from '../src/morph.mjs';

test('line, mesh, mask, diagram and data targets preserve extent and area',()=>{
  const lines=sampleLines([[[0,0],[3,0]],[[0,0],[0,1]]],40);
  assert.equal(lines.filter(p=>p[0]>0).length,30);
  const surface=sampleMesh([[0,0],[1,0],[1,1],[3,0],[5,0],[5,1]],[0,1,2,3,4,5],300);
  assert.equal(surface.filter(p=>p[0]>2).length,200);
  const mask=samplePixels({width:2,height:1,rgba:[0,0,0,0,255,255,255,255]},2);
  assert.deepEqual(mask,[[.5,0,0],[.5,0,0]]);
  assert.deepEqual(sampleData([{income:3},{income:8}],4,(r,i)=>[i,r.income]),[[0,3,0],[0,3,0],[1,8,0],[1,8,0]]);
  assert.throws(()=>sampleData([],1));
  assert.throws(()=>sampleMesh([[0,0]], [0,0,0],10));
  assert.throws(()=>sampleLines([],1));
  assert.throws(()=>sampleData([[1,NaN]],2));
  assert.throws(()=>sampleData([[1,1]],0));
});
test('unequal clouds use stable IDs and avoid crossing on mirrored paths',t=>{
  const a=Array.from({length:128},(_,x)=>[x,0]);
  const b=Array.from({length:96},(_,x)=>[127-x*127/95,2]);
  const {indices,points,before,after}=matchSamples(a,b);
  assert.equal(new Set(indices).size,a.length);
  assert.equal(new Set(points.map(p=>p[0])).size,b.length);
  assert.ok(after<before/100);
  let crossings=0;
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)crossings+=points[j][0]<points[i][0];
  assert.equal(crossings,0);
  assert.deepEqual(matchSamples(a,b).points,points);
  t.diagnostic(JSON.stringify({before,after,crossings}));
});
test('endpoint velocities, damped release, collision and budget remapping',()=>{
  const p=run(`use g from "std/morph"
    use m from "std/motion"
    const A:m.Point=m.Point{pos:vec3(0.0),velocity:vec3(1.0,2.0,0.0)}
    const B:m.Point=m.Point{pos:vec3(7.0,2.0,0.0),velocity:vec3(-1.0,0.0,0.0)}
    state first:m.Point=A
    state last:m.Point=A
    state bounce:m.Point=A
    state free:m.Point=A
    state back:m.Point=B
    state bad:i32=0
    on start{
      first=g.track(A,B,vec3(1.0),0.0,3.0)
      last=g.track(A,B,vec3(1.0),3.0,3.0)
      free=g.flight(last,vec3(0.0,-10.0,0.0),0.0,1.0)
      bounce=g.collide(free,vec3(0.0,1.0,0.0),0.0,0.4)
      bad=g.slot(0,0,3)
    }
    on tick(dt){back=g.spring(back,vec3(0.0),1.0,50.0,6.0,dt)}`,240);
  assert.deepEqual(p.state('main.first'),[0,0,0,1,2,0]);
  assert.deepEqual(p.state('main.last'),[7,2,0,-1,0,0]);
  assert.deepEqual(p.state('main.bounce'),[6,0,0,-1,4,0]);
  assert.equal(p.state('main.bad'),-1);
  assert.ok(Math.abs(p.state('main.back')[0])<.001);
});
test('compiled launch has seven addressable chapters, retained geometry and independent inputs',()=>{
  const c=compile(join(ROOT,'examples/launch/main.wl'),{verify:validate});
  assert.equal(c.proof.ok,true);
  assert.equal(c.meta.presentation.chapters.length,7);
  const p=instantiate(c);
  p.init();p.tick();p.view(0,960,540);
  assert.equal(p.state('main.opened'),0);
});
