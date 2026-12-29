// Pixel and state comparisons only. Readback copies invalidate timings.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {launch} from '../../../src/chrome.mjs';
import {webPage} from '../../../src/web.mjs';
import {observe} from '../../orbit-peer/observe.mjs';
import {coating} from './rows.mjs';
import {root,sha} from './source.mjs';

const output=fileURLToPath(new URL('../../../evidence/optimization-24h/language/rows-browser.json',import.meta.url));
const keys=['','KeyP','KeyP','KeyP','KeyT','KeyP','ArrowUp','KeyL','KeyP','KeyM','Space','Digit0'];
const path=join(root,'examples/orbit-domains/world/main.wl');
const cwd=mkdtempSync(join(tmpdir(),'wl-label-rows-'));
function probe(){
  const get=GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice=async function(...args){
    const d=await get.apply(this,args);
    const {vendor,architecture,device,description,isFallbackAdapter}=this.info;
    globalThis.deviceInfo={vendor,architecture,device,description,isFallbackAdapter};
    return d;
  };
}
async function frame(key){
  if(key)for(const type of ['keydown','keyup']){
    document.body.dispatchEvent(new KeyboardEvent(type,{code:key,bubbles:true,cancelable:true}));
  }
  wl.renderer.redraw();
  if(wl.step(1)||!wl.frame(0))throw Error('frame rejected');
  const {width,height}=document.querySelector('canvas');
  const readback=readOrbit(wl.renderer.device,width,height);
  const names=['phase','yawAngle','swing','lamp','live','speed','k','fifth','drive','slope','residual','status','steps','coating'];
  const state=names.map(n=>wl.state('main.'+n));
  const hud=document.querySelector('#hud').innerHTML;
  return {...await readback,hud,state,width,height,samples:orbitSamples};
}
async function check(browser,program,width){
  const height=width*9/16;
  const p=await browser.page(program.url+'?manual=1&quality=native&size='+width+'x'+height);
  try{
    await p.ready(45000);
    await p.ev('document.fonts.ready.then(()=>true)');
    const adapter=await p.ev('({device:deviceInfo,browser:navigator.userAgent})');
    assert.ok(!adapter.device.isFallbackAdapter);
    const frames=[];
    for(const key of keys){
      const f=await p.ev('('+frame+')('+JSON.stringify(key)+')');
      assert.deepEqual([f.width,f.height,f.samples,f.hdrFormat],[width,height,4,'rg11b10ufloat']);
      assert.ok(f.coverage>0&&f.peak>0&&f.hud.includes('涂层'));
      frames.push({...f,hud:sha(f.hud)});
    }
    await p.ev('wl.renderer.device.queue.onSubmittedWorkDone()');
    assert.deepEqual(p.errors(),[]);
    assert.deepEqual(await p.ev('wl.renderer?.errors??[]'),[]);
    assert.equal(await p.ev('!!(wl.trap||wl.lost)'),false);
    return {adapter,frames};
  }finally{await p.close();}
}
function setup(n){
  const {branches,rows}=coating(n);
  return Object.entries({branches,rows}).map(([id,text])=>{
    const c=compile(path,{portable:true,readFile:p=>p===path?text:defaultRead(p)});
    assert.equal(c.diags.errors.length,0);assert.ok(!c.meta.universe.adaptive);
    const script='<script>('+probe+')();('+observe+')();</script>';
    const page=webPage(c).replace('<head>',()=>'<head>'+script);
    const file=join(cwd,id+n+'.html');writeFileSync(file,page);
    return {id,source:sha(text),shader:sha(c.wgsl),url:pathToFileURL(file).href};
  });
}
const results={keys,cases:[]};
try{
  const samples=[3,4].map(n=>({n,variants:setup(n)}));
  for(const width of process.argv.includes('--build-only')?[]:[1920,3840]){
    const browser=await launch({width,height:width*9/16,developer:false});
    try{
      for(const {n,variants} of samples){
        const [a,b]=variants,first=await check(browser,a,width),second=await check(browser,b,width);
        assert.deepEqual(first.adapter,second.adapter);
        assert.equal(new Set(first.frames.map(f=>f.state.at(-1))).size,n);
        for(const [i,f] of first.frames.entries())assert.deepEqual(second.frames[i],f,'frame '+i+' width '+width+' n='+n);
        const summarize=frames=>sha(JSON.stringify(frames));
        const by=key=>summarize(first.frames.map(f=>f[key]));
        results.cases.push({source:n===3?'submitted':'authored fourth row',width,height:width*9/16,
          count:first.frames.length,adapter:first.adapter,samples:first.frames[0].samples,
          hdrFormat:first.frames[0].hdrFormat,canvasFormat:first.frames[0].canvasFormat,
          peakMax:Math.max(...first.frames.map(f=>f.peak)),minCoverage:Math.min(...first.frames.map(f=>f.coverage)),
          variants:variants.map(({url,...record})=>record),
          hdr:by('hdr'),rgba:by('rgba'),hud:by('hud'),state:by('state'),frames:summarize(first.frames)});
        console.log(n,width,first.frames.length,'matched HDR / RGBA / HUD / state');
      }
    }finally{await browser.close();}
  }
  if(process.argv.includes('--build-only'))console.log('Ready',samples.length,'paired sources');
  else if(process.argv.includes('--record'))writeFileSync(output,JSON.stringify(results,null,2)+'\n',{flag:'wx'});
  else if(!process.argv.includes('--preview'))assert.deepEqual(results,JSON.parse(readFileSync(output)));
}finally{rmSync(cwd,{recursive:true,force:true});}
