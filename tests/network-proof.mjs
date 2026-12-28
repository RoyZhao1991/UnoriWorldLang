// Rebuild the same programs with a single compiler. Timing and transient
// paths are deliberately absent. Recounting model tokens is optional.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {compile} from '../src/compile.mjs';
import {explainNetwork} from '../src/network.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const sha=x=>createHash('sha256').update(x).digest('hex');
const raw=name=>readFileSync(join(ROOT,name));
const read=name=>raw(name).toString('utf8');
function fingerprint(){
  const h=createHash('sha256');
  const paths=['wl.mjs'];
  for(const d of ['lib','src','runtime','verify']){
    const files=readdirSync(join(ROOT,d),{recursive:true})
      .map(s=>d+'/'+s).filter(s=>statSync(join(ROOT,s)).isFile()).sort();
    paths.push(...files);
  }
  for(const name of paths)h.update(name+'\0').update(raw(name)).update('\0');
  return h.digest('hex');
}
const writing=process.argv.includes('--record');
const stored=writing?null:JSON.parse(read('evidence/network-proof.json'));
const count=process.argv.includes('--tokens');
const tok=count?createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base'):null;
if(writing)assert.ok(tok,'--record requires --tokens');
const result={compiler:fingerprint(),encoding:'o200k_base',cost:{},cases:{}};
const add=(key,source)=>{
  const rows=source.trimEnd().split('\n');
  result.cost[key]={sha256:sha(source),lines:rows.length,codeLines:rows.filter(s=>s.trim()&&!s.trim().startsWith('//')).length,
    bytes:Buffer.byteLength(source),tokens:tok?tok.encode(source).length:stored.cost[key].tokens};
};
const files={pair:'tests/network-media/pair.wl',stack:'tests/network-media/stack.wl',
  foyer:'tests/network-blind/foyer.wl',buffer:'tests/network-blind/buffer.wl',heat:'examples/heat-paths/main.wl'};
for(const [key,file] of Object.entries(files)){
  const source=read(file);
  const net=source.match(/^network [^}]+\}\n/m)[0];
  add(key,source);add(key+'Relations',net);
  if(['foyer','buffer','heat'].includes(key)){
    const first=read('tests/network-blind/'+key+'.draft.wl.txt');
    assert.ok(first.includes(net));add(key+'First',first);
  }
  if(key==='heat')add('ink',source.match(/^imprint .*\n/m)[0]);
  const c=compile(join(ROOT,file),{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  assert.equal(c.report.networks.length,1);
  assert.equal(c.report.opticalModels?.length??0,0);
  const p=instantiate(c);p.init();const {api}=ports(p);p.tick();
  const plan=c.report.networks[0];
  const first=api.read();
  assert.equal(first.status,0);
  result.cases[key]={file,dataOnly:!!c.report.dataOnly,first,
    equations:explainNetwork(plan).split('\n'),plan};
}
assert.equal(result.cases.pair.plan.systems[0].strategy,'scalar balance');
assert.equal(result.cases.stack.plan.systems[0].strategy,'sparse elimination');
assert.equal(result.cases.heat.plan.balances.length,3);
assert.equal(fingerprint(),result.compiler);
if(stored)assert.deepEqual(result,stored);
console.log(JSON.stringify(writing?result:{compiler:result.compiler,checked:Object.keys(result.cases)},null,2));
