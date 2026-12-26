import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,rng,VIEW} from './util.mjs';
import {segments} from '../src/spline.mjs';
import {instantiate} from '../wl.mjs';

test('natural non-uniform sections interpolate every knot and join with two derivatives',()=>{
  const rand=rng(11813), near=(a,b)=>assert.ok(Math.abs(a-b)<2e-9,`${a} != ${b}`);
  for(let n=2;n<=64;n++){
    let x=-13;
    const rows=Array.from({length:n},()=>({x:x+=0.07+rand()*1.1,y:Array.from({length:1+n%4},()=>rand()*10)}));
    const p=segments(rows);
    for(let i=0;i<n-1;i++)for(let k=0;k<rows[0].y.length;k++){
      const [a,b,c,d]=p[i].map(q=>q[k]), h=rows[i+1].x-rows[i].x;
      near(d,rows[i].y[k]);near(a+b+c+d,rows[i+1].y[k]);
      if(i===0)near(b,0);
      if(i===n-2)near(6*a+2*b,0);
      else {
        const H=rows[i+2].x-rows[i+1].x;
        near((3*a+2*b+c)/h,p[i+1][2][k]/H);
        near((6*a+2*b)/(h*h),2*p[i+1][1][k]/(H*H));
      }
    }
  }
});
test('one section definition works in baking, simulation and shader code',()=>{
  const code=`spline edge { -1:[1,2], 0:[2,1], 2:[4,4] }
    state sample:vec2=vec2(0.0)
    on start {sample=edge(0.5)}
    world {require(edge(-5.0).x==1.0 && edge(9.0).y==4.0,"endpoint mismatch")}
    material Test {surface(f){return Surface{normal:f.normal,albedo:vec3(edge(f.uv.x),1.0)}}}`;
  const c=build(code),p=instantiate(c);
  p.init();
  assert.ok(Math.abs(p.state('main.sample')[0]-2.5)<1e-6);
  assert.match(c.wgsl,/edge/);
  assert.throws(()=>build('mesh Broken{require(false,"thickness below limit")}'),/thickness below limit/);
});
test('malformed sections reject collapsed knots in actual f32 precision and mismatched ordinates',()=>{
  for (const row of ['0:1','0:1,0:2','1:0,1.00000001:1','0:1,1:[2,3]','1:1,0:2','0:[1,2,3,4,5],1:2'])
    assert.ok(diagnose('spline bad{'+row+'}'+VIEW).some(x=>x.severity==='error'),row);
});
