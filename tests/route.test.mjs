import test from 'node:test';
import assert from 'node:assert/strict';
import {run} from './util.mjs';
import {catalog} from '../src/catalog.mjs';

test('route path frame is continuous, right-handed in XZ and usable to orient a model',()=>{
  const p=run(`
    use path from "std/route"
    program "frames"{tick_rate:60hz}
    state joinError:f32=0.0
    state offset:vec3=vec3(0.0)
    state headingError:f32=0.0
    state inside:f32=0.0
    state outside:f32=0.0
    state stopped:f32=0.0
    on start{
      let a=vec2(0.0,10.0)
      let b=vec2(0.0)
      let c=vec2(0.0,-10.0)
      let d=vec2(10.0,-10.0)
      let e=vec2(20.0,-10.0)
      let line=path.segment(a,b,c,d,0.0)
      offset=path.point(line,2.0,1.5)
      let f=path.segment(a,b,c,d,1.0)
      let g=path.segment(b,c,d,e,0.0)
      joinError=distance(f.point,c)+distance(g.point,c)+distance(f.forward*f.metres,g.forward*g.metres)
      let pose=path.pose(f,2.0,0.0)
      let nose=transform_point(pose,vec3(0.0,0.0,-1.0))
      headingError=distance(nose.xz,pose.pos.xz+f.forward)
      inside=path.advance(f,1.0,0.1)
      outside=path.advance(f,-1.0,0.1)
      stopped=path.advance(path.segment(a,a,a,a,0.5),0.0,1.0)
    }`);
  assert.deepEqual(p.state('main.offset'),[2,1.5,0]);
  assert.ok(p.state('main.joinError')<1e-5);
  assert.ok(p.state('main.headingError')<1e-5);
  assert.ok(p.state('main.inside')>p.state('main.outside'));
  assert.equal(p.state('main.stopped'),0);
  assert.equal(catalog('跟拍')[0].id,'std/route');
  assert.equal(catalog('path.advance')[0].exports[0].name,'advance');
});
