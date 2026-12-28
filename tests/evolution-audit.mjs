// Check the saved hardware observations offline. With --gpu, run the
// same independent references against the local adapter as well.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';

const raw=file=>readFileSync(join(ROOT,file));
const json=file=>JSON.parse(raw(file));
const record=process.argv.includes('--record'),live=record||process.argv.includes('--gpu');
function diagnostics(files){
  const report=execFileSync(process.execPath,['--test','--test-reporter=tap','--test-concurrency=1',...files],
    {encoding:'utf8',cwd:ROOT});
  return report.split('\n').filter(line=>line.startsWith('# {')).map(line=>JSON.parse(line.slice(2)));
}
const cpuFiles=['tests/oriented-contact.test.mjs','tests/transient-charge.test.mjs','tests/thermal-history.test.mjs'];
const gpuFiles=['tests/advance-gpu.browser.test.mjs','tests/oriented-contact.browser.test.mjs','tests/record-choice.browser.test.mjs'];
const cpu=diagnostics(cpuFiles);
const expected=record?null:json('evidence/evolution.json');
const gpu=live?diagnostics(gpuFiles):null;
const snapshots=gpu?{network:gpu.find(x=>x.source),contact:gpu.find(x=>x.diff),decay:gpu.find(x=>x.decay)}:null;
const contract=json('evidence/spatial-proof.json');
const paths=['lib/contact.wl','lib/solid.wl','lib/thermal.wl','lib/rules.wl','tests/oriented-contact-cases.mjs',
  'tests/spatial-library/dc.wl','tests/thermal-history.browser.test.mjs','tests/thermal-history.report.json',...cpuFiles,...gpuFiles];
const result={compiler:contract.compiler,files:Object.fromEntries(paths.map(f=>[f,digest(raw(f))])),
  cpu:{charging:cpu.filter(x=>x.voltage!==undefined),discharge:cpu.find(x=>x.continuousDischargeErrors)?.continuousDischargeErrors,
    contact:cpu.filter(x=>x.maxRelativeArea!==undefined)},gpu:expected?.gpu??snapshots};
assert.deepEqual(cpu.filter(x=>x.step),json('tests/thermal-history.report.json').physical);
assert.equal(result.cpu.charging.length,2);
assert.equal(result.cpu.discharge.length,7);
assert.equal(result.cpu.contact.length,2);
for(const hw of new Set([result.gpu,snapshots].filter(Boolean))){
  const {network:n,contact:c,decay:d}=hw;
  assert.ok(n.info.fallback===false&&c.info.fallback===false);
  assert.equal(n.source,digest(raw('tests/advance-gpu.wl')));
  assert.equal(n.frames*n.lanes,3015);
  assert.equal(c.frames*c.lanes,402);
  assert.deepEqual(c.gpu.counts,result.cpu.contact[0].counts);
  assert.ok(c.gpu.maxRelativeArea<1e-5&&c.gpu.maxNormal<1e-5);
  assert.ok(n.first.gpu[2]>0&&n.last.gpu[0]>1048576);
  for(const {temp,flow,area,energy,residual} of [n.wasm,n.gpu])
    assert.ok(temp<1e-5&&flow<1e-5&&area<1e-6&&energy<2e-5&&residual<2e-5);
  assert.deepEqual(d,{decay:true,frames:21,lanes:68,absoluteFinalCarry:2**-21});
}
if(record)console.log(JSON.stringify(result,null,2));
else{
  assert.deepEqual(result,expected);
  console.log(JSON.stringify({heat:true,circuit:true,oriented:true,hardwareRerun:live,
    ...(live?{device:snapshots.network.info,maximum:snapshots.network.gpu}:{})}));
}
