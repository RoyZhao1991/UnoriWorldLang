import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/catalog.mjs';
import {ROOT} from './util.mjs';
import {focus} from './focus.mjs';

const dir=join(ROOT,'acceptance/07');
function plan(name,replace=[],options={}){
  const entry=join(dir,name+'.wl');
  let code=readFileSync(entry,'utf8');
  for(const [a,b] of replace){
    assert.ok(code.includes(a),a); code=code.replace(a,b);
  }
  const c=focus(code,{entry,...options});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const {features,budgets}=c.report.rayPlan;
  const guided=features.solarSearch==='guided';
  const page=c.meta.rayShader;
  for(const symbol of ['fn solarGuess(','fn solarResidual(','struct SolarSearch'])
    assert.equal(page.includes(symbol),guided,symbol);
  for(const symbol of ['fn solarPlane(','fn solarReciprocal(','if(glide)','var verify=true;'])
    assert.equal(page.includes(symbol),guided&&process.env.WL_TEST_CONTINUATION==='1',symbol);
  return {features,guided,budgets,area:c.report.rayPlan.areaPartition};
}
const lens='refraction/caustic';

test('07.03 a complete search budget triggers the same point-light strategy on either walk',()=>{
  for(const n of [1,2,4,8,9,10,11,12,13,14,15,16]){
    const changes=[['raySunPaths:9','raySunPaths:'+n]];
    const a=plan(lens,changes);
    assert.ok(a.features.solarDifferentials);
    assert.equal(a.guided,n>=9);
    assert.equal(a.area,undefined);
    assert.equal(a.budgets.raySunPaths,n);
    if(n===9||n===16){
      const b=plan(lens,changes,{general:true,lowering:{analytic:true}});
      assert.equal(a.guided,b.guided);
      assert.ok(a.features.pairedProbes&&!b.features.pairedProbes);
    }
  }
});
test('07.03 bounded angular coverage survives absent guidance, disjoint apertures and unsupported media',()=>{
  for(const n of [9,16])assert.ok(!plan('refraction/ring'+n).guided);
  assert.ok(!plan('mirror-disk').guided);
  assert.ok(plan('mirror-disk',[['source_angle:diameter','source_angle:0.0']]).guided);
  for(const edit of [['caustics:1.0','caustics:0.0'],['reflectionLayers:2','reflectionLayers:4'],
    ['rayMediumDepth:1','rayMediumDepth:2']]){
    assert.ok(!plan(lens,[edit]).guided);
  }
  assert.ok(!plan(lens,[['curve:', 'rayRoughSamples:4,curve:'],
    ['rough:0.0,boundary:true','rough:0.2,boundary:true']]).guided);
  const unsupported=plan(lens,[],{lowering:{analytic:false}});
  assert.ok(!unsupported.features.solarDifferentials&&!unsupported.guided);
});
test('07.03 the strategy depends on material semantics across module boundaries',()=>{
  for(const name of ['functions/inline/main','functions/triptych/main']){
    assert.ok(!plan(name).guided);
    const p=plan(name,[['curve:', 'raySunPaths:9,curve:']]);
    assert.ok(p.guided&&p.area);
  }
  assert.ok(catalog('raySunPaths').some(e=>e.description.includes('solarSearch')));
});
