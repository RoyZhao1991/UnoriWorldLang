// Snapshot the working tree's language and runtime files without copying its
// tests, example output, recordings or generated evidence. The comparison
// version and samples stay pinned to the revision being tested against.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';

export const modules=['src','runtime','lib','verify'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function tree(base,dest){
  const files={};
  function visit(folder){
    if(dest)mkdirSync(join(dest,folder),{recursive:true});
    const items=readdirSync(join(base,folder),{withFileTypes:true});
    for(const entry of items.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
      const relative=join(folder,entry.name);
      if(entry.isDirectory()){visit(relative);continue;}
      if(!entry.isFile())throw Error('Expected a regular source file at '+relative);
      const bytes=readFileSync(join(base,relative));
      files[relative]=hash(bytes);
      if(dest)writeFileSync(join(dest,relative),bytes,{flag:'wx'});
    }
  }
  for(const path of modules)visit(path);
  return files;
}
export function snapshot(work,root,revision){
  const base=tree(join(root,'base'));
  const source=tree(work,join(root,'next'));
  const check=tree(work);
  if(hash(JSON.stringify(source))!==hash(JSON.stringify(check)))throw Error('Working source changed during capture');
  const delta=Array.from(new Set([...Object.keys(base),...Object.keys(source)])).sort()
    .filter(path=>base[path]!==source[path]).map(path=>({path,base:base[path],next:source[path]}));
  const head=execFileSync('git',['rev-parse','HEAD'],{cwd:work,encoding:'utf8'}).trim();
  const manifest={utc:new Date().toISOString(),revision,head,modules,base:hash(JSON.stringify(base)),
    next:hash(JSON.stringify(source)),delta};
  writeFileSync(join(root,'integrated.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  console.log('Captured',head,manifest.next,delta.length,'source differences from',revision);
}

export function verifySnapshot(root,manifest){
  for(const version of ['base','next']){
    const files=tree(join(root,version));
    if(hash(JSON.stringify(files))!==manifest[version])throw Error(version+' source digest differs from the measurement');
    for(const entry of manifest.delta){
      if(entry[version]!==files[entry.path])throw Error('Unexpected source digest '+entry.path);
    }
  }
  console.log('Verified',manifest.utc,manifest.next);
}

export function fingerprint(folder){
  return hash(JSON.stringify(tree(folder)));
}
