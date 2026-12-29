import {webProvider} from './tools.mjs';
import {root,launch,page,environment,save,hash} from './tools.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const activity=()=>{
  const rows=execFileSync('ps',['-A','-o','pcpu=,comm='],{encoding:'utf8'}).trim().split('\n')
    .map(line=>line.trim().match(/^([0-9.]+) (.+)$/)).filter(Boolean);
  const cpu=rows.filter(r=>+r[1]>=5).map(r=>({pct:+r[1],process:/\bnode\b/.test(r[2])?'node':/WindowServer/.test(r[2])?'WindowServer':/Google Chrome/.test(r[2])?'Chrome':'other'}))
    .sort((a,b)=>b.pct-a.pct);
  return {utc:new Date().toISOString(),cpu};
};
const {compile}=await import(pathToFileURL(join(root,'base/src/compile.mjs')));
const dir=join(root,'base/examples/form-order'),src=readFileSync(new URL('./scene.wl',import.meta.url),'utf8'),file=join(dir,'faces.wl');
writeFileSync(file,src);
const c=compile(file,{portable:true,assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]});
assert.deepEqual(c.diags.json(),[]);
const pages={},meta={source:hash(src),wasm:hash(c.wasm),files:{},
  fonts:['B','C'].map(n=>hash(readFileSync(join(dir,'fonts/UnoriSans02-'+n+'.woff2'))))};
for(const id of ['base','next']){
  const {webPage}=await webProvider(id);
  const html=webPage(c),dest=join(root,id+'-faces.html');
  writeFileSync(dest,html);
  meta.files[id]=hash(html);
  pages[id]=pathToFileURL(dest).href+'?manual=1&quality=native';
}

async function execute(idle,depth){
  const seq=['stay','second','first','second','first','second','first','save','forward','second','first',
    'forward','second','first','restore','second','first','second','first','second','first'];
  if(depth!==null){
    seq.length=depth+1;
    seq.push('save','forward');
  }
  const raf=()=>new Promise(r=>requestAnimationFrame(r));
  while(!window.wl?.ready)await raf();
  await document.fonts.ready;
  if(idle){
    await Promise.all(document.querySelector('.intro').getAnimations().map(a=>a.finished));
    await new Promise(r=>setTimeout(r,idle));
  }
  const start=performance.now(),times=[],state=[],pending=[];
  let stamp=await raf();
  for(const [index,action] of seq.entries()){
    const t=performance.now();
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
    if(wl.step(1))throw Error('async simulation');
    const drawn=wl.frame(0);
    const row={submit:performance.now()-t};
    pending.push(wl.renderer.device.queue.onSubmittedWorkDone().then(()=>row.done=performance.now()-t));
    const ink=wl.io.imprint('letters'),{chapter,outputs}=wl.io.state();
    if(wl.trap||wl.lost||wl.renderer.errors.length||ink.status!==1)throw Error('invalid frame '+index);
    row.prepared=ink.prefetched;row.cached=ink.cacheHits;
    times.push(row);
    state.push({action,chapter,outputs,text:ink.text,progress:ink.progress,transitions:ink.transitions,
      clusters:ink.clusters,box:ink.box,state:wl.hash(),drawn,draw:wl.stats()});
    const next=await raf();
    row.interval=next-stamp;stamp=next;
  }
  await Promise.all(pending);
  return {start,end:performance.now(),times,state};
}

const runs=[],rounds=Number(process.env.WL_ROUNDS??4),idle=Number(process.env.WL_IDLE??220);
const depths=process.argv.includes('--depth')?[0,1,2,6]:[null];
const balanced=depths.length>1||process.argv.includes('--balanced');
for(let round=0;round<rounds;round++)for(const depth of round%2?depths.slice().reverse():depths)for(const width of round%2?[3840,1920]:[1920,3840]){
  const modes=round%2===Number(width===3840)?['base','next','blocked']:['blocked','next','base'];
  if(round>=2){
    if(balanced&&modes[0]==='blocked')modes.push(modes.shift());
    else modes.unshift(modes.pop());
  }
  for(const mode of modes){
    const before=activity(),start=performance.now();
    const b=await launch({width,height:width*9/16,developer:false});
    try{
      const launchMs=performance.now()-start;
      const p=await page(b,pages[mode==='base'?'base':'next'],(mode==='blocked'?'window.Worker=undefined;':'')+
        'window.__time=(' +execute+')('+idle+','+depth+');');
      const data=await p.ev('__time',45000);
      const heap=await p.cdp('Runtime.getHeapUsage'),info=await environment(p,width);
      assert.deepEqual(p.errors(),[]);
      const ref=runs.find(x=>x.width===width&&x.depth===depth);
      if(ref)assert.deepEqual(data.state,ref.state);
      runs.push({round,depth,width,mode,before,launchMs,info,heap,after:activity(),...data});
      console.log(before.utc,round,width,mode,Math.round(info.navigationMs),depth,...((depth===null?[1,8,11]:[depth+2]).map(i=>+data.times[i].submit.toFixed(1))),
        Math.round(data.end-data.start),data.times.at(-1).cached,data.times.at(-1).prepared);
    }finally{await b.close();}
  }
}
save(process.argv[2],{rounds,idle,balanced,meta,runs});
