import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {join,relative,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {tasks,schedule,reference} from './oracle.mjs';
const here=dirname(fileURLToPath(import.meta.url)),root=join(here,'../../..');
const evidence=join(root,'evidence/optimization-24h'),manifest=join(evidence,'trials/manifest.json');
const start=JSON.parse(readFileSync(join(evidence,'start.json')));
const sha=s=>createHash('sha256').update(s).digest('hex');
const hash=file=>sha(readFileSync(join(root,file)));
const input={world:'examples/orbit-domains/world',three:'examples/orbit-edit/three'};
const files=[...Object.values(input).flatMap(d=>readdirSync(join(root,d)).map(n=>join(d,n))),
  ...['PROTOCOL.md','ACCEPTANCE.md','oracle.mjs',...tasks.map(n=>'briefs/'+n+'.md')].map(n=>relative(root,join(here,n)))].sort();
const records=tasks.map(n=>{
  const id=n.slice(0,2),seq=schedule(id),values=seq.map(reference(id));
  const count=f=>new Set(values.map(f)).size;
  assert.ok(count(v=>v.pose[4])===2&&count(v=>v.pose[5])===2&&count(v=>v.pose[7])===2);
  if(id==='01')assert.ok(count(v=>v.alarm)===2&&count(v=>v.threshold)===2&&count(v=>v.count)>=3);
  if(id==='02')assert.equal(count(v=>v.pose[6]),13);
  if(id==='03')assert.equal(count(v=>v.finish),3);
  if(id==='04')assert.ok(count(v=>v.history.length)===17&&values.at(-1).running>192);
  if(id==='05')assert.ok(count(v=>v.b)===2&&values.some(v=>v.b&&v.secondary<0)&&values.some(v=>v.secondary>0));
  return {name:n,kind:id==='01'?'feature':'revision',steps:seq.length,sequenceSHA256:sha(JSON.stringify(seq))};
});
const old=existsSync(manifest)?JSON.parse(readFileSync(manifest)):null;
const data={base:start.base,frozenUTC:old?.frozenUTC??new Date().toISOString(),input,
  sha256:Object.fromEntries(files.map(f=>[f,hash(f)])),records};
if(!old&&process.argv.includes('--freeze'))writeFileSync(manifest,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(data,old,'frozen comparison changed');
console.log({frozenUTC:data.frozenUTC,base:data.base.slice(0,7),tasks:data.records.length,
  steps:data.records.reduce((sum,x)=>sum+x.steps,0),files:files.length});
