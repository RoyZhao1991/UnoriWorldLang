import {readFileSync} from 'node:fs';
import {measure} from '../../trials/token-diff.mjs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const sha=source=>createHash('sha256').update(source).digest('hex');
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const geometry=JSON.parse(read('../../../../evidence/optimization-24h/spatial/roles/geometry.json'));
const before={},after={};
for(const name of ['three','four','direct']){
  const src=read(name+'.wl');
  const names=name==='four'?'left,slider,spacer,right':'left,slider,right';
  const selected=src.replace('  environment datum','  body '+names+'\n  environment datum');
  assert.equal(sha(selected),geometry.sources[name].explicit);
  assert.equal(sha(src),geometry.sources[name].inferred);
  const extra=name==='direct'?{}:{'coating.wl':read('coating.wl')};
  before[name]={'main.wl':selected,...extra};
  after[name]={'main.wl':src,...extra};
}
const stats=(a,b)=>{
  const {full,added,deleted,files,hunks}=measure(a,b);
  return {full,added,deleted,files,hunks};
};
console.log(JSON.stringify({
  encoding:'o200k_base',includes:'entry and local coating when present, excluding shared law library',
  actualModelUsage:null,
  costs:Object.fromEntries(Object.keys(before).map(name=>[name,{
    explicit:stats({},before[name]).full,inferred:stats({},after[name]).full
  }])),
  insertPlate:{explicit:stats(before.three,before.four),inferred:stats(after.three,after.four)}
},null,2));
