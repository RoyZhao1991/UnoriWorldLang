import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {src,mem} from '../../../util.mjs';
import {build,same,sha,sourceId} from '../harness.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const roots=['hold','environment'].map(p=>resolve(p));
export const compilers=await Promise.all(roots.map(async root=>(await import(pathToFileURL(resolve(root,'src/compile.mjs')))).compile));
export const hashes=roots.map(r=>({...sourceId(r),'src/shared-keys.mjs':sha(readFileSync(resolve(r,'src/shared-keys.mjs')))}));
const source=name=>readFileSync(new URL('./parallel/'+name+'.wl',import.meta.url),'utf8');
export const plate={text:source('main'),law:source('plate')};
export function info(p){
  const {candidates,standardSha,standardBytes,srcSha,memory,stateBytes,keyWords,relationWords}=p.info;
  const groups=new Map;
  const projection=[];
  for(const r of p.c.report.relationCache??[]){
    if(r.projection)projection.push([r.index,r.projection.arg,r.projection.from]);
    for(const g of r.sharedKeys??[]){
      if(!groups.has(g.base))groups.set(g.base,{base:g.base,width:g.width,uses:0});
      groups.get(g.base).uses++;
    }
  }
  return {candidates,standardSha,standardBytes,srcSha,memory,stateBytes,keyWords,relationWords,groups:[...groups.values()],projection};
}
export function diagnostics(program){
  const ds=compilers.map(c=>{
    try{return c(mem,src(program.text,{'plate.wl':program.law})).diags.json();}
    catch(e){if(!e.diags)throw e;return e.diags.json();}
  });
  assert.deepEqual(ds[0],ds[1]);return ds[0];
}
export function pair(program,opts={},reverse=false){
  const extra=program.law?src(program.text,{'plate.wl':program.law}):{};
  const duo=[];
  for(const i of reverse?[1,0]:[0,1])duo[i]=build(program,{compiler:compilers[i],...extra,...opts});
  const [a,b]=duo.map(info);
  assert.equal(a.candidates,b.candidates);
  assert.equal(a.stateBytes,b.stateBytes);
  assert.ok(a.relationWords>=b.relationWords);
  assert.deepEqual(duo[0].c.report.networks,duo[1].c.report.networks);
  same(duo);
  return duo;
}
