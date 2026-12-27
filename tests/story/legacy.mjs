// Local, private fixture. Usage: node tests/story/legacy.mjs /path/to/deck.wl /path/to/source.zip [candidate SHA]
// Requires Git history at 178fb66, tar, unzip and Chrome. Only anonymous aggregates go to stdout.
// The archive supplies two .wl files as data. Never execute its JS, shell scripts or HTML.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { launch, diff, stats } from '../browser.mjs';
import { png } from '../../src/image.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),base='178fb66a281f098f6f5b1e0495683ca60458fc34';
const [entry,source,revision='HEAD']=process.argv.slice(2);
if(!entry||!source)throw Error('Supply the original .wl and its matching source ZIP.');

const check=(ok,why)=>{if(!ok)throw Error(why)};
const run=(cmd,args,options={})=>execFileSync(cmd,args,{cwd:root,maxBuffer:48*1024**2,stdio:['pipe','pipe','ignore'],...options});
const read=name=>run('unzip',['-p',resolve(source),name]).toString();
const round=x=>+x.toFixed(2);
const label='本地复核 · 总览';
const report={baseline:base,kind:'private fixture regression, no model invocation',node:process.version,
  method:'Original desktop/GPU and original narrow/vector source. Local title and left inset edit per variant. Manual clock, native quality, offline Chrome, DPR 1.',
  builds:{},views:{}};
