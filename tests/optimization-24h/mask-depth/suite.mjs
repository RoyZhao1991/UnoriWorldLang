import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {record} from './record.mjs';
import {programs} from './cases.mjs';

export async function collect(mode,engine,host,release) {
  const buildIdentity=mode==='release'?null:(await import(new URL('src/build-identity.mjs',engine))).buildIdentity;
  const {compile,defaultRead}=await import(new URL('src/compile.mjs',engine));
  const {webPage}=await import(new URL('src/web.mjs',host));
  const rows=[];
  for(const [key,text] of Object.entries(programs)){
    const path=fileURLToPath(new URL(key+'.wl',import.meta.url));
    const c=compile(path,{release,portable:true,readFile:p=>p===path?text:defaultRead(p)});
    const {cells,...motion}=c.maskPlans?.[0]??{};
    assert.equal(c.meta.motion.coverage,undefined);
    assert.equal(c.meta.motion.cells?.coverage,undefined);
    const info={mode,release,key,plan:c.maskPlans?.[0]?motion:undefined,cells,
      wasm:createHash('sha256').update(c.wasm).digest('hex'),build:buildIdentity?.(c.wasm,c.inversePrograms),
      masked:c.meta.materials.some(m=>m.mask),shader:createHash('sha256').update(new Uint8Array(WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.wgsl')[0])).digest('hex')};
    if(key==='pattern'&&release){rows.push(info);continue;}
    const page=await record(webPage(c),{release});
    const read=record=>{
      const list=record?.marks;
      if(!list)return null;
      const first=list.find(m=>m.targets?.[0]);
      const ops=list.flatMap(m=>m.calls);
      const z=!!first?.targets[1],half=ops.includes('half_fs'),blur=ops.includes('blur_fs');
      const nShadow=list.filter(m=>!m.targets.length).length;
      return [+z,+half,+blur,nShadow];
    };
    info.passes=[read(page.archive[0])];
    for(const [i,[coverage,lightness]] of [[0,.7],[.5,.7],[1,.7],[1,.6]].entries()){
      if(key==='pattern'&&i===0)page.context.wl.textures.update('pores',new Uint8Array(4*4*4).fill(255));
      const rec=await page.visit({coverage,lightness});
      info.passes.push(read(rec.at(-1)));
    }
    rows.push(info);
  }
  return rows;
}
