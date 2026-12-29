import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,existsSync} from 'node:fs';
import {sha,sourceId} from '../harness.mjs';

export const names=['hold',process.env.WL_TEST_VARIANT];
export const stack=names[1]==='stack';
export const variants=await Promise.all(names.map(async folder=>{
  const root=resolve(folder);
  const file=path=>resolve(root,path);
  const ref=process.env.WL_TEST_BASE;
  const hashes={...sourceId(root),...Object.fromEntries(['src/shared-keys.mjs','lib/contact.wl','src/wgsl.mjs','src/wasm.mjs','src/mesh.mjs'].map(k=>[k,existsSync(file(k))?sha(readFileSync(file(k))):null]))};
  const {compile}=await import(pathToFileURL(file('src/compile.mjs')));
  const {instantiate}=await import(pathToFileURL(file('wl.mjs')));
  return {folder,ref,hashes,compile,instantiate};
}));
