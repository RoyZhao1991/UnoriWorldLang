// Time-stamp and preserve each draft before it is run. No evaluation here.
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {existsSync,readFileSync,readdirSync,writeFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir=dirname(fileURLToPath(import.meta.url)),out=join(dir,'events.ndjson');
const [stage,...words]=process.argv.slice(2);
const rows=existsSync(out)?readFileSync(out,'utf8').trim().split('\n').map(JSON.parse):[];
assert.ok(typeof stage==='string');
const allowed={start:['first'],first:['check'],check:['repair','submit','check'],repair:['check'],submit:[]};
assert.ok((allowed[rows.at(-1)?.stage]??['start']).includes(stage),'unexpected stage '+stage);
const entry={stage,utc:new Date().toISOString(),note:words.join(' ')};
if(['start','first','repair','submit'].includes(stage)){
  const work=join(dir,'work'),files={};
  for(const name of readdirSync(work,{recursive:true}).sort()){
    const file=join(work,name),stat=lstatSync(file);
    if(stat.isDirectory())continue;
    assert.ok(stat.isFile()&&/\.(wl|html|css|js|mjs|wgsl)$/.test(name),'unexpected file '+name);
    const text=readFileSync(file,'utf8');
    files[name]={sha256:createHash('sha256').update(text).digest('hex'),text};
  }
  entry.files=files;
  if(stage==='submit')assert.deepEqual(files,rows.findLast(x=>x.files).files,'save corrections before running them');
}
writeFileSync(out,JSON.stringify(entry)+'\n',{flag:'a'});
console.log(stage,entry.utc);
