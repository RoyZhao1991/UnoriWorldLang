import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {focus} from '../focus.mjs';
import {digest} from '../scatter-beam.mjs';
import {webPage} from '../../src/web.mjs';

const programs={
  triptych:'functions/triptych/main.wl',inline:'functions/inline/main.wl',
  fold:'mirror-fold.wl',sweep:'refraction/caustic.wl',
  ring9:'refraction/ring9.wl',ring16:'refraction/ring16.wl'
};
export function build(name,attempts,version='guided',release=false){
  const entry=join(ROOT,'acceptance/07',programs[name]);
  const code=readFileSync(entry,'utf8');
  assert.ok(Number.isInteger(attempts)&&attempts>=1&&attempts<=16);
  const option='raySunPaths:'+attempts;
  const source=/raySunPaths:/.test(code)?code.replace(/raySunPaths:\d+/,option):
    code.replace('rayMediumDepth:1','rayMediumDepth:1,'+option);
  const general=version==='general',old=version==='ring',median=version==='median',area=version==='area';
  assert.ok(old||general||median||area||version==='guided');
  const start=performance.now();
  const c=focus(source,{entry,release,general,lowering:old?{analytic:true,scalar:true,groups:true,guided:false}:
    general?{analytic:true}:median||area?{analytic:true,scalar:true,groups:true,area}:undefined});
  const compileMs=performance.now()-start;
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const plan=c.report.rayPlan;
  assert.equal(plan.budgets.raySunPaths,attempts);
  assert.equal(plan.features.pairedProbes,!general);
  assert.ok(plan.features.solarDifferentials);
  assert.equal(plan.features.solarSearch,old||attempts<9||name.startsWith('ring')?undefined:'guided');
  const page=webPage(c);
  return {page,compileMs,source,info:{source:digest(source),page:digest(page),wasm:digest(c.wasm),
    size:Buffer.byteLength(page),bytes:c.wasm.length}};
}
