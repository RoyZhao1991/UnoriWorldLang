import assert from 'node:assert/strict';
import {build,same,sha,sourceId} from '../harness.mjs';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const candidate=process.env.WL_TEST_VARIANT??'share';
const geometry=candidate.startsWith('cardinal');
const roots=['hold',candidate].map(p=>resolve(p));
const versions=await Promise.all(roots.map(async root=>(await import(pathToFileURL(resolve(root,'src/compile.mjs')))).compile));
export const hashes=roots.map((r,i)=>({...sourceId(r),...geometry?{'lib/contact.wl':sha(readFileSync(resolve(r,'lib/contact.wl')))}:
  i?{'src/shared-keys.mjs':sha(readFileSync(resolve(r,'src/shared-keys.mjs')))}:{}}));
export function info(p){
  const groups=new Map;
  let clients=0;
  for(const r of p.c.report.relationCache??[]){
    for(const g of r.sharedKeys??[]){
      if(!groups.has(g.base))groups.set(g.base,{base:g.base,width:g.width,uses:0});
      groups.get(g.base).uses++;clients++;
    }
  }
  const sharedWords=Array.from(groups.values()).reduce((s,g)=>s+g.width+1,0);
  const {candidates,standardSha,standardBytes,srcSha,memory,keyWords,relationWords,stateBytes}=p.info;
  const owned=(p.c.report.relationCache??[]).reduce((s,r)=>s+(r.sharedWords??0),0);
  assert.equal(owned,sharedWords);
  return {candidates,standardSha,standardBytes,srcSha,memory,stateBytes,clients,groups:[...groups.values()],sharedWords,
    privateKeyWords:keyWords,privateRelationWords:relationWords-owned,keyWordsWithEpochs:keyWords+sharedWords,allRelationWords:relationWords};
}
export function pair(program,opts={},reverse=false){
  const duo=[];
  for(const i of reverse?[1,0]:[0,1])duo[i]=build(program,{compiler:versions[i],...opts});
  const [a,b]=duo.map(info);
  assert.equal(a.candidates,b.candidates);
  assert.equal(a.stateBytes,b.stateBytes);
  if(geometry)assert.equal(a.allRelationWords,b.allRelationWords);
  else if(!b.groups.length)assert.equal(a.standardSha,b.standardSha);
  else assert.ok(b.allRelationWords<a.allRelationWords);
  same(duo);
  return duo;
}
