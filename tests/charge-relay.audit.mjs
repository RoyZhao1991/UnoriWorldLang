// Capture only compact diagnostics. No installed tokenizer or GPU is needed
// to audit the source manifest and repeat the CPU evidence.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {digest} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';

const evidence=join(ROOT,'tests/charge-relay.report.json');
const record=process.argv.includes('--record');
const saved=record?null:JSON.parse(readFileSync(evidence));
const count=record||process.argv.includes('--tokens');
const tokenizer=count?createRequire(import.meta.url)(process.env.WL_TIKTOKEN??'js-tiktoken').getEncoding('o200k_base'):null;
const sources=[
  'tests/transient-charge/main.wl','tests/transient-charge/rc.wl','tests/spatial-library/dc.wl',
  'tests/retain-circuit/main.wl','lib/circuit.wl','tests/charge-relay.draft.wl.txt','examples/charge-relay/main.wl'
].map((file,i)=>{
  const raw=readFileSync(join(ROOT,file));
  const text=raw.toString();
  const tokens=tokenizer?tokenizer.encode(text).length:saved.sources[i].tokens;
  assert.ok(tokens>0);
  return {file,sha256:digest(raw),lines:text.split('\n').length-Number(text.endsWith('\n')),bytes:raw.length,tokens};
});

function validate(...files){
  const tap=execFileSync(process.execPath,['--test','--test-reporter=tap','--test-concurrency=1',...files],
    {cwd:ROOT,encoding:'utf8'});
  assert.match(tap,/^# fail 0$/m);
  return tap.split('\n').filter(line=>line.startsWith('# {')).map(line=>JSON.parse(line.slice(2)));
}
const cpu=validate('tests/retain-circuit.test.mjs','tests/charge-relay.test.mjs');
const gpu=record?validate('tests/charge-relay.browser.test.mjs'):saved.gpu;
for(const width of [1280,390]){
  const pages=gpu.filter(row=>row.device?.width===width);
  assert.deepEqual(pages.map(p=>p.tick),[90,259,322]);
  for(const page of pages){
    assert.equal(page.device.isFallbackAdapter,false);
    assert.match(page.sha256,/^[0-9a-f]{64}$/);
    assert.ok(page.levels.length===3&&page.levels.every(x=>x.dark+x.bright>20&&x.misread<=1));
  }
  assert.equal(gpu.find(row=>row.width===width).visited.length,10);
}
const result={encoding:'o200k_base',sources,cpu,gpu};
if(record)writeFileSync(evidence,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(result,saved);
console.log(JSON.stringify({recounted:count,recordedGPU:record,images:gpu.filter(x=>x.device).length,
  missed:gpu.flatMap(x=>x.levels??[]).reduce((s,v)=>s+v.misread,0),tokens:sources.map(s=>s.tokens),
  refused:cpu.filter(x=>x.refused).map(x=>x.refused)}));
