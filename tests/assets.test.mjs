import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,build} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {parseObj,finish} from '../src/mesh.mjs';
import {instantiate} from '../wl.mjs';

test('OBJ preserves split UVs, independently indexed normals and negative references',()=>{
  const text='v 0 0 0\nv 1 0 0\nv 0 1 0\nvt .1 .2\nvt .8 .9\nvn 0 0 1\nvn 0 0 -1\n';
  const m=parseObj(text+'f 1/1/1 2/2/1 3/1/1 # front\nf -3/-1/-1 -1/-2/-1 -2/-1/-1\n');
  assert.deepEqual(m.idx,[0,1,2,3,4,5]);
  assert.deepEqual(m.uv.slice(6,8),[.8,.9]);
  assert.deepEqual(m.nrm.slice(9,12),[0,0,-1]);
  const baked=finish(m,.7);
  assert.equal(baked.weld[0],baked.weld[3]);
  assert.equal(baked.uv.length,12);
  assert.throws(()=>parseObj(text+'f 1/3/1 2 3'),/line 8.*missing uv/);
  assert.throws(()=>parseObj(text+'f 1\/\/3 2 3'),/line 8.*missing normal/);
});

test('imported hinge simulation advances rigid nodes, skeletal rotation and sparse morph weights independently',()=>{
  const c=compile(join(ROOT,'examples/imported/main.wl'));
  assert.equal(c.meta.meshes.length,3);
  assert.equal(c.meta.rigs.length,1);
  const p=instantiate(c);
  p.init();p.view();
  const near=(x,y)=>assert.ok(Math.abs(x-y)<.0001,x+' vs '+y);
  near(p.state('main.pose2')[5],-.78);
  near(p.state('main.shape2'),.1);
  for(let i=0;i<60;i++) p.tick();
  near(p.state('main.frame0')[0],.06);
  near(p.state('main.frame4')[0],.06);
  near(p.state('main.frame5')[2],.205);
  near(p.state('main.pose2')[5],0);
  near(p.state('main.shape2'),.8);
  p.key('Space',1);
  for(let i=0;i<120;i++)p.tick();
  near(p.state('main.shape2'),.8);
  near(p.state('main.elapsed'),1);
});

test('native cubic sweep and loft build indexed caps and reject collapsed paths',()=>{
  const poly=`use g from "std/geometry"
mesh Shape{
  g.pipe(vec3(0.0),vec3(0.4,0.0,0.0),vec3(0.8,0.3,0.0),vec3(1.0,0.5,0.0),vec3(0.0,0.0,1.0),0.05,0.08,12,8)
  g.loft(translate(vec3(2.0,0.0,0.0)),translate(vec3(2.0,0.0,1.0)),vec2(0.2),vec2(0.1,0.3),5,10)
}
material Blue{surface(f){return Surface{albedo:vec3(0.1,0.4,0.8),normal:f.normal}}}
world{place Shape with Blue at Transform{}}`;
  assert.equal(build(poly).report.trianglesLod0,12*8*2+12+5*10*2+16);
  assert.throws(()=>build(poly.replace('2.0,0.0,1.0','2.0,0.0,0.0')),/sections must face/);
  assert.throws(()=>build(poly.replace('0.4,0.0,0.0','0.0,0.0,0.0')),/parallel/);
});
