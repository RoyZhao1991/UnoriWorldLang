// Immutable developer logs. Re-verification uses only the archive, original
// sources and manifest. No check results or source bytes flow back to authors.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {dirname,join,resolve} from 'node:path';
export const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../..');
export const evidence=join(root,'evidence/optimization-24h/trials');
export const manifest=JSON.parse(readFileSync(join(evidence,'manifest.json')));
const sha=s=>createHash('sha256').update(s).digest('hex');
const transitions={start:['first'],first:['check'],check:['check','repair','submit'],repair:['check'],submit:[]};
export const source=row=>Object.fromEntries(Object.entries(row.files).map(([n,v])=>[n,v.text]));
export function logs({archive,preview}={}){
  const file=join(evidence,'drafts.json.gz');
  assert.ok(!(preview&&archive));
  if(archive)assert.ok(!existsSync(file),'use a separate version for new trials');
  const live=archive||preview;
  const data=live?{}:JSON.parse(gunzipSync(readFileSync(file)));
  const result=[];
  for(const task of manifest.records)for(const side of ['world','three']){
    const id=task.name.slice(0,2),key=id+'/'+side;
    if(live){
      const log=resolve(live,key,'events.ndjson');
      if(preview&&!existsSync(log))continue;
      const raw=readFileSync(log,'utf8');
      if(preview&&!raw.includes('"stage":"submit"'))continue;
      data[key]={sha256:sha(raw),raw};
    }
    const {sha256,raw}=data[key];
    assert.equal(sha(raw),sha256);
    const rows=raw.trim().split('\n').map(JSON.parse);
    let time=Date.parse(manifest.frozenUTC),previous,latest;
    for(const row of rows){
      assert.ok((transitions[previous]??['start']).includes(row.stage));
      assert.ok(Date.parse(row.utc)>=time);
      time=Date.parse(row.utc);
      if(row.stage==='check')assert.ok(row.note&&!row.files);
      else{
        for(const [n,f] of Object.entries(row.files)){
          assert.ok(!n.split('/').some(p=>p==='..'||p==='.'||!p)&&!n.includes('\\'));
          assert.equal(sha(f.text),f.sha256);
        }
        if(row.stage==='submit')assert.deepEqual(row.files,latest);
        latest=row.files;
      }
      previous=row.stage;
    }
    assert.equal(previous,'submit');
    const prefix=manifest.input[side]+'/';
    const input=Object.entries(manifest.sha256).filter(([n])=>n.startsWith(prefix));
    assert.equal(Object.keys(rows[0].files).length,input.length);
    for(const [n,hash] of input)
      assert.equal(rows[0].files[n.slice(prefix.length)].sha256,hash);
    result.push({id,side,task,rows,sha256});
  }
  if(!preview)assert.equal(result.length,12);
  if(archive)writeFileSync(file,gzipSync(JSON.stringify(data),{level:9}),{flag:'wx'});
  return result;
}
