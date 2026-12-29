import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {sourceId,build,example,bus} from './harness.mjs';
import {line,drifting} from './cases.mjs';
const report=JSON.parse(readFileSync(new URL('../../../evidence/optimization-24h/spatial/timing.json',import.meta.url)));
const matches=[];
for(const row of report.cases){
  const {label}=row;
  const [domain,num]=label.split('-');
  const n=Number(num);
  const program=!Number.isFinite(n)?example(label):domain==='rail'?bus():
    {text:domain==='drift'?drifting(n):line(n,{heat:domain==='heat'})};
  const {info}=build(program);
  const old=row.builds[1];
  for(const key of ['standardSha','standardBytes','memory','relationWords','keyWords','srcSha']){
    assert.equal(info[key],old[key],label+' '+key);
  }
  matches.push({label,standardSha:info.standardSha});
}
console.log(JSON.stringify({utc:new Date(),compiler:sourceId(),matches}));
