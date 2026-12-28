// Compare the same WL light table and per-source response, changing
// only the summary of empty 32-bit words. Both keep all fine masks.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,mem,src} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {stats,replay} from './beam-cost.mjs';
import {replaceShader} from './mirror-archive.mjs';

import {releaseShader} from '../src/release.mjs';

// This one-slab fixture predates the contact handler for adjoining panes.
// Rebuild that exact historical shader for both versions of the light loop.
export function beforeContact(c){
  assert.ok(c.meta.rayLightWords&&c.meta.rayMedia);
  return replaceShader(c,s=>s
    .replace('var h=rayHitSegment(p,d,1e12','let h=rayHitSegment(p,d,1e12')
    .replace(/var joining=false;\n\s*if\(atExit\)\{[\s\S]*?\n *\}\n */,'')
    .replace('if(exiting||joining)','if(exiting)')
    .replace('if(!joining){continue;}h.w=0.;','continue;')
    .replace('if(h.w<=0.0&&!joining)','if(h.w<=0.0)'));
}

// Reconstruct only the previously shipped loop in the archived WGSL.
// Keep the current source, other shader functions and all executable
// Wasm sections. The historical page digests must still match.
export function priorParticle(c){
  const loop=`  let count=u32(Q.flags.z);
  let words=(count+31u)/32u;
  var cells=vec3u(0u);
  if(count>32u){
    let pos=(x-extra.origin.xyz)*extra.scale.xyz;
    cells=(vec3u(clamp(pos,vec3f(0.),vec3f(31.)))+vec3u(0u,32u,64u))*words;
  }
  var pending=0u;
  for(var w=0u;w<words;w++){
    if(words>8u){
      let next=rayWord(cells,words,w,&pending);
      w=next&0x7fffffffu;
      if((next&0x80000000u)!=0u){continue;}
    }
    var mask=0xffffffffu>>(32u-min(32u,count-w*32u));
    if(count>32u){mask=extra.bits[cells.x+w]&extra.bits[cells.y+w]&extra.bits[cells.z+w];}
    while(mask!=0u){
      let i=w*32u+firstTrailingBit(mask);
      mask=mask&(mask-1u);
      light+=moteLamp(extra.items[i],32u,x,d,k,Q.light.z);
    }
  }
`;
  return replaceShader(c,s=>{
    const entry=s.indexOf('fn rayParticle(');
    const start=s.indexOf(c.release?'let count=u32(Q.flags.z);':'  let count=u32(Q.flags.z);',entry);
    const end=s.indexOf(c.release?'return s.glow_+s.albedo_*light;':'  return s.glow_+s.albedo_*light;',start);
    assert.ok(entry>=0&&start>entry&&end>start&&s.slice(start,end).includes('if(words<=8u)'));
    return s.slice(0,start)+(c.release?releaseShader(loop):loop)+s.slice(end);
  });
}

