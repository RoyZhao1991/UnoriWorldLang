// From the repository root on macOS 14+ with Xcode CLT and Chrome:
// node wl.mjs web examples/typebook/main.wl --notice examples/typebook/OFL.txt --verify --release -o ../font-work/book.html
// node tests/story/font-probe.mjs ../font-work/book.html > evidence/story/fonts.json
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync, execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {gunzipSync} from 'node:zlib';
import {release} from 'node:os';
import assert from 'node:assert/strict';
import {launch} from '../../src/chrome.mjs';

const html=resolve(process.argv[2]), file=readFileSync(html);
const sizes=[[390,844],[1280,720],[1920,1080]].flatMap(([w,h])=>[1,2].map(d=>[w,h,d]));
const samples=['潮汐手记河口观测站','Estuary Station · Marée','南汊口 184 厘米'];
const wasm=gunzipSync(Buffer.from(file.toString().match(/id="program">([^<]+)/)[1],'base64'));
const fonts=['Tide','TideBold'].map(name=>{
  const path='examples/typebook/'+name;
  const {family,weight,coverage}=JSON.parse(readFileSync(path+'.json'));
  const bytes=readFileSync(path+'.woff2');
  assert(wasm.includes(bytes.toString('base64')),name+' was not embedded');
  return {family,weight,coverage,sha256:createHash('sha256').update(bytes).digest('hex')};
});

