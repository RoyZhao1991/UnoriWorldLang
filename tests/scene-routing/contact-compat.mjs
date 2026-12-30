import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const sample=['examples/two-hands/main.wl','examples/heat-contact/main.wl','examples/courtyard/main.wl','tests/scene-routing/root.wl','tests/scene-routing/entries/capacity.wl'];
const hash=b=>createHash('sha256').update(b).digest('hex');
async function get(dir){
 const load=p=>import(pathToFileURL(resolve(dir,p)));
 const {webPage}=await load('src/web.mjs'),{compile}=await load('src/compile.mjs');
 return (path,release)=>{
   const c=compile(resolve(path),{release,portable:true});
   const source=webPage(c);
   const normalized=source.replace("'presentation','touch','transparent','imprints'","'presentation','transparent','imprints'");
   return {wasm:hash(c.wasm),page:hash(source),normalized:hash(normalized),bytes:Buffer.byteLength(source),gz:gzipSync(source).length};
 };
}
const old=await get(process.argv[2]),current=await get('.');
let rows=[];
for(const path of sample)for(const release of [false,true]){
 const a=old(path,release),b=current(path,release);
 assert.equal(a.wasm,b.wasm);
 if(path.endsWith('root.wl'))assert.equal(a.normalized,b.page,path);
 else if(!path.includes('two-hands'))assert.equal(a.page,b.page,path);
 rows.push({path,release,a,b});
}
console.log(JSON.stringify(rows));
