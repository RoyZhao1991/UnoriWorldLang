// Measure high-frequency line structure on uncomposited, locked WebGPU frames.
import {launch} from '../../src/chrome.mjs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const width=1280,height=720;
const browser=await launch({width,height,developer:false});
function metric(buf,[x0,x1,y0,y1]){
  assert.equal(buf.length,4*width*height);
  const yAt=(x,y)=>{const i=4*(y*width+x);return (buf[i]*.2126+buf[i+1]*.7152+buf[i+2]*.0722)/255};
  let count=0,edge=0,pair=0,line=0,n=0;
  for(let y=y0;y<y1;y++){
    let dy=0;
    for(let x=x0;x<x1;x++){
      const a=yAt(x,y-1),b=yAt(x,y),c=yAt(x,y+1);
      edge+=Math.abs(b-a);pair+=Math.abs(b-a)*(y%2?1:-1);count++;
      dy+=a-2*b+c;
    }
    line+=Math.abs(dy/(x1-x0));n++;
  }
  return {dy:edge/count,line:line/n,oddEven:Math.abs(pair)/Math.max(.0001,edge)};
}
try{
  const p=await browser.page(pathToFileURL(resolve('dist/inlet.html')).href+'?manual=1');
  await p.ready(45000);assert(await p.until('!!window.water'));
  const stats=[];
  for(const [name,shot,roi] of [['bay',6,[45,510,458,620]],['sea',0,[95,1185,355,615]],['light',7,[90,650,458,620]]]){
    for(const ticks of [88,31,41]){
      await p.ev('document.querySelector(\'[data-shot="'+shot+'"]\').click();wl.step('+ticks+')');
      const fields={};
      for(const [mode,a,tiling,multi] of [['previous','a',1,0],['single','b',1,0],['scaled','b',.78,0],['filtered','b',.78,1]]){
        await p.ev('water.compare("'+a+'");wl.io.write({sampling:['+tiling+','+multi+']});wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone()');
        fields[mode]=metric(await p.pixels(),roi);
      }
      stats.push({name,roi,time:await p.ev('wl.io.read().seconds'),fields});
    }
  }
  const means={};
  for(const key of ['previous','single','scaled','filtered']){
    means[key]=Object.fromEntries(['dy','line','oddEven'].map(metric=>[metric,stats.reduce((acc,s)=>acc+s.fields[key][metric],0)/stats.length]));
    console.log(key,means[key]);
  }
  assert.deepEqual(p.errors(),[]);assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  writeFileSync('evidence/sampling.json',JSON.stringify({width,height,means,stats},null,2));
}finally{await browser.close()}
