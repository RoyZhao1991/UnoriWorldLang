import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {logs,evidence,source,manifest} from './records.mjs';

const [mode,dir]=process.argv.slice(2);
assert.ok(!mode||(['--preview','--archive'].includes(mode)&&dir));
const archive=mode==='--archive'?dir:null,preview=mode==='--preview'?dir:null;
const data=logs({archive,preview});
const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const tokens=s=>tokenizer.encode(s).length;
const path=mkdtempSync(join(tmpdir(),'wl-cost-'));
function measure(before,after){
  let full=0,added=0,deleted=0,hunks=0,files=0;
  const changes=[];
  for(const file of [...new Set([...Object.keys(before),...Object.keys(after)])].sort()){
    const a=before[file]??'',b=after[file]??'';
    full+=tokens(b);
    if(before[file]===after[file])continue;
    files++;
    writeFileSync(join(path,'a'),a);
    writeFileSync(join(path,'b'),b);
    const diff=spawnSync('git',['diff','--no-index','--minimal','--unified=0','--no-color','--no-ext-diff','--text','--','a','b'],
      {encoding:'utf8',cwd:path});
    assert.equal(diff.status,a===b?0:1,diff.stderr);
    const ranges=[],left=a.split(/(?<=\n)/),right=b.split(/(?<=\n)/);
    let inserts='',removals='';
    for(const h of diff.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)){
      const old=Number(h[1]),del=Number(h[2]??1),line=Number(h[3]),add=Number(h[4]??1);
      if(del)removals+=left.slice(old-1,old-1+del).join('');
      if(add)inserts+=right.slice(line-1,line-1+add).join('');
      ranges.push({old,del,line,add});
    }
    const entry={file,added:tokens(inserts),deleted:tokens(removals),ranges};
    changes.push(entry);
    added+=entry.added;deleted+=entry.deleted;hunks+=ranges.length;
  }
  return {full,added,deleted,files,hunks,changes};
}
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
try{
  const report={base:manifest.base,tokenizer:'o200k_base',telemetry:'未测',results:data.map(cost)};
  const file=join(evidence,'cost.json');
  if(archive)writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  else if(!preview)assert.deepEqual(report,JSON.parse(readFileSync(file)));
  for(const {id,side,sourceTokens:s,repairRounds} of report.results){
    const {full,added,deleted,files,hunks}=s.submitted;
    console.log(id,side,'full/add/del/files/hunks',full,added,deleted,files,hunks,'repairs',repairRounds);
  }
}finally{rmSync(path,{recursive:true});}
