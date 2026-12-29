import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';

const tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const tokens=s=>tokenizer.encode(s).length;
export function measure(before,after){
  const path=mkdtempSync(join(tmpdir(),'wl-cost-'));
  try{return count(path,before,after);}
  finally{rmSync(path,{recursive:true});}
}
function count(path,before,after){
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
