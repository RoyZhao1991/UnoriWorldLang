import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {solarNodes,diskQuadrature,foldDensity} from '../src/solar-disk.mjs';
import {uniformRayNodeCount} from '../runtime/cinema.js';
import {webPage} from '../src/web.mjs';
import {focus} from './focus.mjs';
import {ROOT} from './util.mjs';

const entry=join(ROOT,'acceptance/07/mirror-disk.wl');
const code=readFileSync(entry,'utf8');
const near=(a,b)=>assert.ok(Math.abs(a-b)<2e-14,JSON.stringify({a,b}));

test('uniform solar cap preserves normal illuminance and the first three directional moments',()=>{
  const nodes=diskQuadrature();
  assert.equal(nodes.length,solarNodes);
  for(const [x,y,u] of nodes){
    assert.ok(u>0&&u<1);
    near(x*x+y*y,1);
    assert.ok(nodes.some(([i,j,z])=>u===z&&Math.hypot(i+x,j+y)<1e-14));
  }
  for(const degrees of [0,.0001,.53,2,10,60,120]){
    const edge=Math.cos(degrees*Math.PI/360),h=1-edge;
    const m=fn=>nodes.reduce((v,[x,y,u])=>{
      const z=1-u*h,r=Math.sqrt((u*h)*(2-u*h));
      return v+fn(x*r,y*r,z);
    },0)/nodes.length;
    near(m((x,y,z)=>2*z/(1+edge)),1);
    near(m((x,y,z)=>z*z),(1+edge+edge*edge)/3);
    near(m((x,y,z)=>z**3),(1+edge+edge**2+edge**3)/4);
    near(m(x=>x),0);near(m((x,y)=>y),0);
    near(m((x,y,z)=>x*y*z),0);near(m((x,y,z)=>(x*x-y*y)*z),0);
    near(m(x=>x*x),(2-edge-edge**2)/6);
  }
});

test('the local caustic density preserves the mass of an isolated quadratic fold',()=>{
  const [a,b,c]=foldDensity;
  assert.ok(c>0&&4*a*c>b*b);
  near(a+b+c,1);
  near(a+2*b+3*c,-.5);
  near(a/2+b/3+c/4,2);
});

test('reachability controls the entire finite-source shader and its fallback',()=>{
  for(const [text,active] of [
    [code,true],[code.replace('source_angle:diameter','source_angle:0.53deg'),true],
    [code.replace('source_angle:diameter','source_angle:0.0'),false],
    [code.replace('caustics:1.0','caustics:0.0'),false]
  ]){
    const c=focus(text,{entry});
    assert.ok(c.proof.ok);
    assert.equal(!!c.meta.raySolarDisk,active);
    assert.equal(c.report.rayPlan.features.solarDiskSamples,active?solarNodes:undefined);
    assert.equal(c.report.rayPlan.features.solarDiskMaxSamples,active?32:undefined);
    assert.deepEqual(c.report.rayPlan.features.solarDiskTransition,active?[.875,.925]:undefined);
    assert.deepEqual(c.meta.raySolarCharts,active?[.875,Math.fround(.925)]:undefined);
    const page=webPage(c);
    const fallback=webPage(c,undefined,{fixedSolarFrame:false});
    assert.equal(page.includes('solarChartActive:0'),active);
    assert.equal(fallback.includes('solarChartActive:0'),false);
    assert.equal(c.meta.rayShader.includes('override solarChartActive:bool=true;'),active);
    assert.doesNotMatch(page,/\/\*sunchart:/);
    assert.equal(page.includes('solarDiskActive:0'),active);
    assert.equal(page.includes('cfg.roundSolar=meta.raySolarRound'),!!c.report.rayPlan.features.solarCaustics);
    assert.equal(c.meta.rayShader.includes('fn solarCell('),active);
    assert.equal(c.meta.rayShader.includes('let diskPattern='),active);
  }
});

test('small repeated read-only walks alone get uniform nodes and honor device limits',()=>{
  const {meta}=focus(code,{entry});
  const limits={maxUniformBufferBindingSize:4096,maxUniformBuffersPerShaderStage:6};
  const count=(changes={},other={},caps={})=>uniformRayNodeCount({...meta,...other,
    cinema:{...meta.cinema,...changes}},{...limits,...caps});
  assert.equal(count(),36);
  assert.equal(count({rayTriangles:32}),64);
  assert.equal(count({rayTriangles:32},{},{maxUniformBufferBindingSize:4095}),0);
  assert.equal(count({},{},{maxUniformBuffersPerShaderStage:5}),0);
  for(const n of [0,-1,33,NaN,1.5,undefined])assert.equal(count({rayTriangles:n}),0);
  for(const k of ['rayRoughSamples','rayCloud','rayOriginSolids','rayScatterSteps','rayHitCache'])
    assert.equal(count({[k]:1}),0,k);
  for(const change of [{rayDeform:{}},{rayResidency:true},{rayLeafGroups:false},{layout:{}},{rayMedia:false}])
    assert.equal(count({},change),0);
  for(const raySunPaths of [1,undefined]){
    assert.equal(count({raySunPaths}),36);
    assert.equal(count({raySunPaths},{raySolarCharts:undefined}),0);
    assert.equal(count({raySunPaths},{},{maxUniformBufferBindingSize:2303}),0);
  }
  for(const change of [{reflectionLayers:0},{rayMediumDepth:0}])
    assert.equal(count(change),0);
  const page=webPage(focus(code,{entry})),storage=webPage(focus(code,{entry}),undefined,{uniformRayNodes:false});
  assert.match(page,/var<uniform> rayScene/);
  assert.match(storage,/var<storage,read> rayScene/);
  assert.doesNotMatch(storage,/uniformRayNodeCount|uniformNodes/);
  assert.doesNotMatch(page,/\/\*uniformnodes:/);
});

test('explicit set_sun calls preserve the same diameter contract as view statements',()=>{
  const rhs=code.match(/^  sun(\{.*\})$/m)[1];
  const rewrite=expression=>code.replace('sun'+rhs,expression);
  const value='Sun'+rhs;
  const standard=focus(code,{entry});
  const point=focus(code.replace('source_angle:diameter','source_angle:0.0'),{entry});
  for(const [expr,expected] of [
    ['set_sun('+value+')',standard],
    ['let target='+value+'\n  set_sun(target)',standard],
    ['set_sun('+value.replace('source_angle:diameter','source_angle:0.0')+')',point],
    ['set_sun('+value.replace(',source_angle:diameter','')+')',point]
  ]){
    const c=focus(rewrite(expr),{entry});
    assert.deepEqual(c.diags.json(),[]);
    assert.ok(c.proof.ok);
    assert.deepEqual(c.report.rayPlan.features,expected.report.rayPlan.features);
    assert.equal(c.meta.rayShader,expected.meta.rayShader);
    assert.equal(c.wgsl,expected.wgsl);
  }
});
