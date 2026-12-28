// node tests/form-order.compare.mjs before.wl after.wl [new-report.json]
// Same-art optimization check. Both programs use 60 Hz and the live glyph
// bindings. This is an internal regression test, not an industry ranking.
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {observe} from './orbit-peer/observe.mjs';
import {digest} from './scatter-beam.mjs';

const [a,b,file,...extra]=process.argv.slice(2);
assert.ok(a&&b&&!extra.length,'usage: node tests/form-order.compare.mjs before.wl after.wl [new-report.json]');
assert.ok(!file||!existsSync(file),'choose a new file for this experiment');
const spec={
  // Gold, material change, flight, lift, free fall, glass, surface change,
  // knot, live reading and recovery. Each window ENDS at the named beat.
  beats:[72,212,334,369,394,584,692,890,1123,1356],warm:4,count:12,
  widths:[1920,3840],order:['before','after','after','before'],
  row:['cpuSubmitMs','totalFenceMs'],
  scope:'Internal single-frame latency, one tick and draw to queue completion. Includes WL and DOM updates, not compositor presentation. No batched throughput.',
  quality:'New isolated pages with WebGPU copy access. Exact linear HDR and SDR canvas bytes, public values and outputs, HUD text, layout, chart series and imprint bindings. No DOM pixel readback on timing pages.'
};
if(process.env.WL_REVERSE==='1')spec.order=['after','before','before','after'];
function build(path){
  const p=resolve(path),bytes=readFileSync(p),start=performance.now();
  const c=compile(p,{portable:true});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.meta.tick,Math.fround(1/60));
  assert.equal(c.meta.universe.adaptive,false);
  const page=webPage(c);
  return {page,info:{compileAndPackageMs:performance.now()-start,source:digest(bytes),wasm:digest(c.wasm),page:digest(page)}};
}

// Serialized into each fresh page. The quality pass and the timing pass
// issue exactly the same ticks and draws, including the unmeasured prefix.
async function play({beats,warm,count},quality){
  const canvas=document.querySelector('canvas'),{width,height}=canvas;
  const {device}=wl.renderer,q=device.queue;
  const {vendor,architecture,isFallbackAdapter}=device.adapterInfo;
  const packed=device.features.has('rg11b10ufloat-renderable');
  const adapter={vendor,architecture,isFallbackAdapter,packed,width,height,agent:navigator.userAgent};
  if(isFallbackAdapter||!packed||wl.renderScale!==1)throw Error('Requires hardware WebGPU in native packed HDR mode');
  if(quality!==(typeof globalThis.readOrbit==='function'))throw Error('Unexpected instrumentation');
  const check=()=>{
    if(wl.trap||wl.lost||wl.renderer.errors.length||!wl.renderer.alive||
      wl.renderScale!==1||canvas.width!==width||canvas.height!==height)
      throw Error(JSON.stringify([wl.trap,wl.lost,wl.renderer.errors,wl.renderScale,canvas.width,canvas.height]));
  };
  const draw=()=>{
    if(wl.step(1)||!wl.frame(0))throw Error('Expected synchronous simulation and a fresh frame');
  };
  function inspect(beat){
    check();
    const {values,outputs}=wl.io.state();
    if(outputs.beat!==beat||outputs.status!==0||outputs.fault)throw Error('Wrong state at '+beat);
    const issues=wl.io.diagnose();
    if(issues.length)throw Error(JSON.stringify(issues));
    const glyphs=['shape','order','figure'].map(id=>{
      const {status,points,text,box,fit}=wl.io.imprint(id);
      if(status!==1||points!==12288)throw Error('Unexpected imprint '+id);
      return {id,points,text,box,fit};
    });
    if(glyphs[2].text!==String(outputs.degree))throw Error('Stale reading at '+beat);
    const labels=['copy','finish','reading','bottom','trace'].map(id=>{
      const el=document.querySelector('[data-id="'+id+'"]');
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      if(!(w>0&&h>0&&x>=0&&y>=0&&x+w<=width+.1&&y+h<=height+.1))throw Error('Clipped '+id);
      return {id,text:el.textContent,box:[x,y,w,h]};
    });
    const chart=wl.io.chart('trace').points.map(p=>[p.text,p.values]);
    return {beat,values,outputs,hud:{glyphs,labels,chart}};
  }
  const records=[];
  let tick=wl.io.state().outputs.beat;
  if(tick!==0)throw Error('Manual clock was not at zero');
  for(const beat of beats){
    const skip=beat-tick-warm-count;
    if(skip<0||wl.step(skip))throw Error('Invalid advance');
    for(let i=0;i<warm;i++)draw();
    await q.onSubmittedWorkDone();
    const rows=[];
    let image;
    for(let i=0;i<count;i++){
      const start=performance.now();
      draw();
      const submitted=performance.now();
      // Canvas texture is only fresh until we yield. Encode both copies now.
      if(quality&&i===count-1){
        image=await globalThis.readOrbit(device,width,height);
        image.samples=globalThis.orbitSamples;
        globalThis.orbitPixels=null;
      }
      await q.onSubmittedWorkDone();
      if(!quality)rows.push([submitted-start,performance.now()-start]);
    }
    records.push({...inspect(beat),rows,image});
    tick=beat;
  }
  return {adapter,records};
}

