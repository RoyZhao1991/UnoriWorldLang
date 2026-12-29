import {webProvider} from './tools.mjs';
// Structured walk over two declared font weights and all six labels, then
// interruption and restoration. No special itinerary exists in the runtime.
import {root,launch,page,environment,save,hash,observe} from './tools.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {inspectTransfers,recordHeap,afterRun} from './face-storage.mjs';

const words=['形','序','−12.50 °C','玻璃','HEAT 03','形态与秩序'];
const walk=(key,count)=>Array.from({length:count},()=>[key,'settle']).flat();
const actions=['stay',...walk('KeyD',5),'second',...walk('KeyA',5),'save',
  'KeyD','KeyD','KeyD','KeyD','KeyA','KeyA','first','KeyD','KeyD','KeyD',
  'second','KeyA','KeyA','KeyA','restore','first'];
const source=readFileSync(new URL('./scene.wl',import.meta.url),'utf8');
const {compile}=await import(pathToFileURL(join(root,'base/src/compile.mjs')));
const dir=join(root,'base/examples/form-order'),file=join(dir,'faces.wl');
writeFileSync(file,source);
const program=compile(file,{portable:true,assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]});
assert.deepEqual(program.diags.json(),[]);
const pages={},meta={source:hash(source),wasm:hash(program.wasm),files:{},actions,words,
  fonts:['B','C'].map(n=>hash(readFileSync(join(dir,'fonts/UnoriSans02-'+n+'.woff2'))))};
for(const id of ['base','next']){
  const {webPage}=await webProvider(id);
  const html=webPage(program),dest=join(root,id+'-faces.html');
  writeFileSync(dest,html);
  meta.files[id]=hash(html);pages[id]=pathToFileURL(dest).href+'?manual=1&quality=native';
}

async function execute(actions,words,images){
  const raf=()=>new Promise(r=>requestAnimationFrame(r));
  while(!window.wl?.ready)await raf();
  await document.fonts.ready;
  if(images)await Promise.all(document.querySelector('.intro').getAnimations().map(a=>a.finished));
  const {addresses,count,field}=wl.prog.meta.imprints[0],renderer=wl.renderer;
  const sha=async(name,n)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new Uint8Array(wl.prog.mem.buffer,addresses[name],16*n))),b=>b.toString(16).padStart(2,'0')).join('');
  let stamp=await raf(),ordinal=0,chapter='first';
  const times=[],rows=[],pending=[];
  const start=performance.now();
  for(const [index,action] of actions.entries()){
    const image=images&&(action==='stay'||action==='settle'||action==='restore'||
      action==='first'||action==='second'||index===23||index===27);
    const at=performance.now();
    if(action==='KeyD'||action==='KeyA'){
      const k=wl.prog.meta.keys[action];
      wl.push('key',k,1);wl.push('key',k,0);
      ordinal=(ordinal+(action==='KeyD'?1:-1)+words.length)%words.length;
    }else if(action!=='stay'&&action!=='settle'){
      const {generation,branch,revision}=wl.io.state(),jump=action==='first'||action==='second';
      const request={generation,branch,revision,id:'step-'+index,source:'user',expires:Date.now()+30000,
        action:jump?'jump':action,key:jump?action:'saved'};
      const r=wl.io.command(request);
      if(r.status!=='applied')throw Error(r.reason);
      if(jump)chapter=action;
      if(action==='restore'){ordinal=0;chapter='second';}
    }
    if(image)renderer.redraw();
    const ticks=action==='settle'?30:1;
    if(wl.step(ticks))throw Error('async simulation');
    const drawn=wl.frame(0);
    const time={submit:performance.now()-at};
    pending.push(renderer.device.queue.onSubmittedWorkDone().then(()=>time.done=performance.now()-at));
    const data=wl.io.imprint('letters'),state=wl.io.state();
    time.prepared=data.prefetched;time.cached=data.cacheHits;
    const run=document.querySelector('[data-id=reading] [data-run=caption]');
    const css=getComputedStyle(run);
    if(wl.lost||wl.trap||renderer.errors.length||data.status!==1||run.textContent!==words[ordinal]||
      state.chapter!==chapter||data.text!==words[ordinal]||state.outputs.option!==ordinal||
      css.fontFamily!=='"Unori Sans 02"'||css.fontWeight!==(chapter==='first'?'500':'550'))
      throw Error('state '+index+' '+chapter+' '+ordinal+' '+data.text+' '+state.chapter);
    if(action==='settle'&&data.progress!==1)throw Error('unfinished '+index);
    const row={chapter,ordinal,text:data.text,font:css.fontWeight,action,ticks,box:data.box,
      progress:data.progress,transitions:data.transitions,clusters:data.clusters,state:wl.hash(),draw:wl.stats()};
    if(images){
      const [points,profile,grid]=await Promise.all([sha('points',count),sha('profile',count),sha('field',field*field)]);
      Object.assign(row,{points,profile,grid});
      if(image){
        const {width,height}=document.querySelector('canvas');
        const result=await readOrbit(renderer.device,width,height);
        if(!result.coverage||orbitSamples!==4)throw Error('empty canvas');
        row.result={width,height,samples:orbitSamples,...result};
      }
    }
    rows.push(row);time.drawn=drawn;times.push(time);
    const next=await raf();
    time.interval=next-stamp;stamp=next;
  }
  await Promise.all(pending);
  return {start,end:performance.now(),rows,times,issues:wl.io.diagnose()};
}

const images=process.argv.includes('--images');
const storage=process.argv.includes('--storage');
assert.ok(!storage||!images);
const rounds=images?1:storage?2:4;
const data={meta,runs:[],images,rounds};
for(let round=0;round<rounds;round++)for(const width of round%2?[3840,1920]:[1920,3840]){
  const ids=round%2===Number(width===3840)?['base','next','blocked']:['blocked','next','base'];
  if(round>=2)ids[0]==='blocked'?ids.push(ids.shift()):ids.unshift(ids.pop());
  for(const mode of ids){
    const utc=new Date().toISOString(),before=performance.now();
    const b=await launch({width,height:width*9/16,developer:false});
    try{
      const launchMs=performance.now()-before;
      const hook=(mode==='blocked'?'window.Worker=undefined;':'')+(images?'('+observe+')();':'')+
        (storage?'('+inspectTransfers+')();':'')+
        'window.__varied=('+execute+')('+JSON.stringify(actions)+','+JSON.stringify(words)+','+images+');';
      const p=await page(b,pages[mode==='base'?'base':'next'],hook);
      const stop=storage&&recordHeap(p);
      let run,samples;
      try{run=await p.ev('__varied',90000);}
      finally{if(stop)samples=await stop();}
      const info=await environment(p,width),heap=await p.cdp('Runtime.getHeapUsage');
      if(storage)run.storage=await afterRun(p,samples);
      assert.deepEqual(p.errors(),[]);
      assert.deepEqual(run.issues,[]);
      const ref=data.runs.find(a=>a.width===width);
      if(ref)assert.deepEqual(run.rows,ref.rows);
      data.runs.push({round,width,mode,utc,launchMs,heap,info,...run});
      console.log(utc,width,mode,round,run.rows.length,run.rows.filter(r=>r.result).length,
        run.times.at(-1).cached,run.times.at(-1).prepared,Math.round(run.end-run.start));
    }finally{await b.close();}
  }
}
save(process.argv[2],data);
