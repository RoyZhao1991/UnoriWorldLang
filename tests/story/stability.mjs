// Estimate logical allocation from requested GPU resources. Excludes driver,
// compositor and implicit allocations. No instrumentation is shipped in HTML.
import {launch} from '../../src/chrome.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
function measure(){
  const out=window.logical={buffer:0,texture:0,peak:0,formats:{},unknown:[]};
  if(!window.GPUDevice)return;
  for(const [name,kind,C] of [['createBuffer','buffer',GPUBuffer],['createTexture','texture',GPUTexture]]){
    const make=GPUDevice.prototype[name],drop=C.prototype.destroy;
    const entries=new WeakMap();
    GPUDevice.prototype[name]=function(desc){
      const a=make.call(this,desc);
      let size=a.size;
      if(kind==='texture'){
        const f=a.format,bpp=/^(rgba32)/.test(f)?16:/^(rg32|rgba16)/.test(f)?8:/^(rgba8|bgra8|depth|rg16|r32|rg11b10ufloat)/.test(f)?4:/^(rg8|r16)/.test(f)?2:/^r8/.test(f)?1:0;
        if(!bpp)out.unknown.push(f);
        out.formats[f]=(out.formats[f]??0)+1;
        size=0;
        for(let k=0;k<a.mipLevelCount;k++)size+=bpp*Math.max(1,a.width>>k)*Math.max(1,a.height>>k)*Math.max(1,a.dimension==='3d'?a.depthOrArrayLayers>>k:a.depthOrArrayLayers)*a.sampleCount;
      }
      out[kind]+=size;out.peak=Math.max(out.peak,out.buffer+out.texture);entries.set(a,size);return a;
    };
    C.prototype.destroy=function(){out[kind]-=entries.get(this)??0;entries.delete(this);return drop.call(this);};
  }
}
const b=await launch({width:1280,height:720,developer:false});
const report={};
try{
 for(const name of ['launch','mechanism','oscillator','district','live','annual',...process.argv.slice(2)]){
  const p=await b.page('about:blank');
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+measure.toString()+')()'});
  await p.cdp('Page.navigate',{url:pathToFileURL(resolve('examples/'+name+'/index.html')).href+'?quality=native'});
  await p.ready(40000);
  const item=report[name]={samples:[]};
  await p.ev(`window.fire=(action,key)=>{const {branch,revision,generation}=wl.io.state();const r=wl.io.command({id:crypto.randomUUID(),branch,revision,generation,expires:Date.now()+30000,action,key,source:'user'});if(r.status!=='applied')throw Error(r.reason)};fire('pause');fire('save','base');true`);
  for(const key of await p.ev('wl.io.describe().capabilities.chapters')){
    await p.ev("fire('jump',"+JSON.stringify(key)+");true");await b.wait(100);
  }
  await p.ev("fire('restore','base');true");
  item.gpu=await p.ev('logical');
  assert.deepEqual(item.gpu.unknown,[]);
  const sample=async count=>{
    const {usedSize:before}=await p.cdp('Runtime.getHeapUsage');
    await p.cdp('HeapProfiler.collectGarbage');
    const {usedSize,embedderHeapUsedSize}=await p.cdp('Runtime.getHeapUsage');
    const {nodes,jsEventListeners}=await p.cdp('Memory.getDOMCounters');
    const [history,marks,branches]=await p.ev('[wl.io.history().length,wl.io.state().marks.length,wl.io.state().branches.length]');
    item.samples.push({count,before,usedSize,embedderHeapUsedSize,nodes,jsEventListeners,history,marks,branches});
  };
  await sample(0);
  if(name==='annual'){
    for(let i=1;i<=24;i++){
      await p.ev("for(let i=0;i<50;i++){fire('fork','alternate');fire('pause');fire('restore','base')}true");
      if([1,5,10,15,20,24].includes(i))await sample(50*i);
    }
  }
  assert.deepEqual(p.errors(),[]);await p.close();
 }
}finally{await b.close();}
console.log(JSON.stringify(report,null,2));