check(revision==='HEAD'||/^[0-9a-f]{7,40}$/i.test(revision),'Specify a commit ID');
report.candidate=run('git',['rev-parse','--verify',revision+'^{commit}']).toString().trim();
report.limits='One legacy fixture. Touch emulation only. Reading body equality excludes whitespace and navigation. Overlap uses text boxes (>2 x 3 CSS px), viewport edge tolerance 1 px. 12 CSS px is a screening heuristic.';
const tmp=mkdtempSync(join(tmpdir(),'wl-private-'));
let browser,reading;
try {
  const desktop=readFileSync(resolve(entry),'utf8');
  check(desktop===read('main.wl'),'The archive must match the desktop input');
  const phone=read('mobile.wl');
  check(phone.includes('const MOBILE:bool=true')&&phone.includes('const GPU:bool=false'),'Unexpected narrow source');
  const slice=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+1));
  for(const [a,b] of [['output mode:', 'fn header()'],['fn drawBook(', 'fn objectView(']]){
    // Same business transitions and reading pages. GPU-only functions can follow the book.
    const shared=slice(phone,a,b).trim();
    check(shared.length>500&&desktop.includes(shared),'Variant sources disagree on shared state or text');
  }
  report.archiveMatches=true;
  const trees={baseline:join(tmp,'base'),candidate:join(tmp,'test')};
  for(const [key,dir] of Object.entries(trees)){
    mkdirSync(dir);
    run('tar',['-xf','-','-C',dir],{input:run('git',['archive',report[key],'src','lib','runtime','verify','package.json','LICENSE','NOTICE'])});
  }
  browser=await launch({developer:false,flags:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  for(const [name,src] of Object.entries({desktop,phone})){
    const mobile=name==='phone',width=mobile?390:1280,height=mobile?844:720;
    const x=mobile?16:76,shift=mobile?6:20;
    // One AST-sized edit per separately authored variant: update its overview title and inset.
    const header=slice(src,'fn header(){','fn controls(){');
    const before=header.split('\n').filter(l=>l.trim().startsWith('text(vec2('+x+'.0,12.0),'));
    check(before.length===1,'No unique header target');
    const after=before[0].replace(x+'.0,12.0',(x+shift)+'.0,12.0').replace(/"[^"]*"/,'"'+label+'"');
    check(after.includes(label)&&src.split(before[0]).length===2,'Ambiguous title edit');
    const edited=src.replace(before[0],after);
    const lines=src.split('\n');
    check(edited.split('\n').filter((line,i)=>line!==lines[i]).length===1,'Edit not local');
    report.builds[name]={filesEdited:1,linesEdited:1,objectsEdited:1,originalLineBytes:Buffer.byteLength(before[0]),editedLineBytes:Buffer.byteLength(after)};
    const results={}, large={}, adapted=mobile?adaptPhone(edited):null;
    for(const [version,dir] of Object.entries(trees)){
      const get=path=>import(pathToFileURL(join(dir,path)));
      const {compile}=await get('src/compile.mjs'),{webPage}=await get('src/web.mjs'),{validate}=await get('verify/index.mjs');
      for(const [variant,text] of Object.entries({original:src,edited,...(mobile?{adapted}:{})})){
        const id=version+'_'+variant;
        const wl=join(tmp,name+'.wl'),path=join(tmp,id+'.html');
        writeFileSync(wl,text);
        const compiled=compile(wl,{portable:true,verify:validate});
        check(compiled.proof?.ok,'Proof unavailable');
        const html=webPage(compiled);
        writeFileSync(path,html);
        report.builds[name][id]={verified:true,functions:compiled.proof.stats.functions,htmlBytes:Buffer.byteLength(html),wasmBytes:compiled.wasm.byteLength};
        results[id]=await exercise(path,{mobile,width,height,edited:variant!=='original'});
        if(!mobile)large[id]=await exercise(path,{mobile,width:1920,height:1080,edited:variant!=='original'});
        if(!mobile&&variant==='original'&&version==='candidate'){
          report.desktopScaledToPhone=await exercise(path,{mobile:false,width:390,height:844,quick:true});
        }
      }
    }
    const comparisons={},largeComparisons={};
    for(const [left,right,editing] of [['baseline_original','candidate_original',false],['baseline_edited','candidate_edited',false],
      ['candidate_original','candidate_edited',true],['baseline_original','baseline_edited',true]]){
      comparisons[left+'__'+right]=compare(results[left],results[right],editing,shift*width/(mobile?396:1280));
      if(!mobile)largeComparisons[left+'__'+right]=compare(large[left],large[right],editing,shift*1.5);
    }
    // Compare both edits against one another. A small raster variation on the
    // old compiler must remain visible in the evidence instead of disappearing
    // behind a looser per-pixel tolerance for the candidate.
    for(const group of mobile?[comparisons]:[comparisons,largeComparisons]){
      const old=group.baseline_original__baseline_edited,now=group.candidate_original__candidate_edited;
      check(now.changedBeyondTitle<=old.changedBeyondTitle&&now.outsideMax<=old.outsideMax,'Edit affected more pixels than baseline');
    }
    const {metrics,events}=results.candidate_edited;
    // Last three labels are pagination, then two navigation labels. Compare the full body in reading order.
    const pages=results.candidate_edited.frames.slice(1,6).map(({labels})=>labels.slice(0,-5).map(t=>t.text).join('').replace(/\s+/g,''));
    if(mobile){
      check(same(reading,pages)&&pages.every(text=>text.length>0),'Reading content differs across devices');
      report.reading={pagesMatched:pages.length,characters:pages.join('').length,
        desktopTextRuns:report.reading.desktopTextRuns,phoneTextRuns:metrics.reading.labels-5*pages.length};
      comparisons.baseline_adapted__candidate_adapted=compare(results.baseline_adapted,results.candidate_adapted,false,0);
      for(const [i,frame] of results.candidate_adapted.frames.entries()){
        const before=results.candidate_edited.frames[i];
        check(same(frame.state,before.state)&&same(frame.labels.map(t=>t.text),before.labels.map(t=>t.text)),'Reflow changed content');
      }
      report.adaptedContentAndStateMatched=results.candidate_adapted.frames.length;
      screen(results.candidate_adapted.metrics);
    }else {
      reading=pages;
      report.reading={desktopTextRuns:metrics.reading.labels-5*pages.length};
      report.views.desktopHD={viewport:[1920,1080],pointer:'mouse',events,edited:large.candidate_edited.metrics,comparisons:largeComparisons};
      screen(large.candidate_edited.metrics);
      screen(metrics);
    }
    report.views[name]={viewport:[width,height],pointer:mobile?'touch':'mouse',events,edited:metrics,...(mobile?{adapted:results.candidate_adapted.metrics}:{}),comparisons};
  }
  check(readFileSync(resolve(entry),'utf8')===desktop,'Input changed during observation');
  report.editControl='Exact pixel isolation failed in both engines on desktop. Count all differing RGB pixels beyond the title rectangle plus 3px. Require no larger count or maximum than the original engine and a maximum channel delta <=16 with coverage <=0.01% of a frame.';
  report.inputUnchanged=true;
  console.log(JSON.stringify(report,null,2));
} finally {
  try{await browser?.close()}finally{rmSync(tmp,{recursive:true,force:true})}
}

async function exercise(path,{mobile,width,height,edited=false,quick=false}){
  const page=await browser.page('about:blank');
  const frames=[],events=[];
  const tick=async()=>page.ev('(async()=>{wl.step(2);wl.frame(0);await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return wl.io.read()})()');
  const snap=async(kind,state)=>{
    const labels=await page.ev(`[...document.querySelectorAll('#hud text')].map(t=>{
      const r=t.getBoundingClientRect(),m=t.getScreenCTM(),size=parseFloat(getComputedStyle(t).fontSize)*Math.hypot(m.c,m.d);
      return {text:t.textContent,x:r.x,y:r.y,right:r.right,bottom:r.bottom,size,characters:t.getNumberOfChars()};
    })`);
    const img=png(await page.shot());
    check(img.width===width&&img.height===height&&labels.length>=5,'Wrong viewport or empty text');
    check((await page.ev('!wl.trap&&!document.querySelector("#trapmsg")?.textContent'))&&page.errors().length===0,'Runtime errors');
    frames.push({kind,state,labels,img});
  };
  const act=async(tag,x,y)=>{
    const [ax,ay]=await page.ev(`(()=>{const r=document.getElementById("gpu").getBoundingClientRect();return [r.x+r.width*${x}/${mobile?396:1280},r.y+r.height*${y}/720]})()`);
    if(mobile){
      await page.cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:ax,y:ay,id:1}]});
      await page.cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      for(const type of ['mousePressed','mouseReleased'])await page.mouse(type,ax,ay,{button:'left',clickCount:1});
    }
    events.push(tag);
    return tick();
  };
  try{
    await page.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<500,deviceScaleFactor:1});
    await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:5});
    await page.cdp('Network.enable');
    await page.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await page.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native'});
    await page.ready(45000);
    report.browser??=await page.ev('navigator.userAgent.match(/(?:Headless)?Chrome\\/[.0-9]+/)[0]');
    const initial=await tick();
    check(initial.mode===0&&!initial.reading,'Expected overview');
    await snap('overview',initial);
    const box=await page.ev('document.getElementById("gpu").getBoundingClientRect().toJSON()');
    if(quick)return metrics(frames,box);
    check(frames[0].labels.filter(t=>t.text===label).length===Number(edited),'Wrong title after build');
    for(let i=0;i<5;i++){
      const state=i===0?await act('open',mobile?345:1188,28):await act('next',mobile?313:850,676);
      check(state.reading&&state.page===i,'Page navigation failed');
      await snap('page'+(i+1),state);
    }
    const closed=await act('close',mobile?198:640,676);
    check(!closed.reading&&closed.mode===0,'Reading did not close');
    const play=await act('play',mobile?34:90,675);
    check(play.go&&play.chapter===1,'Play failed');
    const paused=await act('pause',mobile?34:90,675);
    check(!paused.go&&paused.chapter===1,'Pause failed');
    await snap('paused',paused);
    for(let mode=1;mode<=3;mode++){
      const key='Digit'+mode;
      await page.key(key,true);await page.key(key,false);events.push(key);
      const state=await tick();
      check(state.mode===mode,'Mode key failed');
      await snap('mode'+mode,state);
    }
    return {events,frames,metrics:metrics(frames,box)};
  }finally{await page.close()}
}

