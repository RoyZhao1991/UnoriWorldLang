// Compare the actual deployed bytes, including application Wasm, HTML,
// CSS and every script, with the exact same source and asset paths.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {root,hash,save} from './tools.mjs';
const same=process.argv.includes('--same-app');
async function build(id){
  const {compile}=await import(pathToFileURL(join(root,same?'base':id,'src/compile.mjs')));
  const {webPage}=await import(pathToFileURL(join(root,id==='base'&&process.env.WL_GLYPH_CONTROL==='1'?'control':id,'src/web.mjs')));
  return (file,release)=>{
    const result=compile(file,{portable:true,release});
    assert.deepEqual(result.diags.json(),[],file);
    const html=webPage(result);
    assert.ok(!html.includes('inkProgram')&&!html.includes('inkWorkspace'));
    return {html,wasm:result.wasm,imprints:result.meta.imprints?.length??0};
  };
}
const base=await build('base'),next=await build('next'),rows=[];
for(const name of ['binary','annual','beijing','callout','letter-laws','heat-paths','photon-type','optical-route']){
  const file=join(root,'base','examples',name,'main.wl');
  for(const release of [false,true]){
    const a=base(file,release),b=next(file,release);
    assert.deepEqual(a.wasm,b.wasm);
    assert.ok(a.html===b.html,name+' '+release);
    const row={name,release,source:hash(readFileSync(file)),imprints:a.imprints,wasm:hash(a.wasm),
      bytes:Buffer.byteLength(a.html),before:hash(a.html),after:hash(b.html)};
    rows.push(row);
    console.log(name,release,row.bytes,row.imprints);
  }
}
const dest=process.argv.slice(2).find(arg=>arg!=='--same-app');
if(dest)save(dest,rows);
