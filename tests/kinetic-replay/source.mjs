import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cpSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const home=dirname(fileURLToPath(import.meta.url));
export const pinned='43feceb85546a82e690bf59d3075d097f670e70f';
export const projectRoot=resolve(home,'../..');
// Avoid reading later changes to runtime or test pages when replaying archived
// measurements. A checkout without history can also use a matching snapshot.
export function copyInputs(root,destination,files){
 const git=(...args)=>spawnSync('git',['-C',root,...args],{maxBuffer:32*1024*1024});
 const known=process.env.WL_REPLAY_LOCAL!=='1'&&git('cat-file','-e',pinned+'^{commit}').status===0;
 if(known){
  const archive=git('archive','--format=tar',pinned,'--',...files);
  if(archive.status!==0)throw Error(archive.stderr.toString());
  const unpack=spawnSync('tar',['-xf','-','-C',destination],{input:archive.stdout});
  if(unpack.status!==0)throw unpack.error??Error(unpack.stderr.toString());
 }else for(const f of files)cpSync(join(root,f),join(destination,f),{recursive:true});
}
