// Public release smoke tour and retained-memory samples. Run from project root.
import {launch} from '../../src/chrome.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const destination='evidence/story/frames';
mkdirSync(destination,{recursive:true});
const cases=process.argv.length>2?process.argv.slice(2):['launch','annual','mechanism','oscillator','district','live'];
const browser=await launch({width:1280,height:720,developer:false});
const records={};
const stats=arr=>{const a=[...arr].sort((x,y)=>x-y),mean=a.reduce((x,y)=>x+y,0)/a.length,q=p=>a[Math.ceil(p*a.length)-1];return {n:a.length,mean,p50:q(.5),p95:q(.95),p99:q(.99)};};
try{
  for(const [n,name] of cases.entries()){
    const path=resolve('examples',name,'index.html');
    const p=await browser.page('about:blank');
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?quality=native'});
    await p.ready(45000);
    const result=records[name]={hash:createHash('sha256').update(readFileSync(path)).digest('hex'),width:1280,height:720,steps:[],heap:[]};
    assert.ok(await p.ev('!wl.step && !wl.renderer && !wl.prog'));
    await p.ev(`window.go=(action,opts={})=>{
      const {generation,branch,revision}=wl.io.state();
      const r=wl.io.command({action,source:'user',id:crypto.randomUUID(),generation,branch,revision,expires:Date.now()+60000,...opts});
      if(r.status!=='applied')throw Error(r.reason);
      return r;
    };window.waitFrames=async n=>{let prev=null,gaps=[];for(let i=0;i<=n;i++){
      const t=await new Promise(requestAnimationFrame);if(i)gaps.push(t-prev);prev=t;} return gaps;};
    go('pause'); true`);
    const commands=(action,opts={})=>p.ev(`go("${action}",${JSON.stringify(opts)})`);
    const chapters=await p.ev('wl.io.describe().capabilities.chapters');
    const sampleHeap=async()=>{
      await p.cdp('HeapProfiler.collectGarbage');
      const {usedSize,embedderHeapUsedSize}=await p.cdp('Runtime.getHeapUsage');
      const {nodes,jsEventListeners}=await p.cdp('Memory.getDOMCounters');
      result.heap.push({usedSize,embedderHeapUsedSize,nodes,jsEventListeners});
    };
    let all=[];
    for(const [i,key] of chapters.entries()){
      await commands('jump',{key});
      await p.ev('waitFrames(10)');
      const gaps=await p.ev('waitFrames(40)');
      const check=await p.ev(`(()=>{const e=document.querySelector('.screen'),s=wl.io.state();
        return {chapter:s.chapter,issue:s.issue,overflowX:e.scrollWidth-e.clientWidth,
          scrollY:e.scrollHeight-e.clientHeight,errors:[...e.querySelectorAll('[data-error]')].map(x=>x.dataset.error),size:[document.querySelector('canvas').width,document.querySelector('canvas').height]}})()`);
      assert.equal(check.chapter,key);assert.equal(check.issue,null);assert.deepEqual(check.errors,[]);
      all.push(...gaps);result.steps.push({...check,gaps:stats(gaps)});
      if(i===(name==='launch'?3:0))await p.shot(destination+'/'+name+'.png');
      if(name==='launch'&&!i){
        await commands('jump',{key,at:4.8});await p.ev('waitFrames(5)');await p.shot(destination+'/title-a.png');
        await commands('set',{changes:{reverseTitle:true}});await p.ev('waitFrames(5)');await p.shot(destination+'/title-b.png');
        await commands('set',{changes:{reverseTitle:false}});
      }
    }
    result.frame=stats(all);result.fps=1000/result.frame.mean;
    // Reuse one bookmark name. No retained user branches across cycles.
    if(name==='annual'||name==='district'||name==='live'){
      await commands('reset');await commands('pause');await commands('save',{key:'repeat'});
      for(let i=0;i<60;i++){
        await p.ev(`go('fork',{key:'trial'});go('jump',{key:${JSON.stringify(chapters.at(-1))}});go('restore',{key:'repeat'});waitFrames(1)`);
        if([0,9,29,59].includes(i))await sampleHeap();
      }
      const end=await p.ev('wl.io.state()');
      assert.equal(end.chapter,chapters[0]);assert.deepEqual(end.branches,['main']);
      result.restored=60;
    }
    if(name==='annual'){
      await commands('jump',{key:'half'});await p.ev('waitFrames(15)');
      const box=await p.ev(`(()=>{const e=document.querySelector('[data-id=adjust] input'),b=e.getBoundingClientRect();
        window.samples=[];window.paints=[];
        new PerformanceObserver(list=>{for(const r of list.getEntries())if(r.name==='pointerdown')paints.push(r.duration)}).observe({type:'event',durationThreshold:16});
        e.addEventListener('pointerdown',event=>{
          const start=event.timeStamp,old=wl.io.state().totals.profit;
          requestAnimationFrame(()=>{const current=wl.io.state().totals.profit;
            const visible=document.querySelector('[data-id=profit] .number span').textContent;
            const ready=performance.now()-start;
            requestAnimationFrame(()=>samples.push({old,current,visible,ready,following:performance.now()-start}));
          });
        },true);
        return [b.x,b.y+b.height/2,b.width]})()`);
      for(let i=0;i<50;i++){
        const [x,y,w]=box,pos=x+w*(i%2?.31:.73);
        await p.mouse('mousePressed',pos,y,{button:'left',buttons:1,clickCount:1});
        await p.mouse('mouseReleased',pos,y,{button:'left',buttons:0,clickCount:1});
        await browser.wait(55+i%7);
      }
      await browser.wait(250);
      result.input=await p.ev('({samples,paints})');
      assert.equal(result.input.samples.length,50);
      assert.ok(result.input.samples.every(s=>s.current===s.visible&&s.old!==s.current));
      for(const k of ['ready','following'])result.input[k]=stats(result.input.samples.map(s=>s[k]));
      if(result.input.paints.length)result.input.eventTiming=stats(result.input.paints);
    }
    result.errors=p.errors();assert.deepEqual(result.errors,[]);
    console.error(name,result.fps,result.input?.following?.p95);
    await p.close();
  }
}finally{await browser.close();}
console.log(JSON.stringify(records,null,2));