function screen({overview,reading,other}){
  for(const view of [overview,reading,other]){
    check(view.under12px===0&&view.outside===0&&view.possibleOverlaps===0,'Check size, bounds and overlaps '+JSON.stringify(view));
  }
}
function metrics(frames,box){
  const summarize=groups=>{
    const all=groups.flatMap(f=>f.labels);
    const sizes=all.map(t=>t.size).sort((a,b)=>a-b);
    const outside=all.filter(t=>t.x<box.x-1||t.y<box.y-1||t.right>box.right+1||t.bottom>box.bottom+1);
    const overlaps=groups.reduce((total,{labels})=>total+labels.reduce((n,a,i)=>n+labels.slice(i+1).filter(b=>
      Math.min(a.right,b.right)-Math.max(a.x,b.x)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>3).length,0),0);
    return {screens:groups.length,labels:all.length,minFontPx:round(sizes[0]),medianFontPx:round(sizes[Math.floor(sizes.length/2)]),
      under12px:sizes.filter(v=>v<12).length,outside:outside.length,possibleOverlaps:overlaps};
  };
  const visual=stats(frames[0].img.rgba);
  check(visual.std>10,'Almost blank frame');
  return {stagePx:[round(box.width),round(box.height)],overview:summarize(frames.slice(0,1)),overviewStdDev:visual.std,
    ...(frames.length>1?{reading:summarize(frames.slice(1,6)),other:summarize(frames.slice(6))}:{})};
}

