import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {observe,resources} from '../orbit-peer/observe.mjs';
import {babylon} from './babylon.mjs';
export {ready,keys,controls,capture} from '../orbit-peer/build.mjs';

export const entry=join(ROOT,'examples/kinetic/main.wl');
const shading=Object.fromEntries(['rings','environment','wall','alloy','contact','filter','display'].map(name=>[name,
  readFileSync(new URL('./'+name+'.wgsl',import.meta.url),'utf8')]));
export const source=readFileSync(entry,'utf8');
// Capture only descriptor shapes on quality pages. Confirm indexed work on
// the API boundary, including render bundles, independently of both scenes.
function draws(){
  const out=globalThis.indexedCalls=[];
  for(const type of [GPURenderPassEncoder,GPURenderBundleEncoder]){
    const draw=type.prototype.drawIndexed;
    type.prototype.drawIndexed=function(...args){
      out.push([args[0],args[1]??1]);
      return draw.apply(this,args);
    };
  }
}
export function makePages(w,check=false,options={}){
  const h=w*9/16;
  const start=performance.now();
  const c=compile(entry,{portable:true,verify:validate,...options});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const page=webPage(c);
  const compileMs=performance.now()-start;
  const trace=check?`<script>(${resources})(); (${observe})(); (${draws})();</script>`:'';
  const pages={
    world:page.replace('<head>','<head>'+trace),
    babylon:`<!doctype html><html><head>${trace}<style>body{margin:0}canvas{display:block}</style></head>
<body><canvas width="${w}" height="${h}"></canvas>
<script type="module">window.start=()=> (${babylon})(${w},${h},${JSON.stringify(shading)})</script></body></html>`
  };
  if(check)assert.ok(pages.world.includes(trace));
  return {pages,compileMs,info:{source:digest(source),shader:digest(JSON.stringify(shading)),wasm:digest(c.wasm),
    world:digest(pages.world),babylon:digest(pages.babylon)}};
}
