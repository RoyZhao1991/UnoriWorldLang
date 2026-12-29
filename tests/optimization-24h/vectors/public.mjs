// Recompile public counterfactual edits with both spellings. Independently
// compare emitted release bytes and the previous source-cost estimates.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {measure} from '../trials/token-diff.mjs';
import {project} from './project.mjs';
const expected=JSON.parse(readFileSync(new URL('../../../evidence/optimization-24h/row-projection/costs.json',import.meta.url))).vectors;
function pair(name,forms,estimate){
  const path=fileURLToPath(new URL('../../../examples/'+name+'/main.wl',import.meta.url));
  const base=readFileSync(path,'utf8');
  const [before,after]=forms(base);
  assert.notEqual(before,base);
  assert.notEqual(after,before);
  const diff=s=>measure({x:base},{x:s});
  const left=diff(before),right=diff(after);
  assert.deepEqual(left.changes[0].ranges,right.changes[0].ranges);
  if(estimate){
    for(const [side,result]of [['explicit',left],['candidate',right]])
      for(const [k,v]of Object.entries(estimate[side]))assert.equal(result[k],v);
  }
  const build=(body,opt)=>compile(path,{portable:true,release:true,opt,
    readFile:file=>file===path?body:readFileSync(file,'utf8')});
  for(const opt of [true,false]){
    const a=build(before,opt),b=build(after,opt);
    assert.deepEqual(a.diags.json(),b.diags.json());
    assert.equal(a.wgsl,b.wgsl);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)));
    assert.ok(webPage(a)===webPage(b));
  }
  console.log(name,left.added,right.added,right.deleted,right.hunks);
}

pair('binary',base=>{
  const explicit=base.replaceAll('text(vec2(70.0,266.0)','text(vec2(72.0,266.0)');
  const {changes}=measure({x:base},{x:explicit});
  const {after,changed}=project(explicit,base,changes[0].ranges);
  assert.equal(changed,3);
  assert.equal(after,explicit.replaceAll('text(vec2(72.0,266.0)','text((72,266)'));
  return [explicit,after];
},expected.binary);

pair('heat-contact',base=>{
  const old='return field.Cell{lo:vec3(-0.025,-0.006,-0.025),hi:vec3(0.025,0.006,0.025),k:4.0}';
  const edit=old.replace('k:4.0','k:5.0');
  return [base.replace(old,edit),base.replace(old,edit.replaceAll('vec3(', '('))];
},expected.contact);