function compare(a,b,editing,shift){
  check(same(a.events,b.events),'Event order changed');
  let differences=0,unintended=0,outsideMax=0,unrelatedMax=0,changedTitles=0;
  const comparisons=[];
  for(let i=0;i<a.frames.length;i++){
    const left=a.frames[i],right=b.frames[i];
    check(left.kind===right.kind&&same(left.state,right.state),'Output state changed at '+left.kind);
    check(left.labels.length===right.labels.length,'Label count changed');
    const changed=right.labels.flatMap((t,j)=>same(t,left.labels[j])?[]:[j]);
    const title=editing&&['overview','paused'].includes(left.kind);
    check(changed.length===Number(title),'Unexpected text/layout changes at '+left.kind);
    if(title){
      const old=left.labels[changed[0]],next=right.labels[changed[0]];
      check(next.text===label&&Math.abs(next.x-old.x-shift)<0.5&&old.y===next.y,'Title movement failed');
      changedTitles++;
      const {width,height}=left.img;
      const bounds=[Math.floor(Math.min(old.x,next.x))-3,Math.floor(old.y)-3,Math.ceil(Math.max(old.right,next.right))+3,Math.ceil(old.bottom)+3];
      for(let k=0;k<width*height;k++){
        const x=k%width,y=Math.floor(k/width),p=k*4;
        if(left.img.rgba[p]===right.img.rgba[p]&&left.img.rgba[p+1]===right.img.rgba[p+1]&&left.img.rgba[p+2]===right.img.rgba[p+2])continue;
        differences++;
        if(x<bounds[0]||x>bounds[2]||y<bounds[1]||y>bounds[3]){unintended++;
          for(let c=0;c<3;c++)outsideMax=Math.max(outsideMax,Math.abs(left.img.rgba[p+c]-right.img.rgba[p+c]));
        }
      }
    } else {
      const d=diff(left.img.rgba,right.img.rgba);
      unrelatedMax=Math.max(unrelatedMax,d.max);
      comparisons.push(d.pctOver16);
    }
  }
  // A strict zero-difference edit probe failed in both compilers. Keep the exact counts,
  // require equal-or-smaller impact than baseline and bound magnitude and coverage as well.
  if(editing)check(differences>unintended&&outsideMax<=16&&unintended<=a.frames[0].img.width*a.frames[0].img.height*0.0001,'Title edit spread too far');
  check(Math.max(...comparisons)<=0.01,'Unexpected pixel difference outside edited screens');
  return {statesMatched:a.frames.length,changedTitles,changedTitlePixels:differences-unintended,changedBeyondTitle:unintended,outsideMax,
    unchangedFrames:comparisons.length,maxChannelDifference:unrelatedMax,maxPercentOver16:Math.max(...comparisons)};
}

function adaptPhone(src){
  // Enforce the font floor after applying authored diagram scale. Preserve geometry and hit targets.
  const scales={map:0.821,diagram:0.395};
  const updated=src.split('\n').map(line=>line.includes('text(')?line.replace(/,\(([0-9.]+)\)\*(map|diagram)Scale\(\),/g,
    (all,value,scale)=>Number(value)*scales[scale]<12.25?',12.25,':all):line).join('\n').replace('if n==6 {11.4}', 'if n==6 {12.25}');
  const lines=src.split('\n');
  report.phoneAdaptation={extraFiles:0,furtherLinesEdited:updated.split('\n').filter((t,i)=>t!==lines[i]).length,minimumDesignSize:12.25};
  return updated;
}
