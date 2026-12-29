import {webProvider} from './tools.mjs';
import {hooks as init,stages} from './face-trace.mjs';
const tracing=process.argv.includes('--trace');
import {root,launch,page,hash,save,observe} from './tools.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {compile}=await import(pathToFileURL(join(root,'base/src/compile.mjs')));
const scene=process.argv.includes('--scene');
const source=readFileSync(new URL(scene?'./scene.wl':'./faces.wl',import.meta.url),'utf8');
const dir=join(root,'base/examples/form-order'),file=join(dir,'faces.wl');
writeFileSync(file,source);
const c=compile(file,{portable:true,assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]});
assert.deepEqual(c.diags.json(),[]);
const compare=scene||process.argv.includes('--compare');
const report={utc:new Date().toISOString(),source:hash(source),wasm:hash(c.wasm),
  fonts:['B','C'].map(n=>hash(readFileSync(join(dir,'fonts/UnoriSans02-'+n+'.woff2')))),runs:[]};
const sequence=['stay','second','first','second','first','second','first','save','forward','second','first',
  'forward','second','first','restore','second','first','second','first','second','first'];
async function capture(action,index,image){
  const started=performance.now();
  const from=globalThis.__steps?.length;
  if(action==='forward'){
    const k=wl.prog.meta.keys.KeyD;
    wl.push('key',k,1);wl.push('key',k,0);
  }else if(action!=='stay'){
    const {generation,branch,revision}=wl.io.state(),jump=action==='first'||action==='second';
    const request={generation,branch,revision,id:'step-'+index,source:'user',expires:Date.now()+30000,
      action:jump?'jump':action,key:jump?action:'saved'};
    const r=wl.io.command(request);
    if(r.status!=='applied')throw Error(r.reason);
  }
  if(image)wl.renderer.redraw();
  wl.step(1);wl.frame(0);
  const ms=performance.now()-started;
  const trace=globalThis.__steps?.slice(from).map(([n,t,...a])=>[n,t-started,...a]);
  let result;
  if(image){
    const {width,height}=document.querySelector('canvas');
    const pixels=await readOrbit(wl.renderer.device,width,height);
    if(!(pixels.coverage>0)||wl.lost||wl.renderer.errors.length)throw Error('invalid image');
    result={...pixels,draw:wl.stats(),samples:orbitSamples,width,height};
  }
  const ink=wl.io.imprint('letters'),state=wl.io.state();
  const run=document.querySelector('[data-id=reading] [data-run=caption]');
  if(wl.trap||ink.status!==1||wl.io.diagnose().length||run.textContent!==ink.text)
    throw Error('font '+JSON.stringify({ink,issues:wl.io.diagnose(),trap:wl.trap}));
  const {addresses,count,field}=wl.prog.meta.imprints[0];
  const sha=async (name,n)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new Uint8Array(wl.prog.mem.buffer,addresses[name],16*n))),b=>b.toString(16).padStart(2,'0')).join('');
  const [points,profile,grid]=await Promise.all([sha('points',count),sha('profile',count),sha('field',field*field)]);
  const {fontFamily,fontWeight}=getComputedStyle(run);
  return {ms,trace,prefetched:ink.prefetched,cached:ink.cacheHits,row:{action,result,chapter:state.chapter,read:ink.reads,fontFamily,fontWeight,
    text:ink.text,ordinal:state.outputs.option,points,profile,grid,clusters:ink.clusters,box:ink.box,
    progress:ink.progress,transitions:ink.transitions,state:wl.hash()}};
}
for(const width of [1920,3840]){
  const b=await launch({width,height:width*9/16,developer:false});
  try{
    let reference;
    const ids=width===1920?['base','next']:['next','base'];
    if(compare)ids.push('blocked');
    for(const mode of ids){
      const id=mode==='blocked'?'next':mode;
      const {webPage}=await webProvider(id);
      const html=tracing?stages(webPage(c)):webPage(c),dest=join(root,id+'-faces.html');
      writeFileSync(dest,html);
      const hooks=(tracing?'('+init+')();':'')+(mode==='blocked'?'window.Worker=undefined;':'')+(scene?'('+observe+')()':'');
      const p=await page(b,pathToFileURL(dest).href+'?manual=1&quality=native',hooks);
      try{
        await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
        const rows=[],types=[];
        let rootNode,boot;
        if(compare){
          await p.cdp('DOM.enable');
          await p.cdp('CSS.enable');
          rootNode=(await p.cdp('DOM.getDocument')).root.nodeId;
          boot=await p.ev('({first:wl.navigationMs,load:wl.load,wasm:wl.prog.mem.buffer.byteLength,faces:Array.from(document.fonts,f=>[f.family,f.weight,f.status])})');
          await b.wait(220);
        }
        for(const [i,action] of sequence.entries()){
          const image=scene&&[0,1,2,8,9,11,14,20].includes(i);
          const item=await p.ev('('+capture+')('+JSON.stringify(action)+','+i+','+image+')');
          if(image)assert.deepEqual([item.row.result.width,item.row.result.height],[width,width*9/16]);
          const {chapter,fontWeight}=item.row;
          assert.equal(fontWeight,chapter==='first'?'500':'550');
          rows.push(item);
          if(compare&&[0,1,2,7,8,9,10,11,12,13,14,15].includes(i)){
            const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:rootNode,selector:'[data-id=reading] [data-run=caption]'});
            const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId});
            types.push({i,fonts});
          }
        }
        assert.deepEqual(p.errors(),[]);
        const frames=rows.map(r=>r.row);
        assert.notEqual(frames[0].grid,frames[1].grid);
        assert.equal(frames[0].grid,frames[2].grid);
        assert.equal(frames[0].grid,frames[14].grid);
        if(reference){
          const differences=frames.flatMap((f,i)=>Object.keys(f).filter(k=>JSON.stringify(f[k])!==JSON.stringify(reference[i][k])).map(k=>[width,mode,i,k]));
          if(differences.length)(report.differences??=[]).push(...differences);
        }
        reference??=frames;
        const extra=compare?{mode,types,boot,heap:await p.cdp('Runtime.getHeapUsage')}:{};
        report.runs.push({width,id,html:hash(html),rows,...extra});
        console.log(width,mode,rows.map(x=>Math.round(x.ms)),rows.at(-1).prefetched,rows.at(-1).cached);
      }finally{await p.close();}
    }
  }finally{await b.close();}
}
save(process.argv[2],report);
assert.deepEqual(report.differences??[],[]);
