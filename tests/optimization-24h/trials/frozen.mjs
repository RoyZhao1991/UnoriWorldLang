// Keep one self-contained compiler snapshot, including the publication layer.
// This way an edited standard library cannot improve a historical first draft.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {evidence,root,manifest} from './records.mjs';
const tar=join(evidence,'compiler.tar.gz'),meta=join(evidence,'compiler.json');
const paths=['wl.mjs','src','runtime','verify','lib','LICENSE','NOTICE','docs/LANGUAGE.md','docs/WEB.md'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function sources(path){
  const digest=createHash('sha256');
  const files=readdirSync(path,{recursive:true,withFileTypes:true}).filter(f=>!f.isDirectory())
    .map(f=>{assert.ok(f.isFile());return join(f.parentPath,f.name).slice(path.length+1);}).sort();
  for(const n of files)digest.update(n+'\0'+sha(readFileSync(join(path,n)))+'\n');
  return {files:files.length,digest:digest.digest('hex')};
}
function unpack(bytes){
  const path=mkdtempSync(join(tmpdir(),'wl-trial-'));
  const result=spawnSync('tar',['-xzf','-','-C',path],{input:bytes});
  if(result.status!==0){
    rmSync(path,{recursive:true});
    throw Error(result.stderr.toString());
  }
  return path;
}
function record(path){
  const bytes=spawnSync('git',['archive','--format=tar.gz',manifest.base,'--',...paths],
    {cwd:root,maxBuffer:8*1024**2});
  assert.equal(bytes.status,0,String(bytes.stderr));
  const folder=unpack(bytes.stdout);
  try{
    const original=sources(folder);
    assert.deepEqual(sources(resolve(path)),original,'authoring compiler differs from baseline');
    const proof={base:manifest.base,sha256:sha(bytes.stdout),paths,...original};
    writeFileSync(tar,bytes.stdout,{flag:'wx'});
    writeFileSync(meta,JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
    console.log(proof);
  }finally{rmSync(folder,{recursive:true});}
}
export async function frozen(run,prepare){
  const proof=JSON.parse(readFileSync(meta)),bytes=readFileSync(tar);
  assert.equal(proof.base,manifest.base);
  assert.deepEqual(proof.paths,paths);
  assert.equal(sha(bytes),proof.sha256);
  const folder=unpack(bytes);
  try{
    assert.deepEqual(sources(folder),{files:proof.files,digest:proof.digest});
    if(prepare)await prepare(folder);
    const load=f=>import(pathToFileURL(join(folder,f)));
    const {compile,defaultRead,checkOnly}=await load('src/compile.mjs');
    const {webPage}=await load('src/web.mjs');
    const file=join(root,manifest.input.world,'main.wl');
    const opts=text=>({readFile:p=>p===file?text:defaultRead(p)});
    const check=text=>checkOnly(file,opts(text)).json();
    const build=(text,options={})=>compile(file,{...opts(text),portable:true,...options});
    const {instantiate,serve}=await load('wl.mjs');
    return await run({build,check,instantiate,webPage,compile,defaultRead,serve});
  }finally{rmSync(folder,{recursive:true});}
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]==='--record')record(process.argv[3]);
  else await frozen(()=>console.log('Verified',manifest.base));
}
