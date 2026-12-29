import assert from 'node:assert/strict';
import {join} from 'node:path';
import {writeFileSync,readFileSync} from 'node:fs';
import {measure} from './token-diff.mjs';
import {logs,evidence,source,manifest} from './records.mjs';

const [mode,dir]=process.argv.slice(2);
assert.ok(!mode||(['--preview','--archive'].includes(mode)&&dir));
const archive=mode==='--archive'?dir:null,preview=mode==='--preview'?dir:null;
const data=logs({archive,preview});
function cost({id,side,rows,sha256}){
  const first=rows.find(row=>row.stage==='first'),last=rows.at(-1),start=rows[0];
  const elapsed=row=>Date.parse(row.utc)-Date.parse(start.utc);
  const initial=source(start),draft=source(first),final=source(last);
  const repairs=[];
  let previous=draft;
  for(const row of rows.filter(r=>r.stage==='repair')){
    const current=source(row);
    repairs.push({ms:elapsed(row),...measure(previous,current)});
    previous=current;
  }
  return {id,side,sha256,sourceTokens:{base:measure(initial,initial).full,first:measure(initial,draft),
    submitted:measure(initial,final),repairs},draftMs:elapsed(first),totalMs:elapsed(last),
    checks:rows.filter(r=>r.stage==='check').length,repairRounds:repairs.length,
    actualTokens:{context:null,generated:null,tools:null,repair:null,total:null},waitingMs:null};
}

const report={base:manifest.base,tokenizer:'o200k_base',telemetry:'未测',results:data.map(cost)};
const file=join(evidence,'cost.json');
if(archive)writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
else if(!preview)assert.deepEqual(report,JSON.parse(readFileSync(file)));
for(const {id,side,sourceTokens:s,repairRounds} of report.results){
  const {full,added,deleted,files,hunks}=s.submitted;
  console.log(id,side,'full/add/del/files/hunks',full,added,deleted,files,hunks,'repairs',repairRounds);
}
