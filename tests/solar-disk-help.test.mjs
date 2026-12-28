import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {ROOT,VIEW,diagnose,overlay} from './util.mjs';

test('07.03 source_angle help exposes the native sun field and its independent cost',()=>{
  const [entry]=catalog('view.sun.source_angle');
  assert.equal(entry.id,'view.sun.source_angle');
  for(const term of ['source_angle','Sun.source_angle','solar disk','angular diameter','日盘','太阳角直径','光源视直径'])
    assert.deepEqual(catalog(term),[entry]);
  const field=entry.fields.source_angle;
  assert.deepEqual(field,catalog('view.sun')[0].fields.source_angle);
  assert.equal(field.type,'f32');
  assert.equal(field.default,'0.0');
  assert.match(field.help,/diameter in radians or deg/);
  assert.match(field.help,/zero uses one direction.*16 directions.*cinema\.raySunPaths/);
  assert.match(entry.description,/16 × raySunPaths.*32 × raySunPaths.*精度/);
  assert.match(catalog('raySunPaths')[0].description,/per direction.*sun\.source_angle/);
  assert.match(entry.use,/source_angle:0\.53deg/);
  assert.deepEqual(diagnose(VIEW.replace(' }\n','\n'+entry.use+' }\n')),[]);
});

test('07.03 the help example keeps the solar disk separate from the root budget',()=>{
  const [entry]=catalog('source_angle');
  assert.equal(entry.example,'acceptance/07/mirror-disk.wl');
  const file=join(ROOT,entry.example);
  function plan(edit){
    const c=compile(file,{portable:true,...(edit?{readFile:overlay({[file]:edit})}:{})});
    assert.deepEqual(c.diags.json(),[]);
    const {features,budgets}=c.report.rayPlan;
    assert.ok(features.solarCaustics);
    return [features.solarDiskSamples,budgets.raySunPaths];
  }
  assert.deepEqual(plan(),[16,9]);
  assert.deepEqual(plan(s=>s.replace(',raySunPaths:9','')),[16,undefined]);
  assert.deepEqual(plan(s=>s.replace('source_angle:diameter','source_angle:0.0')),[undefined,9]);
});
