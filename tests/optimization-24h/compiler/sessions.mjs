import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ROOT} from '../../util.mjs';
import {checkOnly,defaultRead,createCheckSession} from '../../../src/compile.mjs';

const dir=join(ROOT,'evidence/optimization-24h/compiler');
const inventory=JSON.parse(readFileSync(join(dir,'graph.json')));
const out=join(dir,'sessions.json'),record=process.argv.includes('--record');
const result=[];
for(const {file} of inventory){
  const entry=join(ROOT,'examples',file);
  const initial=defaultRead(entry);
  let text=initial;
  const options={semantic:true,readFile:p=>p===entry?text:defaultRead(p)};
  const run=createCheckSession(entry,options);
  const row={file,checks:[]};
  for(const [kind,s] of [['initial',initial],['unchanged',initial],
      ['diagnostic',initial+'\nfn edit_probe(n:i32)->i32{return n+false}\n'],
      ['repair',initial+'\nfn edit_probe(n:i32)->i32{return n+1}\n'],
      ['revert',initial]]){
    text=s;
    const cached=run(),fresh=checkOnly(entry,options);
    assert.deepEqual(cached.json(),fresh.json(),file+' '+kind);
    assert.deepEqual(cached.list,fresh.list);
    assert.deepEqual(cached.files,fresh.files);
    if(kind==='diagnostic')assert.ok(cached.errors.some(e=>e.code==='E0217'),file);
    else assert.equal(cached.errors.length,0,file);
    const {checked,reused,retained}=cached.incremental.semantic;
    row.checks.push([kind,checked,reused,retained,
      createHash('sha256').update(JSON.stringify(fresh.json())).digest('hex')]);
  }
  result.push(row);
}
if(record)writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
else if(process.argv.includes('--frozen'))assert.deepEqual(result,JSON.parse(readFileSync(out)));
console.log('paired checks',result.length*5,'programs',result.length);
for(let step=0;step<5;step++){
  const total=k=>result.reduce((s,r)=>s+r.checks[step][k],0);
  console.log(result[0].checks[step][0],{checked:total(1),reused:total(2),retained:total(3)});
}
