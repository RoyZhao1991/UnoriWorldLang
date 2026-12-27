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
import {png} from '../../src/image.mjs';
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
  // Detached WebKit views may keep CSS entrance animations suspended.
  get('.meter button').click();
  await until(()=>get('.screen')?.dataset.chapter==='tide');
  await wait();
  for(const anim of get('.intro').getAnimations())anim.finish();
  await wait();
  if(+getComputedStyle(get('.intro')).opacity!==1)throw Error('Intro still fading');
  const boxes={};
  for(const [key,selector] of [['title','.intro h1'],['body','.intro p']]){
    const el=get(selector),{x,y,width,height}=el.getBoundingClientRect();
    boxes[key]={css:[x,y,width,height],fontPx:parseFloat(getComputedStyle(el).fontSize)};
  }
  return {boxes,ua:navigator.userAgent,view:[innerWidth,innerHeight,devicePixelRatio],faces,widths,lines,clipped,scrollable};
}

// Native compositor output at the measured DPR, without resampling. Quantiles
// reject isolated specks. Adjacent samples expose doubled or blurred pixels.
function raster(bytes,{view:[w,h,d],boxes}){
  const {width,height,rgba}=png(bytes);
  assert.deepEqual([width,height],[w*d,h*d]);
  const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  const round=x=>+x.toFixed(3);
  const samples={};
  for(const [key,{css:[x,y,a,b],fontPx}] of Object.entries(boxes)){
    const left=Math.ceil(x*d),top=Math.ceil(y*d),right=Math.floor((x+a)*d),bottom=Math.floor((y+b)*d);
    assert(left>=0&&top>=0&&right<=width&&bottom<=height);
    const values=[],jumps=[],within=[];
    const col=right-left;
    for(let j=top;j<bottom;j++)for(let i=left;i<right;i++){
      const k=4*(j*width+i);
      assert.equal(rgba[k+3],255);
      const L=.2126*linear(rgba[k]/255)+.7152*linear(rgba[k+1]/255)+.0722*linear(rgba[k+2]/255);
      const delta=(n,offset)=>{
        const jump=Math.abs(L-values[values.length-n]);
        jumps.push(jump);
        if(offset%d!==0)within.push(jump);
      };
      if(i>left)delta(1,i);
      if(j>top)delta(col,j);
      values.push(L);
    }
    values.sort((a,b)=>a-b);
    const ink=values[Math.floor(values.length*.01)],paper=values[Math.floor(values.length*.95)];
    const span=paper-ink;
    const edge=jumps.filter(v=>v>.1*span).sort((a,b)=>a-b);
    const contrast=(paper+.05)/(ink+.05);
    const p90=edge[Math.floor(edge.length*.9)]/span;
    const detail=within.filter(v=>v>.1*span).length;
    samples[key]={fontPx,rectPx:[left,top,right-left,bottom-top],contrast:round(contrast),
      edgePairs:edge.length,edgeP90:round(p90),withinCssPixelEdges:d>1?detail:null};
  }
  return {pngPx:[width,height],...samples};
}

const expression='('+measure+')('+JSON.stringify(samples)+')';
const out={os:'macOS '+execFileSync('sw_vers',['-productVersion'],{encoding:'utf8'}).trim(),darwin:release(),
  htmlSHA256:createHash('sha256').update(file).digest('hex'),
  scope:'One Mac, local file. Desktop CSS viewports with CDP and hidden NSWindow scale emulation. Static headings and prose in three chapters, plus first chapter PNGs. No physical mobile devices or other operating systems.',
  rasterMethod:'After the entrance animation finishes, decode native screenshot PNGs and read title/body rectangles at the verified DPR. Contrast uses sRGB relative luminance p95 and p01. Edge pairs are adjacent horizontal/vertical pixels differing by over 10% of that luminance span. Edge p90 is the 90th percentile normalized difference of those pairs. At 2x, also count edges inside 2x2 CSS pixel cells. These are sampled sharpness indicators, not a readability certification.',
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
      value.raster=raster(await p.shot(),value);
      assert.deepEqual(p.errors(),[]);
      return value;
    }finally{await p.close();}
  }
  async function webkit(view){
    const shot=join(tmp,'snap.png');
    const run=promisify(execFile)(wk,[html,...view.map(String),shot],{timeout:30000});
    run.child.stdin.end('return JSON.stringify(await '+expression+');');
    const value=JSON.parse((await run).stdout);
    value.raster=raster(readFileSync(shot),value);
    return value;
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
  raster:Object.fromEntries(['title','body'].map(key=>{
    const rects=pages.map(p=>p.raster[key]);
    const doubles=pages.filter(p=>p.view[2]===2);
    const ratios=doubles.map(p=>{
      const base=pages.find(q=>q.engine===p.engine&&q.view[0]===p.view[0]&&q.view[2]===1);
      return p.raster[key].edgePairs/base.raster[key].edgePairs;
    });
    return [key,{
      minContrast:Math.min(...rects.map(r=>r.contrast)),
      minEdgeP90:Math.min(...rects.map(r=>r.edgeP90)),
      minEdgeCountRatio2xTo1x:+Math.min(...ratios).toFixed(3),
      minWithinCellEdgeFraction2x:+Math.min(...doubles.map(p=>p.raster[key].withinCssPixelEdges/p.raster[key].edgePairs)).toFixed(3)
    }];
  })),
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
// Fixture-specific regression thresholds. A nearest-neighbor 1x enlargement
// fails the within-cell check; severe blur lowers the normalized edge jumps.
for(const [key,sample] of Object.entries(summary.raster)){
  assert(sample.minContrast>=(key==='body'?4.5:3),key+' contrast');
  assert(sample.minEdgeP90>=.5,key+' edge strength');
  assert(sample.minEdgeCountRatio2xTo1x>=1.5,key+' edge count');
  assert(sample.minWithinCellEdgeFraction2x>=.25,key+' independent 2x samples');
}
assert.equal(summary.clipped,0);
assert.deepEqual(summary.dprBreakDifferences,[]);
assert.equal(summary.maxWidthDeltaPx,0);
for(const {view,differentBreaks} of summary.engineComparison)
  assert.deepEqual(differentBreaks,[],view.join('x')+' browser line breaks');
