import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {session} from '../industry-orbit/build.mjs';
import {observe} from '../orbit-peer/observe.mjs';
import {reference,sequence,check,names,save,candidate,here} from './common.mjs';
import {pages} from './package.mjs';
import {createHash} from 'node:crypto';
function frame(world,key,fields){
  if(world){
    if(key){const k=wl.prog.meta.keys[key];wl.push('key',k,1);wl.push('key',k,0);}
    // The paused pose may reuse its previous canvas. Force a fresh copy source
    // only on this correctness page. Never time this instrumented draw.
    wl.renderer.redraw();
    if(wl.step(1)||!wl.frame(0))throw Error('WorldLang draw');
  }else{
    if(key)for(const type of ['keydown','keyup'])dispatchEvent(new KeyboardEvent(type,{code:key}));
    start.step();
  }
  const state=world?fields.map(n=>wl.state('main.'+n)):[...start.app.pose,...start.app.motion];
  const root=document.querySelector(world?'#hud':'aside');
  const text=root?.textContent?.replace(/\s+/g,' ').trim();
  const box=node=>{const {x,y,width,height}=node.getBoundingClientRect();return [x,y,width,height]};
  const boxes=world?Array.from(document.querySelectorAll('#hud text'),box):root?[box(root)]:[];
  const app=world?wl.renderer:start.app;
  return readOrbit(app.device,1280,720,world?undefined:app.hdr).then(image=>({
    ...image,text,state,boxes,samples:orbitSamples,errors:globalThis.errs??[]
  }));
}
function ui(v,hint){
  const [,,,,live,,k,fifth,theta]=v.state;
  const t=v.text?.replaceAll(' ','')??'';
  for(const label of [fifth?'五次':'三次',live?'运行':'暂停','k='+k.toFixed(3),'θ='+theta.toFixed(3),'M',hint,'空格','0'])
    assert.ok(t.includes(label),JSON.stringify({hint:label,t}));
  assert.ok(v.boxes.length>0);
  for(const [x,y,w,h] of v.boxes)assert.ok(w>0&&h>0&&x>=0&&y>=0&&x+w<=1280&&y+h<=720,JSON.stringify(v.boxes));
}
export async function measure(html,{baseline=false,keys=sequence,hint='↑↓',stiffness}={}){
  const started=new Date().toISOString();
  const sha=x=>createHash('sha256').update(x).digest('hex');
  const data={};
  const instrumentation='<script>('+observe+')();</script>';
  const urls=Object.fromEntries(Object.entries(html).map(([key,page])=>[key,page.replace('<head>',()=>'<head>'+instrumentation)]));
  console.log('Start',started);
  await session(1280,urls,async visit=>{
    for(const id of ['world','three']){
      const world=id==='world',ref=reference(stiffness?.());
      const list=[];
      const fields=baseline?names.filter(k=>!['k','fifth'].includes(k)):names;
      const opened=new Date().toISOString();
      await visit(id,async p=>{
        if(world)await p.ready(60000);
        else assert.ok(await p.until('!!window.start',45000));
        for(const [i,k] of keys.entries()){
          const v=await p.ev('('+frame+')('+JSON.stringify(world)+','+JSON.stringify(k)+','+JSON.stringify(fields)+')');
          if(!baseline){
            check(v.state,ref(k));ui(v,hint);
            if(process.env.WL_EDIT_SHOTS&&[4,21].includes(i))await p.shot(join(process.env.WL_EDIT_SHOTS,id+'-'+i+'.png'));
          }
          assert.equal(v.samples,4);assert.deepEqual(v.errors,[]);assert.equal(v.coverage,1280*720);assert.ok(v.peak>1);
          list.push(v);
        }
      });
      data[id]={page:sha(html[id]),frames:list};
      console.log(id,opened,new Date().toISOString(),list[0].text);
    }
  });
  for(let i=0;i<keys.length;i++){
    const a=data.world.frames[i],b=data.three.frames[i];
    for(const key of ['hdr','rgba','hdrFormat','canvasFormat','peak','coverage'])assert.equal(a[key],b[key],key+' '+i);
    if(baseline)assert.deepEqual(a.state,b.state);
  }
  console.log('matched',keys.length,'HDR + SDR',new Date().toISOString());
  return {width:1280,height:720,keys,...data};
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const baseline=process.argv.includes('--base'),html=pages(baseline?join(here,'base'):candidate);
  const keys=baseline?['','KeyR','KeyT','Space','KeyL','Space','ArrowLeft']:sequence;
  save(baseline?'base':'gate',await measure(html,{baseline,keys}));
}
