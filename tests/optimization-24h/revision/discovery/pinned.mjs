// Both modules are pinned by content. Never import the current implementation
// or load executable code from the external trial archive.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const project=new URL('../../../../',import.meta.url);
const commit='a2dbf60';
export const hashes={
  codeDigest:'a83ef0031a37e923af959296c101568d252f13958a2f3a0bc7ff0c2ff97648c7',
  manualDigest:'6286e0ad60ed030c8ee5adf7008015162b3f5cf4e509f27bac863b531d02b80a',
};
function readBlob(path){
  try {
    return execFileSync('git',['cat-file','blob',commit+':'+path],{
      cwd:project,encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:8*1024*1024,
    });
  } catch {
    throw Error('Replay needs the original repository and Git objects for '+commit);
  }
}
export async function pinnedQueries(){
  const dir=mkdtempSync(join(tmpdir(),'wl-query-'));
  try{
    mkdirSync(join(dir,'src'));
    for(const [file,expected] of [['source-query.mjs',hashes.codeDigest],['manual-query.mjs',hashes.manualDigest]]){
      const text=readBlob('src/'+file);
      assert.equal(createHash('sha256').update(text).digest('hex'),expected,'pinned module mismatch');
      writeFileSync(join(dir,'src',file),text,{flag:'wx'});
    }
    const load=file=>import(pathToFileURL(join(dir,'src',file)).href);
    const api=await load('source-query.mjs');
    const {manual}=await load('manual-query.mjs');
    const named=new Set(manual().files);
    const docs=new Map();
    function reference(name){
      assert(named.has(name));
      if(!docs.has(name))docs.set(name,readBlob('docs/'+name));
      return docs.get(name);
    }
    return {...api,named,reference};
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
}
