// Navigation start → removal of the boot status, after the first submitted
// frame completes. The same probe runs on both versions. Every sample
// gets an empty profile and a new browser process. No developer flags.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

const [base,current,pairs='6']=process.argv.slice(2);
assert.ok(base && current && +pairs>0 && +pairs<=32,'node tests/compare-startup.mjs old.html new.html [pairs]');
const report={date:new Date().toISOString(),cpu:cpus()[0].model,size:'1920x1080',builds:{},runs:[]};
const versions={base,current};
for(const [name,file] of Object.entries(versions)){
  const bytes=readFileSync(file);
  report.builds[name]={bytes:bytes.length,sha:createHash('sha256').update(bytes).digest('hex')};
}
async function sample(name){
  const browser=await launch({width:1920,height:1080,developer:false});
  try{
    const p=await browser.page('about:blank');
    await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`
      const watch=new MutationObserver(()=>{
        if(window.wl?.ready && !document.getElementById("boot")){
          window.endTime=performance.now();
          watch.disconnect();
        }
      });
      watch.observe(document,{childList:true,subtree:true});`});
    await p.cdp('Page.navigate',{url:pathToFileURL(versions[name]).href+'?manual=1&size='+report.size});
    await p.ready(45000);
    // Separate response and HTML parsing outliers from work in the runtime.
    const x=await p.ev(`(()=>{
      const {responseStart,responseEnd,domInteractive}=performance.getEntriesByType('navigation')[0];
      return {responseStart,responseEnd,domInteractive,navigation:window.endTime,runtime:wl.firstFrameMs,...wl.load,geometry:wl.renderer.geometry,info:wl.renderer.info,trap:wl.trap,errors:wl.renderer.errors};
    })()`);
    assert.ok(x.navigation>=x.runtime && !x.trap && !x.info.fallback);
    assert.deepEqual(p.errors(),[]);assert.deepEqual(x.errors,[]);
    report.gpu??=x.info;
    assert.deepEqual(x.info,report.gpu);
    const {responseStart,responseEnd,domInteractive,navigation,runtime,fetchCompile,boot,gpu,geometry}=x;
    report.runs.push({name,responseStart,responseEnd,domInteractive,navigation,runtime,fetchCompile,boot,gpu,geometry});
    console.error(name,navigation.toFixed(1));
  }finally{await browser.close();}
}
for(let i=0;i<+pairs;i++)for(const n of i%2?['current','base']:['base','current'])await sample(n);
console.log(JSON.stringify(report,null,2));
