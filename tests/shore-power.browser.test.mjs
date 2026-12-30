import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
import {observe} from './orbit-peer/observe.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';

const dir=join(ROOT,'examples/shore-power');
const shots=process.env.WL_SHORE_SHOTS;
const dimensions=[[1280,720],[390,844],[1920,1080],[3840,2160]];
const cases=[['start',60,{}],['full',40,{move:0}],['peak',360,{move:74}],
  ['film',42,{coating:true}],['open',1,{gap:true,coating:false}],
  ['edge',12,{move:100,gap:false}],['rejoin',75,{move:20,sourceV:36}],
  ['source',115,{sourceV:0}],['return',100,{sourceV:24,move:25}]];

async function shot(steps,inputs){
  for(const [id,target] of Object.entries(inputs)){
    const el=document.getElementById('field-'+id);
    if(!el)throw Error('missing '+id);
    if(typeof target==='boolean'){
      if(el.checked!==target)el.click();
    }else{
      el.value=String(target);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
  const {device}=wl.renderer,canvas=document.querySelector('canvas');
  if(wl.step(steps)||!wl.frame(0))throw Error('failed to present frame');
  const image=await readOrbit(device,canvas.width,canvas.height);
  const {values:v,outputs:o}=wl.io.state();
  const ref=wl.io.imprint('dial');
  const get=id=>document.querySelector('[data-id="'+id+'"]');
  const meter=get('meter');
  const [{addr}]=wl.prog.meta.layoutFits;
  const fit=[...new Float32Array(wl.prog.mem.buffer,addr,4)];
  globalThis.source??=meter;
  const rects=['meter','hint','power','move','sourceV','actions','temps'].map(id=>{
    const {x,y,width,height}=get(id).getBoundingClientRect();
    return [x,y,width,height];
  });
  const voltage=get('sourceV').querySelector('label');
  const bounds=voltage.getBoundingClientRect(),slider=get('sourceV').querySelector('input').getBoundingClientRect();
  return {v,o,ref,rects,fit,issues:wl.io.diagnose(),chart:wl.io.chart('temps')?.points,
    voltageLabel:voltage.textContent,overlap:bounds.right>slider.x+.1&&bounds.bottom>slider.y+.1,
    meter:meter.textContent,reading:get('power').textContent,stable:source===meter,
    width:canvas.width,height:canvas.height,image,samples:orbitSamples,
    fallback:device.adapterInfo.isFallbackAdapter};
}
async function open(b,w,h,path,manual=true){
  const p=await b.page('about:blank');
  await p.cdp('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  if(manual)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
  await p.cdp('Page.navigate',{url:pathToFileURL(path).href+(manual?'?manual=1&quality=native':'')});
  await p.ready(45000);
  await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
  return p;
}
async function checkFonts(p){
  await p.cdp('DOM.enable');
  await p.cdp('CSS.enable');
  const {root}=await p.cdp('DOM.getDocument');
  // The control uses weight 520, which selects the available 550 face.
  for(const [selector,face] of [['[data-run=hot]','C'],['[data-id=hint]','B'],['[data-id=sourceV] label','C'],['h1','C']]){
    const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert.ok(nodeId,selector);
    const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId});
    const used=fonts.filter(f=>f.glyphCount);
    assert.ok(used.length&&used.every(f=>f.isCustomFont&&f.postScriptName==='UnoriSans02-'+face),selector+' '+JSON.stringify(used));
  }
}
function check(r,w,h,changes){
  assert.equal(r.voltageLabel,'电源  0–36 V');
  assert.equal(r.overlap,false);
  assert.equal(r.stable,true);
  assert.deepEqual([r.width,r.height,r.fallback,r.samples],[w,h,false,4]);
  assert.deepEqual(r.issues,[]);
  assert.ok(r.image.coverage>0&&r.image.peak>0);
  assert.equal(r.o.status,0);
  assert.equal(r.ref.text,String(r.o.degree));
  assert.ok(r.meter.includes(r.ref.text));
  assert.ok(r.reading.includes(r.o.loss.toFixed(2)+' W'));
  assert.ok(r.reading.includes(r.o.amperes.toFixed(2)+' A'));
  const [x,y,width,height]=r.fit.map((v,i)=>v*(i%2?h:w));
  assert.ok(width>0&&height>0&&Math.abs(width-2*height)<.001);
  for(const [l,t,a,b] of r.rects)assert.ok(x+width<=l+.01||x>=l+a-.01||y+height<=t+.01||y>=t+b-.01);
  for(const [id,v] of Object.entries(changes))assert.equal(r.v[({move:'slide',sourceV:'voltage',coating:'isolate',gap:'release'})[id]],v);
  for(const [x,y,width,height] of r.rects)assert.ok(x>=0&&y>=0&&x+width<=w+.1&&y+height<=h+.1,JSON.stringify(r.rects));
  assert.equal(r.chart.length,9);
  for(const [i,row] of r.chart.entries()){
    const data=['inlet','outlet'].map(k=>r.o['history-record-'+k+'-'+(480-i*60)]);
    assert.deepEqual(row.values.map(Number),data);
    assert.deepEqual(row.text,data.map(x=>x.toFixed(1)));
  }
  assert.deepEqual(r.chart[8].values.map(Number),[r.o.inlet,r.o.outlet]);
}
test('shore power · offline controls, font, 3D dial, live chart and native HDR equivalence',async t=>{
  const scratch=mkdtempSync(join(tmpdir(),'wl-shore-'));
  t.after(()=>rmSync(scratch,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const publish=(name,opt,release=false)=>{
    const src=join(scratch,name+'.html');
    const c=compile(join(dir,'main.wl'),{portable:true,opt,release,assetNotices:[readFileSync(join(dir,'fonts/OFL.txt'),'utf8')]});
    writeFileSync(src,webPage(c));
    return src;
  };
  const versions=[publish('reference',false),publish('optimized',true)];
  const proof=[];
  for(const [w,h] of dimensions){
    const frames=[];
    for(const path of versions){
      const p=await open(b,w,h,path);
      const batch=[];
      try{
        for(const [name,steps,inputs] of cases){
          const r=await p.ev('('+shot+')('+steps+','+JSON.stringify(inputs)+')');
          if(shots&&path===versions[0]&&w<=1280){
            writeFileSync(join(shots,'shore-'+w+'-'+name+'.json'),JSON.stringify(r));
            if(['start','peak','film','open'].includes(name))writeFileSync(join(shots,'shore-'+w+'-'+name+'.png'),await p.shot());
          }
          check(r,w,h,inputs);
          if(name==='start')await checkFonts(p);
          if(name==='peak')assert.ok(Math.abs(r.o.loss-36)<.001);
          if(name==='film')assert.ok(!r.o.active&&r.o.thermalArea>0);
          if(name==='edge'||name==='open')assert.equal(r.o.thermalArea,0);
          batch.push({name,image:r.image,state:digest(Buffer.from(JSON.stringify([r.v,r.o]))),
            text:r.ref.text,box:r.ref.box,fit:r.fit,reading:r.reading,meter:r.meter});
        }
      }finally{await p.close();}
      frames.push(batch);
    }
    assert.deepEqual(frames[1],frames[0]);
    assert.ok(new Set(frames[0].map(r=>r.image.hdr)).size>=6);
    proof.push({w,h,frames:frames[0]});
    t.diagnostic(JSON.stringify({w,h,checked:cases.length}));
  }
  const prod=await open(b,1280,720,publish('release',true,true),false);
  try{
    assert.equal(await prod.ev('!!wl.prog'),false);
    await prod.ev('document.getElementById("field-coating").click()');
    assert.ok(await prod.until('wl.io.state().outputs.note===1',8000));
    await prod.ev('document.getElementById("field-gap").click()');
    assert.ok(await prod.until('wl.io.state().outputs.note===2',8000));
    await checkFonts(prod);
  }finally{await prod.close();}
  if(shots)writeFileSync(join(shots,'shore-sequence.json'),JSON.stringify(proof,null,2)+'\n');
});
