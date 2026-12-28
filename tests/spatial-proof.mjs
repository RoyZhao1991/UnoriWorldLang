// Rebuild author programs, plans, original diagnostics and source costs.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {ROOT,overlay} from './util.mjs';
import {compile,checkOnly} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {explainNetwork} from '../src/network.mjs';
import {digest} from './scatter-beam.mjs';

const read=p=>readFileSync(join(ROOT,p),'utf8');
const writing=process.argv.includes('--record');
const tok=process.argv.includes('--tokens')?createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base'):null;
if(writing&&!tok)throw Error('record requires --tokens');
const snapshot=writing?null:JSON.parse(read('evidence/spatial-proof.json'));
const measure=(source,stored)=>{
  const rows=source.trimEnd().split('\n');
  return {sha256:digest(source),lines:rows.length,code:rows.filter(r=>r.trim()&&!r.trim().startsWith('//')).length,
    bytes:Buffer.byteLength(source),tokens:tok?tok.encode(source).length:stored.tokens};
};
const result={encoding:'o200k_base',compiler:JSON.parse(read('evidence/nonlinear-proof.json')).compiler,programs:[]};
for(const [name,file] of [
  ['heat','examples/heat-contact/main.wl'],['letter','examples/letter-laws/main.wl'],
  ['plate','tests/spatial-author/plate.wl'],['bare','tests/spatial-author/bare.wl'],
  ['wiper','tests/spatial-library/wiper.wl'],['junction','tests/spatial-library/junction.wl'],
  ['electricalLaw','tests/spatial-library/dc.wl'],['gpu','tests/spatial-gpu.wl'],
  ['relief','tests/mesh-relief/main.wl']
]){
  const stored=snapshot?.programs.find(x=>x.name===name);
  const path=join(ROOT,file),source=read(file),row={name,file,...measure(source,stored)};
  result.programs.push(row);
  if(name==='electricalLaw')continue; // library, type-checked by both clients
  const c=compile(path,{portable:true,release:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  if(c.report.networks?.length){
    row.equations=c.report.networks.map(n=>explainNetwork(n).split('\n'));
    row.cacheBytes=(c.report.relationCache??[]).reduce((s,x)=>s+4*x.words,0);
    const text=[...source.matchAll(/^network [^}]+}\n/gm)].map(m=>m[0]).join('');
    if(text)row.network=measure(text,stored?.network);
  }
  if(['heat','letter'].includes(name)){
    row.release=digest(webPage(c));
    if(c.report.dynamicCapacity)row.capacity=c.report.dynamicCapacity;
  }
  if(name==='heat'){
    const draft=read('tests/heat-contact.draft.wl.txt');
    row.draft=measure(draft,stored?.draft);
    row.firstErrors=checkOnly(path,{readFile:overlay({[path]:draft})}).json().map(d=>d.code);
    assert.ok(row.firstErrors.includes('E0240'));
    assert.equal(row.release,JSON.parse(read('evidence/heat-contact.json')).release);
  }
  if(name==='letter')row.initial=measure(read('tests/letter-laws.initial.wl.txt'),stored?.initial);
  if(name==='plate')assert.equal(source,read('tests/spatial-author/first.wl.txt'));
}
if(writing)console.log(JSON.stringify(result,null,2));
else{
  assert.deepEqual(result,snapshot);
  console.log(JSON.stringify({sources:result.programs.length,encoding:result.encoding,
    hashes:true,tokensRecounted:!!tok}));
}
