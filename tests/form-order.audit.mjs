// Verify the source, the two actual offline pages and the CPU reference.
// --record additionally performs hardware checks; --gpu replays them without
// rewriting the device-specific screenshot observations.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
const record=process.argv.includes('--record'),gpu=record||process.argv.includes('--gpu');
const recount=record||process.argv.includes('--tokens');
const path=join(ROOT,'examples/form-order/main.wl'),file=join(ROOT,'evidence/form-order.json');
const saved=record?null:JSON.parse(readFileSync(file));
function diagnostics(suite){
  const args=['--test','--test-reporter=tap','tests/form-order'+suite+'.test.mjs'];
  const tap=execFileSync(process.execPath,args,{encoding:'utf8',cwd:ROOT});
  assert.match(tap,/^# fail 0$/m);
  assert.match(tap,/^# skipped 0$/m);
  return tap.split('\n').filter(t=>t.startsWith('# {')).map(t=>JSON.parse(t.slice(2)));
}
const sizes=s=>({bytes:Buffer.byteLength(s),sha256:digest(s)});
const text=readFileSync(path,'utf8');
const source={...sizes(text),lines:text.trimEnd().split('\n').length,
  o200k_base:recount?createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base').encode(text).length:saved.source.o200k_base};
function build(release){
  const c=compile(path,{portable:true,release,verify:validate,assetNotices:[readFileSync(join(ROOT,'examples/form-order/fonts/OFL.txt'),'utf8')]});
  assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
  const page=webPage(c);
  return {...sizes(page),wasm:digest(c.wasm)};
}
const release=build(true),debug=build(false);
const cpu=diagnostics('');
assert.equal(cpu.length,2);
assert.equal(cpu[0].restored,36);
const check=rows=>{
  assert.deepEqual(rows.map(({device:d})=>[d.width,d.height,d.isFallbackAdapter]),[[1280,720,false],[390,844,false]]);
  for(const {shots,initial,separated,controls} of rows){
    assert.ok(initial>0&&separated===0&&controls>2.9);
    assert.deepEqual(shots.map(q=>q.tag),['metal','drift','glass','ring','reading']);
    assert.deepEqual(shots.map(q=>q.beat),[72,369,584,890,1123]);
    assert.equal(new Set(shots.map(q=>q.sha256)).size,5);
    for(const q of shots)assert.match(q.sha256,/^[a-f0-9]{64}$/);
  }
};
const out={source,release,debug,cpu};
if(gpu){
  const browser=diagnostics('.browser');check(browser);
  if(record)writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),browser,...out},null,2)+'\n',{flag:'wx'});
}
if(saved){
  const {utc,browser,...rest}=saved;
  check(browser);
  assert.deepEqual(out,rest);
}
console.log({source,release,steps:cpu[0].ticks,err:cpu[0].err,hardwareRerun:gpu,tokenizerRerun:recount});
