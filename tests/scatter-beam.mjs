import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compileBounded as compile} from './mirror-archive.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {launch} from './browser.mjs';
import {replaceShader} from './mirror-archive.mjs';

export const digest=data=>createHash('sha256').update(data).digest('hex');
export function beamPages(edit=s=>s,file='acceptance/07/mirror-scatter.wl'){
  const path=join(ROOT,file),source=edit(readFileSync(path,'utf8'));
  const start=performance.now();
  const c=compile(path,{portable:true,verify:validate,readFile:overlay({[path]:source})});
  const compileMs=performance.now()-start;
  assert.ok(c.proof.ok&&c.meta.cinema.rayScatterSteps>0);
  // Rebuild the historical clear-only pass and its two predecessors
  // inside world.meta. All executable Wasm sections are left untouched.
  const fast=replaceShader(c,s=>{
    const start=s.indexOf('// The triangle containing the lamp');
    const end=s.indexOf('fn rayBeam(',start);
    assert.ok(start>=0&&end>start);
    const clear=readFileSync(join(ROOT,'tests/fixtures/scatter-clear.wgsl'),'utf8');
    return (s.slice(0,start)+clear+s.slice(end))
      .replace('blockers:vec2u,loss:vec3f','clearBeam:bool,loss:vec3f')
      .replace(/if\(blockers\.y!=0u[\s\S]*?\n  \}\n  return lamp\.c/,'if(!clearBeam){visible=rayTransmission(x,l,dist);}\n  return lamp.c')
      .replace(/    \}else if\(det==0\.[\s\S]*?(?=    \}else if\(a<0\.&&det<)/,'')
      .replace('let blockers=rayCandidates(','let clearBeam=rayClearBeam(')
      .replace(',blockers,medium.loss',',clearBeam,medium.loss')
      .replace(',vec2u(0u,1u),medium.loss',',false,medium.loss');
  });
  const focused=replaceShader(fast,s=>{
    const start=s.indexOf('// The triangle containing the lamp');
    const end=s.indexOf('fn rayBeam(',start);
    assert.ok(start>=0&&end>start);
    return (s.slice(0,start)+s.slice(end))
      .replace(',clearBeam:bool,loss:vec3f','')
      .replace('var visible=exp(-loss*dist);\n  if(!clearBeam){visible=rayTransmission(x,l,dist);}','let visible=rayTransmission(x,l,dist);')
      .replace('      let clearBeam=rayClearBeam(x0,d,interval,dt,lamps.items[i].p.xyz);\n','')
      .replace(',clearBeam,medium.loss','')
      .replace(',false,medium.loss','');
  });
  const replace=(from,to)=>replaceShader(focused,s=>{
    assert.equal(s.split(from).length,2);
    return s.replace(from,to);
  });
  // One reference samples the entire view interval. A second uses the
  // exact same lit chord as production and explicitly visits the unlit
  // region on disjoint rays. Only the latter is an exact-image A/B.
  const line='let interval=rayLampRange(x0,d,span,i);';
  const uniform=replace(line,'let interval=vec2f(0.,span);');
  const checked=replace(line,`let chord=rayLampRange(x0,d,span,i);
      let interval=select(vec2f(0.,span),chord,chord.y>chord.x);`);
  const programs={uniform,checked,focused,fast,bounded:c};
  const pages=Object.fromEntries(Object.entries(programs).map(([k,p])=>[k,webPage(p)]));
  const builds=Object.fromEntries(Object.entries(programs).map(([k,p])=>[k,
    {wasm:digest(p.wasm),page:digest(pages[k]),bytes:p.wasm.byteLength}]));
  return {pages,compileMs,info:{file,source:digest(source),steps:c.meta.cinema.rayScatterSteps,builds}};
}
export async function openPages(width,pages,fn){
  const dir=mkdtempSync(join(tmpdir(),'wl-shafts-')),height=width*9/16;
  const browser=await launch({width,height,developer:false});
  try{
    for(const [key,html] of Object.entries(pages))writeFileSync(join(dir,key+'.html'),html);
    await fn(async(key,visit)=>{
      const url=pathToFileURL(join(dir,key+'.html')).href;
      const p=await browser.page(url+'?manual=1&quality=native&size='+width+'x'+height);
      try{
        await p.ready(45000);await p.settle();
        const value=await visit(p);
        assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
        assert.deepEqual(p.errors(),[]);
        return value;
      }finally{await p.close();}
    });
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
}
