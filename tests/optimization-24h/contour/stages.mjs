// Isolated timing probes. The official arm never receives these markers.
import {root,page,launch,save,hash,environment} from '../glyph/tools.mjs';
import {hooks,stages} from '../glyph/face-trace.mjs';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const out=process.argv[2];
const transit=process.argv.includes('--transit');
assert.ok(out);
function tracePage(live){
  let html=stages(live);
  const mark=(point,name,after=false)=>{
    assert.equal(html.split(point).length,2,point);
    const call='globalThis.__inkStep("'+name+'");';
    html=html.replace(point,()=>after?point+call:call+point);
  };
  mark('const morph=prog.sections.detail?.request();','viewed');
  mark('return !!drawn;','rendered');
  mark('const area=stage.getBoundingClientRect();','laidOut');
  mark('return view(alpha,w,h);','bound');
  mark('if(hit&&identicalMask(hit.out.alpha,mask)){','cacheTest');
  mark('worker.postMessage(job,[job.mask.buffer]);','send');
  mark('worker.onmessage=e=>{','arrive',true);
  mark('worker=new host.Worker(url);','worker');
  mark('wl.ready = true;','ready',true);
  if(transit){
    // Cross-context wall stamps only on the diagnostic pages. Do not send
    // extra messages, change message order or retain source text or pixels.
    function insert(point,value){
      assert.equal(html.split(point).length,2,point);
      html=html.replace(point,()=>value);
    }
    const begin='self.onmessage=({data})=>{';
    insert(begin,`const launch=performance.now();
      ${begin}
      const steps=[['launch',launch]];
      globalThis.__inkStep=(k,...rest)=>steps.push([k,performance.now(),...rest]);
      __inkStep('receive');`);
    insert('const field=new Float32Array(4*side*side);',
      "__inkStep('allocate');const field=new Float32Array(4*side*side);");
    insert('self.postMessage({key,out,field},transfer);',
      "__inkStep('reply');self.postMessage({key,out,field,steps,origin:performance.timeOrigin},transfer);");
    const host='worker.onmessage=e=>{globalThis.__inkStep("arrive");';
    insert(host,host+"if(e.data)globalThis.__inkStep('package',e.data.origin-performance.timeOrigin,e.data.steps);");
  }
  return html;
}
async function sequence(idle){
  const raf=()=>new Promise(r=>requestAnimationFrame(r));
  while(!globalThis.wl?.ready)await raf();
  await document.fonts.ready;
  if(idle){
    await Promise.all(document.querySelector('.intro').getAnimations().map(a=>a.finished));
    await new Promise(r=>setTimeout(r,idle));
  }
  const states=[],started=[],finish=[];
  await raf();
  for(const [i,action] of ['stay','second','first','change'].entries()){
    __inkStep(action);
    if(i===3){
      const k=wl.prog.meta.keys.KeyD;
      wl.push('key',k,1);wl.push('key',k,0);
    }else if(i>0){
      const {generation,branch,revision}=wl.io.state();
      const result=wl.io.command({generation,branch,revision,id:'step-'+i,source:'user',
        expires:Date.now()+30000,action:'jump',key:action});
      if(result.status!=='applied')throw Error(result.reason);
    }
    __inkStep('commanded');
    if(wl.step(1))throw Error('async simulation');
    __inkStep('step');
    const drawn=wl.frame(0);
    __inkStep('submitted');
    finish.push(wl.renderer.device.queue.onSubmittedWorkDone().then(()=>__inkStep('done',i)));
    const ink=wl.io.imprint('letters');
    if(wl.trap||wl.lost||wl.renderer.errors.length||ink.status!==1||drawn!==(i>0))throw Error('frame '+i);
    states.push({drawn,chapter:wl.io.state().chapter,text:ink.text,box:ink.box,progress:ink.progress,transitions:ink.transitions,
      clusters:ink.clusters,read:ink.reads,state:wl.hash(),draw:wl.stats()});
    started.push([ink.prefetched,ink.cacheHits]);
    await raf();
  }
  await Promise.all(finish);
  return {events:__steps,states,started};
}
const pages={},runs=[];
const rounds=Number(process.env.WL_ROUNDS??3);
for(const width of [1920,3840])for(let i=0;i<rounds;i++)for(const idle of i%2?[220,0]:[0,220]){
  for(const mode of (i+Number(idle===0)+Number(width===3840))%2?['next','base']:['base','next']){
    const live=readFileSync(join(root,mode+'-faces.html'),'utf8'),html=tracePage(live);
    const dest=join(root,'probe-'+process.pid+'.html');
    pages[mode]={sha:hash(live),traced:hash(html)};
    const browser=await launch({width,height:width*9/16,developer:false});
    let made=false;
    try{
      writeFileSync(dest,html,{flag:'wx'});made=true;
      const p=await page(browser,pathToFileURL(dest).href+'?manual=1&quality=native',
        '('+hooks+')();globalThis.observation=('+sequence+')('+idle+');');
      const data=await p.ev('observation',45000),info=await environment(p,width);
      assert.deepEqual(p.errors(),[]);
      const previous=runs.find(r=>r.width===width);
      if(previous)assert.deepEqual(data.states,previous.states);
      const {events}=data;
      const start=events.findIndex(([k])=>k==='second'),end=events.findIndex(([k])=>k==='first');
      assert.ok(start>0&&end>start);
      const interval=events.slice(start,end).map(([k,t])=>[k,+(t-events[start][1]).toFixed(2)]);
      console.log(width,mode,idle,i,data.started[1],interval.map(([k,t])=>k+'='+t).join(' '));
      runs.push({width,mode,idle,i,info,...data});
    }finally{await browser.close();if(made)unlinkSync(dest);}
  }
}
save(out,{rounds,pages,runs,...(transit&&{transit:true})});
