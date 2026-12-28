// Frozen compatibility corpus before reflection intent inference, formula
// extraction changes and plan unification. A new program cannot change the
// definition of this historical set. Provide a second checkout to recapture.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

import {archived} from './archive-optics.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const base='4660205ebbc9157302ef5faabf400ea969e08554';
export const read=p=>JSON.parse(readFileSync(join(root,'evidence/architecture',p+'.json')));
// The default reproduces this historical experiment. Other measurements
// can request the live compiler without loading a fixture in either view.
export async function toolchain(path=root,{historical=true}={}){
  const dir=resolve(path);
  const load=f=>import(pathToFileURL(join(dir,f)));
  const {compile}=await load('src/compile.mjs'),{webPage}=await load('src/web.mjs'),{validate}=await load('verify/index.mjs');
  return {build(file,release=false,options={}){
    const entry=resolve(dir,file),source=digest(readFileSync(entry)),start=performance.now();
    const c=compile(entry,{verify:validate,portable:true,release,...(historical?archived:{}),...options});
    const compileMs=performance.now()-start;
    assert.ok(c.proof.ok,file);
    const page=webPage(c);
    const pack=x=>x?digest(x):null;
    const info={source,wasm:digest(c.wasm),raster:pack(c.wgsl),reflected:pack(c.meta.rayShader),
      vertex:pack(c.meta.rayDeform?.code),page:digest(page),bytes:Buffer.byteLength(page)};
    return {page,info,compileMs,c};
  }};
}
function list(dir){
  const examples=readdirSync(join(dir,'examples'),{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>'examples/'+d.name+'/main.wl');
  const cases=readdirSync(join(dir,'acceptance/07')).filter(f=>f.endsWith('.wl')).map(f=>'acceptance/07/'+f);
  return [...examples,...cases].filter(f=>{
    try{return / medium( deep| two_sided)? *\{|rayMaterials:/.test(readFileSync(join(dir,f),'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;return false;}
  }).sort();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const dir=resolve(process.argv[2]??root),version=await toolchain(dir);
  const old=process.argv[2]?null:read('compiled');
  const files=old?Object.keys(old.records):list(dir),records={},errors=[];
  assert.equal(files.length,54);
  for(const f of files){
    const r=records[f]={};
    for(const release of [false,true]){
      const k=release?'release':'debug';
      const {info}=version.build(f,release);
      r[k]=info;
      if(old)for(const field of Object.keys(info))if(info[field]!==old.records[f][k][field])
        errors.push({file:f,variant:k,field});
    }
    console.error(f);
  }
  if(old){
    assert.equal(old.base,base);
    assert.deepEqual(errors,[]);
    assert.deepEqual(records,old.records);
    console.log(JSON.stringify({base,programs:files.length,pages:files.length*2,records:digest(JSON.stringify(records))}));
  }else console.log(JSON.stringify({base,records},null,2));
}
