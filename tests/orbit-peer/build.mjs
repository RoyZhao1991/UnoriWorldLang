import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {observe,resources} from './observe.mjs';
import {babylon} from './babylon.mjs';

export const entry=join(ROOT,'examples/orbital/main.wl');
const shading=readFileSync(new URL('./gallery.wgsl',import.meta.url),'utf8');
export const source=readFileSync(entry,'utf8');
export function makePages(w,check=false,options={}){
  const h=w*9/16;
  const start=performance.now();
  const c=compile(entry,{portable:true,verify:validate,...options});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const page=webPage(c,undefined,{deferSky:false});
  const compileMs=performance.now()-start;
  const trace=check?`<script>(${resources})(); (${observe})();</script>`:'';
  const pages={
    world:page.replace('<head>','<head>'+trace),
    babylon:`<!doctype html><html><head>${trace}<style>body{margin:0}canvas{display:block}</style></head>
<body><canvas width="${w}" height="${h}"></canvas>
<script type="module">window.start=()=> (${babylon})(${w},${h},${JSON.stringify(shading)})</script></body></html>`
  };
  if(check)assert.ok(pages.world.includes(trace));
  return {pages,compileMs,info:{source:digest(source),shader:digest(shading),wasm:digest(c.wasm),
    world:digest(pages.world),babylon:digest(pages.babylon)}};
}

export const keys=['','ArrowRight','KeyT','KeyL','KeyR','','','ArrowLeft','KeyL','KeyT','','','','','',''];
export function controls(){
  let t=0,y=0,z=Math.fround(.48),l=1,r=1,live=true;
  return function tick(k){
    if(k==='KeyR')r=-r;
    if(k==='Space')live=!live;
    if(k==='KeyT')z=Math.fround(Math.fround(1.42)-z);
    if(k==='KeyL')l=Math.fround(1.25-l);
    if(k==='ArrowLeft')y-=.25;
    if(k==='ArrowRight')y+=.25;
    if(live)t=Math.fround(t+r*Math.fround(1/60));
    return [t,y,z,l,+live,r];
  };
}
function world(){
  const device=wl.renderer.device;
  const draw=k=>{
    if(k){
      const n=wl.prog.meta.keys[k];
      wl.push('key',n,1);wl.push('key',n,0);
    }
    if(wl.step(1)||!wl.frame(0))throw Error('world draw failed');
  };
  const state=()=>['phase','yawAngle','swing','lamp','live','speed'].map(k=>wl.state('main.'+k));
  return {device,draw,state};
}
export async function ready(id,p,w,start){
  if(id==='world'){
    await p.ready(60000);
    await p.ev(`(async()=>{globalThis.app=(${world})();
      wl.frame(0);wl.frame(0); await app.device.queue.onSubmittedWorkDone();return true})()`,60000);
  }else{
    assert.ok(await p.until('!!window.start'));
    await p.ev(`start().then(obj=>{
      const tick=(${controls})(),run=obj.draw;
      let state;obj.draw=key=>run(state=tick(key));obj.state=()=>state;
      globalThis.app=obj;return true;})`,90000);
  }
  const boot=performance.now()-start;
  const device=await p.ev(`(async()=>{
    const canvas=document.querySelector('canvas'),cfg=canvas.getContext('webgpu').getConfiguration();
    const {vendor,architecture,isFallbackAdapter}=app.device.adapterInfo;
    return {vendor,architecture,isFallbackAdapter,width:canvas.width,height:canvas.height,format:cfg.format,
      agent:navigator.userAgent,packed:app.device.features.has('rg11b10ufloat-renderable')};
  })()`);
  assert.deepEqual([device.width,device.height,device.isFallbackAdapter,device.packed],[w,w*9/16,false,true]);
  return {boot,device};
}
export async function capture(p,w,key){
  return p.ev(`(async()=>{app.draw(${JSON.stringify(key)});
    const shot=await readOrbit(app.device,${w},${w*9/16},app.hdr);
    return {...shot,state:app.state()};})()`,90000);
}
