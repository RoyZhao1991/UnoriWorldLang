import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {compile as reference} from '../../../../src/compile.mjs';
const folder=process.env.WL_TEST_VARIANT;
export const project=folder.slice('cardinal-'.length);
assert.ok(['normal','distance','broad'].includes(project));
export const {compile:candidate}=await import('../../../../../'+folder+'/src/compile.mjs');
import {validate} from '../../../../verify/index.mjs';
import {instantiate} from '../../../../wl.mjs';
import {mem,src,VIEW} from '../../../util.mjs';
import {source} from '../../../oriented-contact-cases.mjs';
import {sha,sourceId} from '../harness.mjs';
const versions=[reference,candidate,candidate];
export const hashes=['hold',folder].map(dir=>({...sourceId(resolve(dir)),
  'lib/contact.wl':sha(readFileSync(resolve(dir,'lib/contact.wl')))}));
export function make(version,opt=true,code=source){
  const extra={};
  if(version===2&&project!=='normal'){
    const path=resolve(folder,'lib/contact.wl'),law=readFileSync(path,'utf8');
    const original='if span>2.5*(ha+hb){return Relation{kind:geo.APART}}';
    assert.ok(law.includes(original));
    extra[path]=law.replace(original,original.replace('kind:geo.APART','kind:geo.APART,otherAxis:19'));
  }
  const c=versions[version](mem,{...src(code+VIEW,extra),portable:true,verify:validate,opt});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const w=instantiate(c);w.init();
  const offset=label=>w.meta.state['main.'+label].addr>>2;
  const base=offset('centerA');
  ['centerA','halfA','turnA','centerB','halfB','turnB'].forEach((k,i)=>assert.equal(offset(k),base+4*i));
  const positions=['classification','patch','direction'].map(offset);
  const read=()=>positions.flatMap(p=>[...w.f32.subarray(p,p+4)]);
  const state=Buffer.from(w.X.memory.buffer).subarray(...w.meta.stateRange);
  const tick=w.X.tick;
  const run=words=>{w.f32.set(words,base);tick();};
  const value=(k)=>w.f32[positions[0]+k];
  return {c,w,base,state,read,run,value,bytes:{wasm:c.wasm.length,wgsl:Buffer.byteLength(c.wgsl),memory:w.X.memory.buffer.byteLength}};
}
