// Lossless duplicate removal. The same bit-identical state, picture hashes
// and vector rows occur many times. Keep the sequence and every occurrence.
import {createHash} from 'node:crypto';
import {gunzipSync,gzipSync} from 'node:zlib';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const visits=['1920','3840'].flatMap(w=>['world','three','babylon'].map(k=>w+'-'+k+'.json.gz'));
export function pack(sources){
 const table=[],index=new Map(),sets={};
 const save=x=>{
   const text=JSON.stringify(x);
   if(!index.has(text)){index.set(text,table.length);table.push(x);}
   return index.get(text);
 };
 for(const [series,dir] of Object.entries(sources)){
   const runs=sets[series]={};
   for(const key of visits){
     const bytes=gunzipSync(readFileSync(join(dir,key)));
     const info=JSON.parse(bytes),frames=info.frames;
     info.frames=frames.map(f=>save(Object.fromEntries(Object.entries(f).map(([k,v])=>[k,save(v)]))));
     runs[key]={digest:sha(bytes),info};
   }
 }
 return gzipSync(JSON.stringify({sets,table}),{level:9});
}
export function unpack(bytes,target){
 const {sets,table}=JSON.parse(gunzipSync(bytes));
 for(const [series,runs]of Object.entries(sets)){
   assert.ok(['pilot','full'].includes(series));
   const folder=join(target,series);
   mkdirSync(folder);
   assert.deepEqual(Object.keys(runs),visits);
   for(const key of visits){
     const {digest,info}=runs[key];
     info.frames=info.frames.map(index=>Object.fromEntries(Object.entries(table[index]).map(([k,i])=>[k,table[i]])));
     const original=JSON.stringify(info);
     assert.equal(sha(original),digest);
     writeFileSync(join(folder,key),gzipSync(original,{level:1}),{flag:'wx'});
   }
 }
 return Object.keys(sets);
}
