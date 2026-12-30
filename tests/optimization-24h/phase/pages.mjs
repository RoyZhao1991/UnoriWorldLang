import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../../util.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';

export const folder=join(ROOT,'examples/interference');
const read=(dir,path)=>readFileSync(join(dir,path),'utf8');
export function sources(){
  return {world:{'main.wl':read(folder,'world/main.wl')}};
}

export function worldProgram(files,options={}){
  const entry=join(folder,'world/main.wl');
  const cache=new Map(Object.entries(files).map(([name,v])=>[resolve(folder,'world',name),v]));
  const readFile=p=>cache.get(p)??defaultRead(p);
  const c=compile(entry,{portable:true,...options,readFile});
  assert.deepEqual(c.diags.errors,[]);
  assert.equal(c.meta.universe.adaptive,false);
  return c;
}
