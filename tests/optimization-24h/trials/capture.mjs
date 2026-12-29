// WebGPU validation only. Do not derive timings from these readback pages.
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {writeFileSync,mkdirSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {session} from '../../industry-orbit/build.mjs';
import {names} from '../../orbit-edit/common.mjs';
import {pages} from '../../orbit-edit/package.mjs';
import {observe} from '../../orbit-peer/observe.mjs';
import {logs,source,manifest} from './records.mjs';
import {frozen} from './frozen.mjs';
import {drafts,fields,sha} from './replay.mjs';
import {schedule,sizes} from './oracle.mjs';

function watch(){
  globalThis.trialErrors=[];
  const request=GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice=async function(...args){
    const device=await request.apply(this,args);
    device.addEventListener('uncapturederror',event=>trialErrors.push(event.error.message));
    const {vendor,architecture,device:name,description,isFallbackAdapter}=this.info;
    globalThis.adapterInfo={vendor,architecture,name,description,isFallbackAdapter};
    return device;
  };
  addEventListener('unhandledrejection',e=>trialErrors.push(String(e.reason)));
  addEventListener('error',e=>trialErrors.push(e.message));
}
function frame({id,world,key,base,fields}){
  const all=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const rect=({x,y,width,height})=>[x,y,width,height];
  const box=n=>rect(n.getBoundingClientRect());
  const read=n=>wl.state('main.'+n);
  const measureText=()=>{
    const runs=[];
    for(const node of all(world?'#hud text':'aside')){
      const walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
      while(walk.nextNode()){
        const t=walk.currentNode;
        if(!t.textContent.trim())continue;
        const range=document.createRange();
        range.selectNodeContents(t);
        const el=t.parentElement,style=getComputedStyle(el);
        const scale=el.getScreenCTM?Math.abs(el.getScreenCTM().d):1;
        const visible=style.visibility==='visible'&&style.display!=='none'&&Number(style.opacity)>0;
        runs.push({s:t.textContent.trim(),size:parseFloat(style.fontSize)*scale,visible,
          boxes:Array.from(range.getClientRects(),rect).filter(b=>b[2]>0)});
      }
    }
    return runs;
  };
  let prevented=false;
  if(key)for(const type of ['keydown','keyup']){
    const e=new KeyboardEvent(type,{code:key,bubbles:true,cancelable:true});
    document.body.dispatchEvent(e);
    if(type==='keydown')prevented=e.defaultPrevented;
  }
  if(world){
    wl.renderer.redraw();
    if(wl.step(1)||!wl.frame(0))throw Error('WorldLang draw');
  }else start.step();
  const app=world?wl.renderer:start.app;
  const state=world?base.map(read):[...app.pose.slice(0,8),...app.motion.slice(0,5)];
  const extra=world?fields.map(read):trialExtra();
  const canvas=document.querySelector('canvas'),width=canvas.width,height=canvas.height;
  const rects=all('#hud rect').map(n=>[...box(n),getComputedStyle(n).fill]);
  const data={state,extra,prevented,width,height,viewport:[innerWidth,innerHeight,devicePixelRatio],canvas:box(canvas),
    scroll:[scrollX,scrollY],samples:globalThis.orbitSamples,runs:measureText(),panels:world?rects:all('aside,.help').map(box)};
  if(id==='01'&&!world){
    const bar=document.querySelector('#alarm div'),fill=bar.querySelector('b'),mark=bar.querySelector('i');
    data.gauge=[box(bar),box(fill),box(mark),getComputedStyle(fill).backgroundColor];
  }
  if(id==='04'){
    const line=n=>['x1','y1','x2','y2'].map(k=>Number(n.getAttribute(k)));
    data.chart=world?{lines:all('#hud line').map(line),point:rects.find(r=>r[2]===8&&r[3]===8)??null}:
      {points:Array.from(document.querySelector('polyline').points,p=>[p.x,p.y]),
       point:['cx','cy','r'].map(k=>Number(document.querySelector('circle').getAttribute(k))),axis:document.querySelector('path').getAttribute('d')};
  }
  // The resolved radiance and canvas must be copied before this turn yields.
  return readOrbit(app.device,width,height,world?undefined:app.hdr).then(image=>({
    ...data,...image,errors:[...trialErrors,...(globalThis.errs??[])]
  }));
}

function hook(index,id){
  const insert='globalThis.start={app,step}';
  const get={
    '01':'[app.motion[0]-app.pose[0],peak,limit,+over,count]',
    '03':'[app.pose[8]]',
    '04':'[[...samples],runningSteps]',
    '05':'[+(app.pose[8]!==0),app.pose[8],app.motion[5]]'
  }[id]??'[]';
  assert.equal(index.split(insert).length,2);
  return index.replace(insert,'globalThis.trialExtra=()=>'+get+';\n'+insert);
}

export async function record(draft,engine,base,limit,{extraFields,keys,resize=sizes}={}){
  const {id,side,files,...meta}=draft,world=side==='world';
  const startedUTC=new Date().toISOString();
  const result={id,side,...meta,base:manifest.base,startedUTC,frames:[]};
  let page;
  if(world){
    result.diagnostics=engine.check(files['main.wl']);
    if(result.diagnostics.some(d=>d.code.startsWith('E')))return result;
    page=engine.webPage(engine.build(files['main.wl']));
  }else{
    page=pages(null,{world:()=>base,source:n=>n==='index.html'?hook(files[n],id):files[n]}).three;
  }
  const script='<script>('+watch+')();('+observe+')();</script>';
  page=page.replace('<head>',()=>'<head>'+script);
  result.pageSHA256=sha(page);
  const calls=keys??schedule(id);
  await session(1280,{[side]:page},async visit=>{
    await visit(side,async p=>{
      if(world)await p.ready(60000);
      else assert.ok(await p.until('!!window.start',45000));
      await p.ev('document.fonts.ready.then(()=>true)');
      result.device=await p.ev('({adapter:adapterInfo,browser:navigator.userAgent})');
      const draw='('+frame+')';
      for(const [i,key] of calls.slice(0,limit).entries()){
        if(id==='06'&&i>0&&resize[i]&&resize[i]!==resize[i-1]){
          const [width,height]=resize[i];
          await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
          await p.ev('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
        }
        const options={world,id,key,base:names,fields:extraFields??fields[id]??[]};
        const v=await p.ev(draw+'('+JSON.stringify(options)+')');
        result.frames.push(v);
      }
      result.errors=p.errors();
    });
  },{fitViewport:id==='06'});
  result.finishedUTC=new Date().toISOString();
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [directory,only='all',limit]=process.argv.slice(2);
  assert.ok(directory,'pass a new destination for validation logs');
  if(limit!==undefined)assert.ok(Number.isSafeInteger(+limit)&&+limit>0);
  const data=logs();
  mkdirSync(resolve(directory),{recursive:true});
  await frozen(async engine=>{
    const base=engine.build(source(data.find(t=>t.side==='world').rows[0])['main.wl']);
    for(const draft of drafts(data)){
      const key=[draft.id,draft.side,draft.stage].join('-');
      if(only!=='all'&&!key.startsWith(only))continue;
      const file=join(directory,key+'.json.gz');
      assert.ok(!existsSync(file),'keep previous measurements in a separate directory');
      console.log(new Date().toISOString(),key);
      const r=await record(draft,engine,base,limit===undefined?undefined:+limit);
      writeFileSync(file,gzipSync(JSON.stringify(r),{level:6}),{flag:'wx'});
      console.log(key,r.frames.length,r.diagnostics?.[0]?.code??'',r.errors??[]);
    }
  });
}
