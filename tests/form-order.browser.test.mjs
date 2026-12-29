import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
import {png} from '../src/image.mjs';

const file=join(ROOT,'examples/form-order/main.wl');
function observe(){
  const {outputs:o,values:v}=wl.io.state();
  const get=id=>document.querySelector('[data-id="'+id+'"]');
  const refs=['shape','order','figure'].map(n=>wl.io.imprint(n));
  const nodes=['finish','accel','copy','reading','bottom','trace'].map(get);
  globalThis.keep??=nodes;
  const rects=nodes.filter(n=>n.getBoundingClientRect().width).map(n=>{
    const {x,y,width,height}=n.getBoundingClientRect();return [x,y,width,height];
  });
  return {o,v,issues:wl.io.diagnose(),refs,read:get('reading').textContent,rects,
    chart:o.wide?wl.io.chart('trace')?.points:[],same:keep.every((n,i)=>n===nodes[i])};
}
function check(s,w,h){
  assert.equal(s.same,true);
  assert.equal(s.o.status,0);
  assert.equal(s.o.fault,false);
  assert.deepEqual(s.issues,[]);
  assert.deepEqual(s.refs.map(r=>r.text),['形','序',String(s.o.degree)]);
  assert.equal(s.refs[2].path,'{outputs.degree}');
  assert.ok(s.read.includes(s.o.cold.toFixed(1)+' °C'));
  assert.equal(s.o.degree,Math.round(s.o.hot));
  assert.equal(s.o.wide,w/h>1.1);
  for(const r of s.refs)assert.ok(r.status===1&&r.points===12288&&r.profile===true&&r.field===768);
  assert.ok(s.refs[0].fit[3]>0);
  for(const [x,y,a,b] of s.rects)assert.ok(x>=0&&y>=0&&x+a<=w+.1&&y+b<=h,JSON.stringify(s.rects));
  if(s.o.wide){
    assert.equal(s.chart.length,9);
    for(let i=0;i<=8;i++){
      const values=['hot','cold'].map(key=>s.o['history-record-'+key+'-'+(480-i*60)]);
      assert.deepEqual(s.chart[i].values.map(Number),values);
      assert.deepEqual(s.chart[i].text,values.map(v=>v.toFixed(1)));
    }
    assert.deepEqual(s.chart[8].values.map(Number),[s.o.hot,s.o.cold]);
  }
}
// Evaluate the real screenshot, excluding the controls, reference bead,
// chart and page chrome. Measure how many distinct fragments are lit.
function colors(raw,rects){
  const {width:w,height:h,rgba}=png(raw),tall=w<h;
  const edge=Math.ceil(Math.max(...rects.map(b=>tall?b[1]+b[3]:b[0]+b[2])));
  let gold=0,blue=0,glow=0,xsum=0,ysum=0;
  for(let y=tall?edge:Math.ceil(h*.12);y<h*.9;y++)for(let x=tall?.12*w|0:edge;x<w*(tall?.77:.87);x++){
    const i=(w*y+x)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    if(r>155&&r>1.15*b&&g>75)gold++;
    if(g>140&&b>135&&g>r+16)blue++;
    if(g>146||r>170){glow++;xsum+=x;ysum+=y;}
  }
  assert.ok(glow>w*h*.0015,JSON.stringify({w,h,glow}));
  return {gold,blue,glow,center:[Math.round(xsum/glow),Math.round(ysum/glow)]};
}
async function click(p,selector,f=.5){
  const [x,y]=await p.ev('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return [r.x+r.width*'+f+',r.y+r.height*.5]})()');
  for(const type of ['mousePressed','mouseReleased'])await p.mouse(type,x,y,{buttons:type==='mousePressed'?1:0,button:'left',clickCount:1});
}
async function offline(b,w,h,src,manual){
  const p=await b.page('about:blank');
  await p.cdp('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(src).href+(manual?'?manual=1&quality=native':'')});
  await p.ready(45000);
  await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
  await p.cdp('DOM.enable');
  await p.cdp('CSS.enable');
  const {root}=await p.cdp('DOM.getDocument');
  const expected={'[data-run=shape]':'C','[data-run=order]':'C','[data-run=value]':'C','h1':'C','[data-id=auto]':'C',
    '[data-id=copy] span:first-child':'B',...(w>h?{'[data-id=trace] svg text':'C'}:{})};
  for(const [selector,weight] of Object.entries(expected)){
    const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert.ok(nodeId,selector);
    const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId});
    const hits=fonts.filter(f=>f.glyphCount);
    assert.ok(hits.length&&hits.every(f=>f.isCustomFont&&f.postScriptName==='UnoriSans02-'+weight),selector+' '+JSON.stringify(hits));
  }
  return p;
}
test('form/order: offline moving type, readout, history, contact, appearance, motion and pause',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-form-')),src=join(dir,'manual.html'),release=join(dir,'release.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const make=release=>webPage(compile(file,{portable:true,release,assetNotices:[readFileSync(join(ROOT,'examples/form-order/fonts/OFL.txt'),'utf8')]}));
  writeFileSync(src,make(false));writeFileSync(release,make(true));
  for(const [w,h] of [[1280,720],[390,844]]){
    const p=await offline(b,w,h,src,true);
    try{
      const device=await p.ev('(()=>{const {vendor,architecture,isFallbackAdapter}=wl.renderer.device.adapterInfo;const {width,height}=document.querySelector("canvas");return {vendor,architecture,isFallbackAdapter,width,height}})()');
      assert.deepEqual([device.width,device.height,device.isFallbackAdapter],[w,h,false]);
      const shots=[];
      const inspect=async(n,tag)=>{
        await p.ev('wl.step('+n+');wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone().then(()=>true)');
        await b.wait(100);
        const s=await p.ev('('+observe+')()');
        check(s,w,h);
        if(tag){
          const raw=await p.shot(),proof=colors(raw,s.rects);
          if(process.env.WL_FORM_SHOTS)writeFileSync(join(process.env.WL_FORM_SHOTS,'order-'+w+'-'+tag+'.png'),raw);
          shots.push({tag,beat:s.o.beat,degree:s.o.degree,coating:s.o.coating,flight:s.o.flight,excursion:s.o.excursion,
            ...proof,sha256:digest(raw)});
        }
        return s;
      };
      const first=await inspect(72,'metal');
      assert.equal(first.o.excursion,0);
      assert.ok(first.o.ballY<0&&shots[0].gold>100);
      const spread=await inspect(297,'drift');
      assert.ok(spread.o.excursion>1&&spread.o.force>0&&spread.o.reference<0);
      const drop=await inspect(14);
      assert.equal(drop.o.mode,0);
      assert.ok(drop.o.reference<0&&drop.o.force===drop.o.reference);
      const second=await inspect(201,'glass');
      assert.ok(second.o.excursion===0&&shots.at(-1).blue>100);
      const orbit=await inspect(306,'ring');
      assert.equal(orbit.o.power,0);
      await inspect(197);
      const number=await inspect(36,'reading');
      assert.ok(shots.at(-1).blue>100);
      assert.equal(new Set(shots.map(q=>q.sha256)).size,shots.length);
      assert.equal(number.refs[0].reads,first.refs[0].reads);
      await click(p,'#field-contact');
      const gap=await inspect(1);assert.deepEqual([gap.o.area,Math.abs(gap.o.flow),gap.v.gap],[0,0,true]);
      await click(p,'#field-contact');
      const back=await inspect(1);assert.ok(back.o.area>0);
      await click(p,'#story .nav button.resume');
      const pause=await inspect(44);assert.ok(pause.v.paused);
      assert.equal(pause.o.beat,back.o.beat);
      for(const [i,id] of ['alloy','quartz','wave'].entries()){
        await click(p,'[data-id='+id+']');
        const k=await inspect(3);
        assert.equal(k.v.finish,i+1);
        assert.equal(k.o.beat,pause.o.beat);
        assert.equal(k.o.hot,pause.o.hot);
        assert.equal(k.o.ballY,pause.o.ballY);
      }
      await click(p,'#story .nav button.resume');
      await click(p,'#field-accel',.98);
      const moved=await inspect(22);
      assert.ok(moved.v.lift>2.9&&moved.o.excursion>0&&moved.o.force>2.9);
      const settled=await inspect(225);
      assert.equal(settled.o.excursion,0);
      assert.deepEqual(p.errors(),[]);
      t.diagnostic(JSON.stringify({device,shots,initial:back.o.area,separated:gap.o.area,controls:moved.v.lift}));
    }finally{await p.close();}
    const prod=await offline(b,w,h,release,false);
    try{
      assert.ok(await prod.until('wl.io.state().outputs.beat>3',12000));
      assert.equal(await prod.ev('!!wl.prog'),false);
      await click(prod,'[data-id=quartz]');
      assert.ok(await prod.until('wl.io.state().outputs.coating===1',8000));
      await click(prod,'#field-contact');
      assert.ok(await prod.until('wl.io.state().outputs.area===0',8000));
      await click(prod,'#field-accel',.93);
      assert.ok(await prod.until('wl.io.state().outputs.force>2.5',8000));
      await click(prod,'#story .nav button.resume');
      assert.ok(await prod.until('wl.io.state().values.paused'));
      await b.wait(100);
      const snap=await prod.ev('('+observe+')()');check(snap,w,h);
      await b.wait(250);
      assert.equal(await prod.ev('wl.io.state().outputs.beat'),snap.o.beat);
      assert.deepEqual(prod.errors(),[]);
    }finally{await prod.close();}
  }
});
