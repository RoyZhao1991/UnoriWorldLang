import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {resources,observe} from '../orbit-peer/observe.mjs';
import {install,trace} from '../orbit-stages/probe.mjs';
import {fixture,hash,ids} from '../orbit-stages/build.mjs';
import {specialize} from './visibility.mjs';
import {lower,verifyCommands} from './commands.mjs';
export {hash,ids};
export const folder=join(ROOT,'evidence/orbit-visibility');
const entry=join(ROOT,'examples/equation-orbit/main.wl');
const start=performance.now();
const stock=compile(entry,{portable:true,verify:validate});
assert.deepEqual(stock.diags.json(),[]);
assert.ok(stock.proof.ok);
const compileCost=performance.now()-start;

export async function build(w,kind='commands'){
  const f=await fixture(w);
  const begin=performance.now();
  assert.ok(['commands','predicate'].includes(kind));
  const {compiled=stock,plan,html}=kind==='commands'?lower(stock,webPage(stock)):specialize(stock);
  assert.ok(plan);
  const pages={world:html??webPage(compiled)};
  const compileMs=compileCost+performance.now()-begin;
  assert.notEqual(pages.world,webPage(stock));
  for(const id of ['babylon','three']){
    const page=f.page(id,false).replace('<script>('+install+')();</script>','');
    const timing=JSON.parse(readFileSync(join(ROOT,'evidence/industry-current',id,'times-'+w+'.json')));
    assert.equal(digest(page),timing.header.info[id]);
    assert.equal(digest(webPage(stock)),timing.header.info.world);
    pages[id]=page;
  }
  const probe='<script>('+resources+')();('+install+')();('+observe+')();</script>';
  const check=Object.fromEntries(ids.map(id=>[id,pages[id].replace('<head>','<head>'+probe)]));
  if(kind==='commands')check.world=check.world.replace(probe,probe+'<script>('+verifyCommands+')();</script>');
  const header={w,h:w*9/16,base:f.header.reference,controls:f.header.sequence,source:digest(readFileSync(entry)),
    wasm:digest(compiled.wasm),shader:digest(compiled.wgsl),plan,
    pages:ids.map(id=>[id,digest(pages[id]),digest(check[id])]),qualityProbe:digest(trace.toString())};
  return {...f,pages,check,header,compileMs};
}
