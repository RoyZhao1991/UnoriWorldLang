// Differential verification. Readbacks and screenshots deliberately stay
// outside all timing harnesses. Only digests and small observations survive.
import {strict as assert} from 'node:assert';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {launch} from '../../browser.mjs';
import {observe} from '../../orbit-peer/observe.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {png} from '../../../src/image.mjs';
import {cases} from './fixtures.mjs';
// Optional test-only transport for large single-message CDP screenshots.
if(process.env.EXTERNAL_WS)globalThis.WebSocket=createRequire(import.meta.url)('ws');

const hash=v=>createHash('sha256').update(v).digest('hex');
const signal=[
  [1,{},[]],[3,{trim:2},['ArrowRight','ArrowUp','ArrowUp']],
  [1,{},['ArrowRight','ArrowDown']],[1,{trim:-1},['ArrowLeft','ArrowUp']],
  [1,{},['Digit0']]
];
const heat=[
  [1,{}],[240,{offset:25}],[311,{raised:true}],[23,{raised:false,closed:true}],
  [90,{closed:false,off:true}],[21,{paused:true}],[10,{paused:false,off:false}]
];

async function step(ticks,change,thermal){
  function control(nodes,id){
    for(const node of nodes??[]){
      if(node.control===id)return node.id;
      const child=control(node.nodes,id);
      if(child)return child;
    }
  }
  for(const [id,value] of Object.entries(change)){
    if(id==='paused')continue;
    const target=document.getElementById('field-'+control(wl.prog.meta.presentation.chapters[0].nodes,id));
    if(!target)throw Error('Missing control '+id);
    if(typeof value==='boolean'){
      if(target.checked!==value)target.click();
    }else{
      target.value=String(value);
      for(const event of ['input','change'])target.dispatchEvent(new Event(event,{bubbles:true}));
    }
  }
  await wl.step(ticks);
  // Also capture a fresh canvas while simulation is paused.
  if(thermal)wl.renderer.redraw();
  const drawn=wl.frame(0);
  if(thermal&&!drawn)throw Error('missing requested redraw at '+JSON.stringify(change));
  if(wl.trap)throw Error('frame trapped');
  let image;
  if(thermal){
    const {device}=wl.renderer,canvas=document.querySelector('canvas');
    if(device.adapterInfo.isFallbackAdapter)throw Error('No hardware adapter');
    image=await readOrbit(device,canvas.width,canvas.height);
    image.extent=[canvas.width,canvas.height];
    image.samples=orbitSamples;
    globalThis.orbitPixels=null;
  }
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const {outputs,values}=wl.io.state();
  const points=wl.io.chart(thermal?'trace':'bands')?.points;
  const text=id=>document.querySelector('[data-id="'+id+'"]')?.textContent;
  const chart=document.querySelector(thermal?'[data-id="trace"]':'[data-id="bands"]');
  const layout=Array.from(chart.querySelectorAll('*'),el=>{
    const {x,y,width,height}=el.getBoundingClientRect();
    return [x,y,width,height];
  });
  return {hash:wl.hash(),outputs,values,image,points,caption:text(thermal?'caption':'reading'),
    layout,markup:chart.innerHTML,
    tags:thermal?['hotTag','coldTag'].map(wl.io.callout):null,issues:wl.io.diagnose()};
}
// CDP's WebSocket may stall on a multi-megabyte message. Preserve every
// pixel at scale one. Never resize the viewport or advance the simulation.
async function capture(p,width,height){
  const strips=[],rows=Math.max(1,Math.floor(524288/width));
  for(let y=0;y<height;y+=rows){
    const h=Math.min(rows,height-y);
    const clip={x:0,y,width,height:h,scale:1};
    const {data}=await p.cdp('Page.captureScreenshot',{format:'png',clip});
    const image=png(Buffer.from(data,'base64'));
    assert.deepEqual([image.width,image.height],[width,h]);
    strips.push(image.rgba);
  }
  return Buffer.concat(strips);
}
async function read(browser,path,size,thermal,count,reference,compare){
  const p=await browser.page('about:blank');
  try{
    const [width,height]=size;
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    if(thermal)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native'});
    await p.ready(45000);
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))).then(()=>true)');
    const frames=[];
    for(const [ticks,inputs,keys=[]] of thermal?heat:signal){
      for(const key of keys){await p.key(key,true);await p.key(key,false);}
      if('paused' in inputs&&await p.ev('wl.io.state().values.paused')!==inputs.paused){
        await p.key('Space',true);await p.key('Space',false);
      }
      const sample=await p.ev('('+step+')('+ticks+','+JSON.stringify(inputs)+','+thermal+')');
      assert.deepEqual(sample.issues,[]);
      assert.ok(sample.caption);
      for(const [k,v] of Object.entries(inputs))assert.equal(sample.values[k],v,k);
      if(thermal){
        assert.deepEqual(sample.image.extent,size);
        assert.equal(sample.image.samples,4);
        assert.equal(sample.outputs.fault,false);
        assert.ok(sample.image.peak>0);
        assert.ok(sample.tags.every(t=>t.status==='placed'));
        assert.equal(sample.points.length,count+1);
        for(let i=0;i<=count;i++){
          const pair=i?sample.outputs['lag'+i]:[sample.outputs.hot,sample.outputs.cold];
          assert.deepEqual(sample.points[count-i].values.map(Number),pair);
        }
      }else{
        assert.equal(sample.points.length,count);
        assert.equal(sample.outputs.level,sample.values.trim+sample.outputs.gain);
      }
      const first=thermal?null:png(await p.shot());
      // Native form controls may still be painting after two animation
      // frames. Record their change region separately, on a fixed step.
      const region=await p.ev(`(async()=>{
        await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished));
        await new Promise(done=>setTimeout(done,250));
        return Array.from(document.querySelectorAll('input'),e=>{
          const {x,y,width,height}=e.getBoundingClientRect();
          return [e.id,x,y,width,height];
        });
      })()`);
      const tiled=thermal&&process.env.STRIPS==='1';
      const raw=tiled?await capture(p,width,height):await p.shot();
      const display=tiled?{width,height,rgba:raw}:png(raw);
      let diff;
      if(!compare)reference.push(raw);
      else if(!reference[frames.length].equals(raw)){
        const a=tiled?reference[frames.length]:png(reference[frames.length]).rgba,b=display.rgba;
        let left=width,right=0,top=height,bottom=0,n=0,peak=0;
        for(let i=0;i<a.length;i+=4){
          const gap=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]),Math.abs(a[i+3]-b[i+3]));
          if(!gap)continue;
          peak=Math.max(peak,gap);
          const x=(i>>2)%width,y=Math.floor((i>>2)/width);
          n++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        if(n)diff={peak,n,left,right,top,bottom,region};
      }
      assert.deepEqual([display.width,display.height],size);
      if(first&&!Buffer.from(first.rgba.buffer,first.rgba.byteOffset,first.rgba.byteLength).equals(display.rgba)){
        let left=width,right=0,top=height,bottom=0,n=0;
        for(let i=0;i<first.rgba.length;i+=4){
          if([0,1,2,3].every(k=>first.rgba[i+k]===display.rgba[i+k]))continue;
          const x=(i>>2)%width,y=Math.floor((i>>2)/width);
          n++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        console.error(JSON.stringify({path:path.split('/').pop(),thermal,count,size,frame:frames.length,
          first:hash(first.rgba),last:hash(display.rgba),n,left,right,top,bottom,region}));
      }
      frames.push({sample,page:hash(display.rgba),diff});
    }
    if(!thermal)assert.equal(frames[1].sample.outputs.gain,2);
    assert.deepEqual(p.errors(),[]);
    assert.deepEqual(await p.ev('wl.renderer?.errors ?? []'),[]);
    return frames;
  }finally{await p.close();}
}

