import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
export const entries=['examples/filament/main.wl','acceptance/07/lighting-reflection.wl'];

export async function loader(root){
  const load=name=>import(pathToFileURL(join(root,'src',name+'.mjs')));
  const {compile}=await load('compile'),{webPage}=await load('web');
  return path=>{
    const entry=join(root,path),start=performance.now();
    const c=compile(entry,{portable:true,release:true});
    const page=webPage(c),elapsed=performance.now()-start;
    assert.deepEqual(c.diags.errors,[]);
    return {elapsed,phases:c.ms,digest:createHash('sha256').update(page).digest('hex'),bytes:Buffer.byteLength(page)};
  };
}