export function wordBuild(mode,split=false){
  let source=readFileSync(join(ROOT,'acceptance/07/mirror-particle-table.wl'),'utf8');
  assert.ok(['sparse','busy','near'].includes(mode));
  if(mode==='busy'){
    // 512 nearby emitters. Many overlap, including off-axis sources.
    source=source.replace('count:i32=4096','count:i32=512')
      .replace('vec4(-8.0+f32(i%32)*0.5,8.0,4.0,0.2)',
        'vec4(-3.875+f32(i%32)*0.25,-1.875+f32((i/32)%16)*0.25,5.0,1.3)')
      .replace('table[2*i+1]=vec4(1.0)','table[2*i+1]=vec4(0.04)');
  }
  if(mode==='near')source=source.replace('count:i32=4096','count:i32=64');
  const start=performance.now();
  const proposed=beforeContact(compile(mem,{...src(source),portable:true,verify:validate}));
  const compileMs=performance.now()-start;
  assert.ok(proposed.proof.ok&&proposed.meta.rayLightWords);
  const indexed=priorParticle(proposed);
  if(split){
    const pages={indexed:webPage(indexed),proposed:webPage(proposed)};
    const info={source:digest(source),proposed:digest(pages.proposed),indexed:digest(pages.indexed)};
    return {pages,info,compileMs};
  }
  const flat=replaceShader(indexed,s=>s
    .replace('var pending=0u;\n  for(var w=','for(var w=')
    .replace(/    if\(words>8u\)\{\n      let next=rayWord\([\s\S]*?\n    \}\n    var mask=/,'    var mask='));
  delete flat.meta.rayLightWords;
  const pages={flat:webPage(flat),indexed:webPage(indexed)};
  assert.ok(!flat.meta.rayShader.includes('rayWord(')&&!pages.flat.includes('fn rayWord('));
  assert.ok(indexed.meta.rayShader.includes('rayWord(')&&pages.indexed.includes('fn rayWord('));
  const info={source:digest(source),flat:digest(pages.flat),indexed:digest(pages.indexed)};
  return {pages,compileMs,info};
}

export function schedule(mode,height,round,split=false){
  const variant=split?'proposed':'flat';
  const [a,b]=round===1?[variant,'indexed']:['indexed',variant];
  assert.ok([180,720,1080,2160].includes(height)&&[1,2].includes(round));
  return {mode,height,width:height*16/9,round,order:[a,b,b,a],warmup:8,frames:32};
}

async function batch({width,height,mode,warmup,frames},n){
  const q=wl.renderer.device.queue,rows=[],c=wl.world.cinema.stats;
  const start=c.frames;
  await q.onSubmittedWorkDone();
  for(let i=-warmup;i<frames;i+=n){
    const t=performance.now();
    for(let j=0;j<n;j++){
      await wl.step(1);
      wl.renderer.redraw();
      if(!wl.frame(0))throw Error('draw');
    }
    const sent=performance.now();
    await q.onSubmittedWorkDone();
    if(i>=0)rows.push([sent-t,performance.now()-t]);
  }
  const canvas=document.querySelector('canvas'),m=wl.world.metrics();
  if(canvas.width!==width||canvas.height!==height||wl.renderScale!==1||
    wl.trap||wl.lost||wl.renderer.errors.length||c.frames-start!==warmup+frames)throw Error('invalid frames');
  return {n,rows,adapter:m.adapter,browser:navigator.userAgent,bytes:m.gpuKnownBytes,wasm:m.wasmBytes,
    firstFrameMs:wl.firstFrameMs,lights:c.extraLights,faces:c.rayTriangles,uploads:c.lightUploads,
    builds:c.rayLightBins??0,downloaded:wl.world.compute.stats.downloaded};
}

export async function measure(config){
  const {pages,info,compileMs}=wordBuild(config.mode,config.order.includes('proposed'));
  const runs=[],{width,height}=config;
  await openPages(width,pages,async open=>{
    for(const [i,key] of config.order.entries()){
      const run=await open(key,async p=>{
        const shots=[],groups=[];
        for(const n of i%2?[8,1]:[1,8]){
          groups.push(await p.ev('('+batch+')('+JSON.stringify(config)+','+n+')',150000));
        }
        for(const code of ['','Space','ArrowLeft']){
          if(code){await p.key(code,true);await p.key(code,false);}
          shots.push(await p.ev('('+replay+')(1,'+width+','+height+')',60000));
        }
        return {key,groups,shots};
      });
      console.error(key,run.shots.map(x=>x.hdr.slice(0,6)),stats(run.groups.find(g=>g.n===1).rows.map(r=>r[1])).median);
      runs.push(run);
    }
  });
  return {config,info,compileMs,runs};
}

export function wordSummary(reports){
  const {runs:[first],info,config:c}=reports[0],result={};
  const split=c.order.includes('proposed');
  const lights={sparse:4096,near:64,busy:512}[c.mode];
  assert.equal(first.shots.length,3);
  for(const field of ['rgba','hdr']){
    for(const shot of first.shots)assert.match(shot[field],/^[a-f0-9]{64}$/);
    assert.equal(new Set(first.shots.map(s=>s[field])).size,3);
  }
  for(const r of reports){
    assert.deepEqual(r.config,schedule(c.mode,c.height,r.config.round,split));
    assert.deepEqual(r.info,info);
    assert.ok(r.compileMs>0);
    assert.deepEqual(r.runs.map(x=>x.key),r.config.order);
    for(const [i,{groups,shots}] of r.runs.entries()){
      assert.deepEqual(shots,first.shots);
      assert.deepEqual(groups.map(g=>g.n),i%2?[8,1]:[1,8]);
      for(const g of groups){
        for(const k of ['browser','adapter','wasm'])assert.deepEqual(g[k],first.groups[0][k]);
        assert.ok(!g.adapter.fallback&&g.firstFrameMs>0);
        assert.deepEqual([g.lights,g.uploads,g.builds,g.faces,g.downloaded],[lights,1,1,4,0]);
        assert.equal(g.rows.length*g.n,c.frames);
        for(const [a,b] of g.rows)assert.ok(a>=0&&b>=a&&b>0);
      }
    }
  }
  for(const k of [split?'proposed':'flat','indexed']){
    const gs=reports.flatMap(r=>r.runs.filter(x=>x.key===k).flatMap(x=>x.groups));
    const rows=n=>gs.filter(g=>g.n===n).flatMap(g=>g.rows);
    const one=rows(1),batch=rows(8),bytes=gs[0].bytes;
    for(const group of gs)assert.equal(group.bytes,bytes);
    result[k]={bytes,wasm:gs[0].wasm,first:stats(gs.filter(g=>g.n===1).map(g=>g.firstFrameMs)),
      submit:stats(one.map(r=>r[0])),latency:stats(one.map(r=>r[1])),
      overBudget:one.filter(r=>r[1]>1000/60).length,
      batch:stats(batch.map(r=>r[1]/8)),fps:8000*batch.length/batch.reduce((a,b)=>a+b[1],0)};
  }
  if(split)assert.equal(result.indexed.bytes,result.proposed.bytes);
  else assert.equal(result.indexed.bytes-result.flat.bytes,1536);
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=await measure(schedule(process.argv[2],+process.argv[3],+process.argv[4],process.argv[5]==='split'));
  console.log(JSON.stringify(data,null,2));
  wordSummary([data]);
}
