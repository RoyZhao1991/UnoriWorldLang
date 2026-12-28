// Optional token accounting. js-tiktoken is only used for re-counting.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {digest} from './scatter-beam.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT,overlay} from './util.mjs';

const path='examples/light-lab/main.wl',entry=join(ROOT,path);
const source=readFileSync(entry,'utf8');
const original=source.replace('output revisions','state lastAngle:i32= -1\noutput revisions')
  .replace('@on_change fn measureBeam(){','fn measureBeam(){\n  if angle==lastAngle{return}\n  lastAngle=angle');
assert.notEqual(source,original);
function trace(text){
  const code=compile(entry,{portable:true,release:true,verify:validate,readFile:overlay({[entry]:text})});
  assert.deepEqual(code.diags.json(),[]);assert.ok(code.proof.ok);
  const p=instantiate(code);p.init();
  const {api}=ports(p),frames=[];
  for(let j=0;j<122;j++){
    const angle=j<=60?j:121-j;
    for(const chapter of [0,1,2]){
      api.write({angle,chapter});p.tick();p.view(0,1280,720);
      frames.push([api.read(),p.drain().hud]);
    }
  }
  return frames;
}
const frames=trace(source);
assert.deepEqual(frames,trace(original));
const file=join(ROOT,'evidence/light-lab-cost.json'),record=process.argv.includes('--capture');
const data=record?null:JSON.parse(readFileSync(file));
const recalc=record||process.argv.includes('--recount');
const enc=recalc?createRequire(import.meta.url)(process.env.WL_TIKTOKEN??'js-tiktoken').getEncoding('o200k_base'):null;
const texts={[path]:source,manualGuard:original,slab:source.match(/optics pane slab \{[^}]*\}\n/)[0]};
for(const k of ['examples/optical-model/main.wl','examples/solar-response/main.wl','tests/triptych-frame/solved/main.wl',
  'tests/equation/cobalt.wl','tests/equation/law.wl','acceptance/07/functions/shared/wave.wl','examples/equation-orbit/main.wl'])
  texts[k]=readFileSync(join(ROOT,k),'utf8');
const rows=Object.entries(texts).map(([path,s],i)=>{
  const tokens=enc?enc.encode(s).length:data.rows[i].tokens;
  assert.ok(Number.isInteger(tokens)&&tokens>0);
  return {path,lines:s.trimEnd().split('\n').length,bytes:Buffer.byteLength(s),tokens,sha256:digest(s)};
});
const result={encoding:'o200k_base',trace: digest(JSON.stringify(frames)),observations:frames.length,rows};
if(record)writeFileSync(file,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(data,result);
console.log(JSON.stringify({recounted:recalc,...result}));