const temp=mkdtempSync(join(tmpdir(),'wl-static-lists-'));
try{
  const browser=await launch({width:1920,height:1080,developer:false});
  try{
    for(const c of cases()){
      if(process.argv[2]&&process.argv[2]!==c.name)continue;
      if(process.env.COUNT&&Number(process.env.COUNT)!==c.count)continue;
      const thermal=c.name==='thermal-history';
      const pages=['flat','rows'].map(k=>{
        const file=join(temp,k+'.html');
        const built=compile(c.path,{portable:true,readFile:p=>p===c.path?c[k]:defaultRead(p)});
        writeFileSync(file,webPage(built));
        return file;
      });
      for(const size of [[1920,1080],[3840,2160]]){
        if(process.env.WIDTH&&size[0]!==Number(process.env.WIDTH))continue;
        const frames=[],reference=[],order=process.env.AA?[0,1,1,0]:[0,1];
        for(const idx of order)frames.push(await read(browser,pages[idx],size,thermal,c.count,reference,frames.length));
        const checks=frames[0].map(({sample},i)=>{
          const {hash:state,image,...rest}=sample;
          for(const batch of frames.slice(1))assert.deepEqual(batch[i].sample,sample);
          const pages=frames.map(batch=>({sha:batch[i].page,diff:batch[i].diff}));
          if(pages.some(p=>p.diff))process.exitCode=1;
          return {state,image,pages,story:hash(JSON.stringify(rest))};
        });
        console.log(JSON.stringify({name:c.name,count:c.count,size,order,checks}));
      }
    }
  }finally{await browser.close();}
}finally{rmSync(temp,{recursive:true,force:true});}
