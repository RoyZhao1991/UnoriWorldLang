// Cost of source a model needs to emit. No generated JS or WGSL. Recount with
// --tokens using a locally installed js-tiktoken, no tokenizer needed for audit.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';

const read=path=>readFileSync(join(ROOT,path),'utf8');
const old=read('tests/equation/cobalt.wl'),current=read('tests/optical-exit/cobalt.wl');
const cut='fn transmission(';
assert.equal(old.slice(old.indexOf(cut)),current.slice(current.indexOf(cut)));
const lab=read('examples/photon-type/main.wl');
const samples={
  hand:read('tests/equation/law.wl')+old.split(cut)[0],
  inferred:current.split('// Preserve')[0],
  slab:lab.match(/optics pane slab \{[^}]*\}\n/)[0],
  binding:lab.match(/imprint .*\n/)[0],
  presentation:lab,
  solved:read('tests/triptych-frame/solved/main.wl')+old+read('tests/equation/law.wl'),
  isolated:read('tests/triptych-frame/isolated/main.wl')+current
};
const recount=process.argv.includes('--tokens');
const enc=recount?createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base'):null;
const record=process.argv.includes('--record')?null:JSON.parse(read('evidence/photon-cost.json'));
const rows={};
for(const [k,source] of Object.entries(samples)){
  // Count all source including comments. Separately count unindented,
  // nonempty code after removing full-line comments.
  const lines=source.trimEnd().split('\n');
  const code=lines.filter(line=>line.trim()&&!line.trim().startsWith('//')).map(line=>line.trim()).join('\n');
  rows[k]={source:digest(source),lines:lines.length,codeLines:code.split('\n').length,bytes:Buffer.byteLength(source),
    tokens:enc?enc.encode(source).length:record[k].tokens,
    codeTokens:enc?enc.encode(code).length:record[k].codeTokens};
}
if(record)assert.deepEqual(rows,record);
console.log(JSON.stringify(rows,null,2));