// The same code runs inside both release pages, using only the normal navigation buttons.
async function measure(samples) {
  const wait=()=>new Promise(r=>setTimeout(r,40));
  const get=s=>document.querySelector(s);
  async function until(ok){
    const start=Date.now();
    while(!ok()){
      if(get('#boot.err')||Date.now()-start>10000)throw Error(get('#boot')?.innerText||'chapter timeout');
      await wait();
    }
  }
  await until(()=>window.wl?.ready);
  await document.fonts.ready;
  const faceWeight=f=>({normal:400,bold:700}[f.weight]??Number(f.weight));
  const family=f=>f.family.replace(/["']/g,'');
  const faces=[...document.fonts].map(f=>[family(f),faceWeight(f),f.status]);
  const probe=document.createElement('span');
  probe.style.cssText='position:fixed;left:0;top:0;visibility:hidden;white-space:pre;width:max-content';
  document.body.append(probe);
  const widths=[];
  for(const weight of [400,700]){
    probe.style.font=weight+' 32px "Tide SC", monospace';
    const loaded=await document.fonts.load(probe.style.font,samples.join(''));
    if(!loaded.some(f=>family(f)==='Tide SC'&&faceWeight(f)===weight))throw Error('No matching face '+weight+JSON.stringify([faces,loaded.map(f=>f.family)]));
    for(const text of samples){
      probe.textContent=text;
      widths.push(probe.getBoundingClientRect().width);
    }
  }
  probe.remove();
  const lines={},clipped=[],scrollable=[];
  function inspect(key,selector){
    const block=get(selector), walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    if(!getComputedStyle(block).fontFamily.split(',')[0].includes('Tide SC'))throw Error('Wrong family '+key);
    const range=document.createRange(), rows=[];
    let lastY;
    for(let node; (node=walker.nextNode());){
      if(node.parentElement.closest('[data-reserve]'))continue;
      for(let i=0;i<node.length;i++){
        if(node.data[i]==='\n')continue;
        range.setStart(node,i);range.setEnd(node,i+1);
        // WebKit includes a zero-width caret at the previous line end.
        const box=[...range.getClientRects()].find(r=>r.width>0);
        if(!box){
          if(node.data[i].trim())clipped.push(key+': missing '+node.data[i]);
          continue;
        }
        if(lastY===undefined||Math.abs(lastY-box.top)>4)rows.push('');
        rows[rows.length-1]+=node.data[i];
        lastY=box.top;
        if(!node.data[i].trim())continue;
        // Compare glyph layout rects against genuine clip boundaries. Scrollable
        // content may extend past the viewport, but must remain reachable.
        let scrollX=false,scrollY=false;
        for(let p=node.parentElement;p;p=p.parentElement){
          const css=getComputedStyle(p),r=p.getBoundingClientRect();
          if(['auto','scroll'].includes(css.overflowX)&&box.left>=r.left-p.scrollLeft-1&&box.right<=r.left-p.scrollLeft+p.scrollWidth+1)scrollX=true;
          if(['auto','scroll'].includes(css.overflowY)&&box.top>=r.top-p.scrollTop-1&&box.bottom<=r.top-p.scrollTop+p.scrollHeight+1)scrollY=true;
          const x=!scrollX&&css.overflowX!=='visible'&&(box.left<r.left-1||box.right>r.right+1);
          const y=!scrollY&&css.overflowY!=='visible'&&(box.top<r.top-1||box.bottom>r.bottom+1);
          if(x||y){clipped.push(key+': '+node.data[i]+' at '+(p.id||p.className||p.tagName));break;}
        }
      }
    }
    if(!rows.length)throw Error('No lines '+key);
    lines[key]=rows;
  }
  for(const [chapter,blocks] of Object.entries({
    tide:{body:'.intro p',multilingual:'[data-id="flowing"] p'},
    notes:{columns:'[data-id="fieldNotes"] p'},
    data:{finding:'[data-id="finding"] p',source:'[data-id="source"] p'}
  })){
    if(chapter!=='tide')get('.nav .next').click();
    await until(()=>get('.screen')?.dataset.chapter===chapter);
    await document.fonts.ready;
    await wait();
    const screen=get('.screen');
    if(screen.scrollHeight>screen.clientHeight+1&&getComputedStyle(screen).overflowY==='auto')scrollable.push(chapter);
    inspect(chapter+'Title','.screen h1');
    for(const [key,selector] of Object.entries(blocks))inspect(key,selector);
  }
  return {ua:navigator.userAgent,view:[innerWidth,innerHeight,devicePixelRatio],faces,widths,lines,clipped,scrollable};
}

const expression='('+measure+')('+JSON.stringify(samples)+')';
const out={os:'macOS '+execFileSync('sw_vers',['-productVersion'],{encoding:'utf8'}).trim(),darwin:release(),
  htmlSHA256:createHash('sha256').update(file).digest('hex'),
  scope:'One Mac, local file. Desktop CSS viewports with CDP and hidden NSWindow scale emulation. Static headings and prose in three chapters. DOM line breaks and layout box clipping, not raster pixels or physical mobile devices.',
  fonts:fonts.map(({coverage,...rest})=>rest),samples,order:'DOM widths in CSS px at 32px, sample order at weight 400 then 700',
  engines:{},results:[]};
const tmp=mkdtempSync(join(dirname(html),'probe-')),wk=join(tmp,'webkit');
let b;
try {
  execFileSync('clang',['-fobjc-arc','-framework','Cocoa','-framework','WebKit',fileURLToPath(new URL('font-probe.m',import.meta.url)),'-o',wk]);
  b=await launch({developer:false});
  async function chrome([width,height,deviceScaleFactor]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
      await p.cdp('Page.navigate',{url:pathToFileURL(html).href});
      await p.ready();
      const value=await p.ev(expression);
      assert.deepEqual(p.errors(),[]);
      return value;
    }finally{await p.close();}
  }
  async function webkit(view){
    const run=promisify(execFile)(wk,[html,...view.map(String)],{timeout:30000});
    run.child.stdin.end('return JSON.stringify(await '+expression+');');
    return JSON.parse((await run).stdout);
  }
  for(const view of sizes){
    const pair=await Promise.all([chrome(view),webkit(view)]);
    for(const [i,{ua,...data}] of pair.entries()){
      const engine=['Chrome','WKWebView'][i];
      out.engines[engine]=ua;
      assert.deepEqual(data.view,view);
      assert.deepEqual(data.faces,fonts.map(f=>[f.family,f.weight,'loaded']));
      out.results.push({engine,...data});
    }
  }
} finally {
  await b?.close();
  rmSync(tmp,{recursive:true,force:true});
}
const changed=(a,b)=>Object.keys(a.lines).filter(k=>JSON.stringify(a.lines[k])!==JSON.stringify(b.lines[k]));
const pages=out.results;
for (const p of pages){
  const text=samples.join('')+Object.values(p.lines).flat().join('');
  for(const f of fonts)assert([...text].every(c=>f.coverage.includes(c)),'Subset coverage '+f.weight);
  assert(p.widths.every(w=>w>0));
}
out.summary={
  views:pages.length,
  maxWidthDeltaPx:Math.max(...pages.flatMap(p=>p.widths.map((w,i)=>Math.abs(w-pages[0].widths[i])))),
  clipped:pages.reduce((n,p)=>n+p.clipped.length,0),
  dprBreakDifferences:pages.filter(p=>p.view[2]===2).flatMap(p=>{
    const base=pages.find(q=>q.engine===p.engine&&q.view[0]===p.view[0]&&q.view[2]===1);
    return changed(base,p).map(k=>[p.engine,p.view[0],k]);
  }),
  engineComparison:sizes.map((view,i)=>{
    const a=pages[2*i],b=pages[2*i+1];
    return {view,differentBreaks:changed(a,b),differentLineCounts:changed(a,b).filter(k=>a.lines[k].length!==b.lines[k].length)};
  })
};
const {results,summary,...meta}=out;
console.log(JSON.stringify({...meta,summary,results},null,2));
assert.equal(summary.clipped,0);
assert.deepEqual(summary.dprBreakDifferences,[]);
assert.equal(summary.maxWidthDeltaPx,0);
for(const [i,{differentLineCounts}] of summary.engineComparison.entries()){
  assert.deepEqual(differentLineCounts,[]);
  const a=pages[2*i].lines,b=pages[2*i+1].lines;
  for(const key of Object.keys(a))assert.equal(a[key].join('').replace(/\s/g,''),b[key].join('').replace(/\s/g,''));
}