async function visit(browser,width,id,path,quality){
  const height=width*9/16,p=await browser.page('about:blank');
  try{
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    if(quality)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
    const start=performance.now();
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native'});
    await p.ready(60000);
    const bootMs=performance.now()-start;
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
    const {adapter,records}=await p.ev('('+play+')('+JSON.stringify(spec)+','+quality+')',90000);
    assert.deepEqual([adapter.width,adapter.height],[width,height]);
    assert.deepEqual(p.errors(),[]);
    assert.deepEqual(records.map(r=>r.beat),spec.beats);
    const rows=[],endpoints=records.map(({beat,values,outputs,hud,image,rows:window})=>{
      if(quality){
        assert.equal(image.samples,4);
        assert.equal(image.hdrFormat,'rg11b10ufloat');
        assert.ok(image.coverage>0&&image.peak>0&&Number.isFinite(image.peak));
        for(const field of ['hdr','rgba'])assert.match(image[field],/^[a-f0-9]{64}$/);
      }else{
        assert.equal(window.length,spec.count);
        for(const [cpu,total] of window)assert.ok(cpu>=0&&total>=cpu&&total>0);
        rows.push(...window);
      }
      return {beat,state:digest(JSON.stringify({values,outputs})),hud:digest(JSON.stringify(hud)),...(quality?{image}:{})};
    });
    console.error(width,id,quality?'checked':'timed');
    return {id,adapter,bootMs,endpoints,rows};
  }finally{await p.close();}
}

function stats(xs){
  const a=xs.slice().sort((x,y)=>x-y),n=a.length;
  const quantile=q=>a[Math.ceil(n*q)-1];
  return {n,mean:a.reduce((s,x)=>s+x,0)/n,p50:(a[(n-1)>>1]+a[n>>1])/2,p95:quantile(.95),p99:quantile(.99)};
}
function summarize(rows){
  return {cpu:stats(rows.map(r=>r[0])),latency:stats(rows.map(r=>r[1])),wait:stats(rows.map(r=>r[1]-r[0]))};
}
const before=build(a),after=build(b);
const report={utc:new Date().toISOString(),spec,inputs:{before:before.info,after:after.info},results:{}};
const dir=mkdtempSync(join(tmpdir(),'wl-form-compare-'));
let browser;
try{
  const paths={before:join(dir,'before.html'),after:join(dir,'after.html')};
  for(const x of [before,after])writeFileSync(x===before?paths.before:paths.after,x.page);
  browser=await launch({width:1920,height:1080,developer:false});
  // Do not time a failed visual candidate, even at a different resolution.
  for(const w of spec.widths){
    const base=await visit(browser,w,'before',paths.before,true);
    const opt=await visit(browser,w,'after',paths.after,true);
    assert.deepEqual(base.adapter,opt.adapter);
    for(const [i,e] of base.endpoints.entries()){
      const t=opt.endpoints[i];
      for(const key of ['state','hud','image'])assert.deepEqual(t[key],e[key],w+' '+key+' mismatch at beat '+e.beat);
    }
    for(const field of ['hdr','rgba'])assert.equal(new Set(base.endpoints.map(e=>e.image[field])).size,spec.beats.length);
    report.results[w]={adapter:base.adapter,quality:base.endpoints,runs:[]};
  }
  for(const w of spec.widths){
    const target=report.results[w];
    for(const id of spec.order){
      const {adapter,bootMs,endpoints,rows}=await visit(browser,w,id,paths[id],false);
      assert.deepEqual(adapter,target.adapter);
      assert.deepEqual(endpoints,target.quality.map(({image,...e})=>e));
      target.runs.push({id,bootMs,rows,summary:summarize(rows)});
    }
    target.summary=Object.fromEntries(['before','after'].map(id=>[id,summarize(target.runs.filter(x=>x.id===id).flatMap(x=>x.rows))]));
    console.log(JSON.stringify({width:w,...target.summary}));
  }
  if(file)writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}finally{
  try{await browser?.close();}finally{rmSync(dir,{recursive:true,force:true});}
}
