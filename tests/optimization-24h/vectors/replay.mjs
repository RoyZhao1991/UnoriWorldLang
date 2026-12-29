// Reconstruct only edited program snapshots. Evidence contains counts,
// equality fingerprints and the seal. No code or messages are exported.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {compile} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {mem,overlay} from '../../util.mjs';
import {measure} from '../trials/token-diff.mjs';
import {project} from './project.mjs';
const {F,L}=process.env;
assert.ok(F&&L);
const revision=new URL('../../../evidence/optimization-24h/revision/',import.meta.url);
const text=p=>readFileSync(p,'utf8'),json=p=>JSON.parse(text(p));
const ledger=JSON.parse(gunzipSync(readFileSync(new URL('ledger.json.gz',revision))));
const sha=v=>createHash('sha256').update(v).digest('hex');
assert.equal(sha(readFileSync(join(F,'trial-lock.json'))),ledger.seal);
const manifest=json(join(F,'evidence/optimization-24h/trials/manifest.json'));
const path=manifest.input.world+'/main.wl',base=text(join(F,path));
assert.equal(sha(base),manifest.sha256[path]);
function draft(key){
  let source=base;
  const ledger=text(join(L,key,'events.ndjson')).trimEnd().split('\n').map(JSON.parse);
  for(const event of ledger){
    if(event.kind!=='request')continue;
    const q=JSON.parse(event.request);
    if(q.op!=='edit')continue;
    const changes=q.replace.map(([a,b])=>{
      const p=source.indexOf(a);
      assert.ok(p>=0&&p===source.lastIndexOf(a));
      return [p,a,b];
    }).sort(([a],[b])=>b-a);
    let last=source.length;
    for(const [p,a,b]of changes){
      assert.ok(p+a.length<=last);
      source=source.slice(0,p)+b+source.slice(p+a.length);
      last=p;
    }
  }
  return source;
}
function artifact(code,opt){
  const readFile=overlay({'main.wl':code});
  const c=compile(mem,{readFile,opt,release:true,portable:true});
  return {diagnostics:sha(JSON.stringify(c.diags.json())),wasm:sha(c.wasm),wgsl:sha(c.wgsl),html:sha(webPage(c))};
}
const measureOne=s=>measure({'main.wl':base},{'main.wl':s});
const rows=[];
for(const entry of ledger.entries){
  if(entry.arm==='T')continue;
  const {key,source}=entry;
  const before=draft(key),raw=measureOne(before);
  for(const [field,v] of Object.entries(raw))assert.deepEqual(v,source.final[field],field);
  const {after,changed}=project(before,base,raw.changes[0].ranges);
  const {added,full,deleted,hunks,changes}=measureOne(after);
  assert.equal(raw.deleted,deleted);
  assert.equal(raw.hunks,hunks);
  assert.deepEqual(changes[0].ranges,raw.changes[0].ranges);
  const trial=[];
  for(const opt of [true,false]){
    const original=artifact(before,opt),revised=artifact(after,opt);
    assert.deepEqual(revised,original);
    trial.push({opt,original,revised});
  }
  console.log(key,changed,raw.added,added,full);
  rows.push({key,changed,added,full,deleted,hunks,trial});
}
const report={version:ledger.version,seal:ledger.seal,encoding:'o200k_base',rows};
if(process.argv[2])writeFileSync(resolve(process.argv[2]),gzipSync(JSON.stringify(report)),{flag:'wx'});
else assert.deepEqual(report,JSON.parse(gunzipSync(readFileSync(new URL('vectors.json.gz',revision)))));
