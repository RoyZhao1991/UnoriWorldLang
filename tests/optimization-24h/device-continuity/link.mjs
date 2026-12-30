import {compile}from'../../../src/compile.mjs';
import {buildIdentity}from'../../../src/build-identity.mjs';
import {webPage}from'../../../src/web.mjs';
import {player}from'../../scene-routing/player.mjs';
import {readFileSync}from'node:fs';
import {fileURLToPath}from'node:url';
import {createHash,webcrypto}from'node:crypto';
import assert from 'node:assert/strict';
const file=name=>fileURLToPath(new URL(name,import.meta.url));
const cache=new Map();
export function page(release=false,changed=false){
 const key=String(release)+'/'+changed;
 if(cache.has(key))return cache.get(key);
 const bundle=compile(file('linked.wl'),{portable:true,release,readFile(p){
    const body=readFileSync(p===file('sibling/leaf.wl')?file('leaf.wl'):p,'utf8');
    if(p!==file('linked.wl'))return body;
    const twin=body.replace('["leaf.wl"]','["leaf.wl","sibling/leaf.wl"]');
    return changed?twin.replace('Device swap','Second deck'):twin;
 }});
 const {rows}=bundle.meta.scenes;
 assert.equal(rows.length,3);
 const same=rows[1].build===rows[2].build;
 assert(same);
 const unit=compile(file('leaf.wl'),{portable:true,release});
 const mod=new WebAssembly.Module(bundle.wasm);
 for(const i of [1,2]){
   const bytes=WebAssembly.Module.customSections(mod,'world.scene.'+i);
   assert.equal(bytes.length,1);
   assert.deepEqual(new Uint8Array(bytes[0]),new Uint8Array(unit.wasm));
 }
 const root=buildIdentity(bundle.wasm,bundle.inversePrograms);
 const child=buildIdentity(unit.wasm,unit.inversePrograms);
 assert.equal(rows[1].build,child);
 const chunks=new Map(),html=webPage(bundle),stream=webPage(bundle,bytes=>{
   const key=createHash('sha256').update(bytes).digest('hex')+'.wlp';
   chunks.set(key,bytes);return key;
 });
 const result={html,stream,chunks,standalone:webPage(unit),same,root,child};
 cache.set(key,result);return result;
}
export async function press(app,code){
 app.key(code);app.dispatch('keyup',{code,preventDefault(){}});
 if(app.wl.step)await app.wl.step(1);else await app.advance();
}
export async function start(html,release,{chunks,...options}={}){
 // Supply one time origin from boot. Taking another wall clock reading for
 // the first rAF could put it ahead of the next scripted input frame.
 let now=0;
 const app=await player(html,{manual:!release,...options,clock:release?{now:()=>now}:undefined});
 if(chunks){
  app.context.crypto=webcrypto;
  app.context.fetch=name=>{
    assert.ok(chunks.has(name));
    return new Response(chunks.get(name));
  };
 }
 if(release){
  now=40;await app.step();
  app.advance=()=>{now+=22;return app.step();};
 }
 return app;
}
