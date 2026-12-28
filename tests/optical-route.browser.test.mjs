import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
import {png} from '../src/image.mjs';
import {audit,build,file,sweep} from './optical-route-audit.mjs';

function observe(){
  const q=s=>document.querySelector(s),s=wl.io.state(),ink=wl.io.imprint('number');
  const screen=q('.screen'),row=k=>q('[data-id=angles] [data-key='+k+']');
  const keys=['air','glass','water'];
  const rect=el=>{const b=el.getBoundingClientRect();return [b.left/innerWidth,b.top/innerHeight,b.width/innerWidth,b.height/innerHeight];};
  return {width:innerWidth,height:innerHeight,reach:s.values.reach,index:s.values.index,
    output:s.outputs,ink,issue:s.issue,selected:s.selected,run:q('[data-run=angle]').textContent,
    caption:q('[data-id=caption]').textContent,
    raw:keys.map(k=>+row(k).querySelector('[data-mark=mark]').dataset.value),
    shown:keys.map(k=>row(k).querySelector('[data-mark=number]').textContent),
    diagnostics:wl.io.diagnose(),
    occupied:[...document.querySelectorAll('#story .brand,#story .screen > *,#story .nav')].map(rect),
    scroll:[screen.scrollWidth-screen.clientWidth,screen.scrollHeight-screen.clientHeight]};
}

test('offline nonlinear optical route: two viewports, two controls and the same data across three representations',async t=>{
  const c=build(),html=webPage(c),dir=mkdtempSync(join(tmpdir(),'wl-route-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const report={source:digest(readFileSync(file)),release:digest(html),views:[],selection:[],visible:[],sweep:sweep(c)};
  const path=join(dir,'route.html');writeFileSync(path,html);
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const p=await b.page('about:blank');
  async function click(selector,part=.5){
    const [x,y]=await p.ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});
      const r=el.getBoundingClientRect();return [r.left+r.width*${part},r.top+r.height/2];})()`);
    await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
    await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
  }
  try{
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?quality=native'});
    await p.ready(45000);
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
    assert.equal(await p.ev('!!wl.prog'),false);
    for(const [width,height] of [[1280,720],[390,844]]){
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      assert.ok(await p.until(`Math.abs(wl.io.state().values.aspect-${width/height})<1e-6&&
        wl.io.imprint("number").progress===1&&Math.abs(wl.io.imprint("number").box[0]-document.querySelector('[data-run=angle]').getBoundingClientRect().x/innerWidth)<1e-6`));
      for(const [key,id,value,part] of [['index','densityKnob',1.3,.001],['reach','distanceKnob',180,.999],
          ['index','densityKnob',1.9,.999],['reach','distanceKnob',20,.001]]){
        const prior=await p.ev('wl.io.state().outputs.updates');
        await click('#field-'+id,part);
        const ok=await p.until(`Math.abs(wl.io.state().values.${key}-${value})<1e-6&&wl.io.state().outputs.updates>${prior}&&
          wl.io.imprint('number').text===wl.io.state().outputs.airAngle.toFixed(1)+'°'&&wl.io.imprint('number').progress===1`,12000);
        const s=await p.ev('('+observe+')()');
        assert.ok(ok,JSON.stringify(s));assert.equal(s.output.updates,prior+1);
        report.views.push(s);
      }
      const order=[];
      for(const [selector,key] of [['[data-run=angle]','air'],['[data-key=glass] [data-mark=mark]','glass'],[null,'air']]){
        if(selector)await click(selector);
        else{
          await p.ev('document.querySelector("[data-run=angle]").focus()');
          for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        }
        assert.ok(await p.until(`wl.io.state().selected==='${key}'&&wl.io.imprint('number').selected===${key==='air'}`));
        const s=await p.ev('('+observe+')()');
        assert.equal(s.output.updates,report.views.at(-1).output.updates);
        order.push(s.selected);
      }
      report.selection.push(order);
      const img=png(await p.shot()),[x,y,w,h]=report.views.at(-1).ink.fit;
      let bright=0,cool=0;
      for(let j=Math.ceil(height*y);j<height*(y+h);j++)for(let i=Math.ceil(width*x);i<width*(x+w);i++){
        const k=(j*img.width+i)*4,r=img.rgba[k],g=img.rgba[k+1],b=img.rgba[k+2];
        if(r>175&&g>145)bright++;
        if(b>115&&b>1.5*r&&g>85)cool++;
      }
      assert.ok(bright>80&&cool>150);
      report.visible.push({width,height,bright,cool});
    }
    assert.ok(await p.ev('document.getElementById("trap").hidden'));
    assert.deepEqual(p.errors(),[]);
  }finally{await p.close();}
  audit(report);
  t.diagnostic(JSON.stringify(report.visible));
  if(process.env.WL_ROUTE_REPORT)writeFileSync(process.env.WL_ROUTE_REPORT,JSON.stringify(report)+'\n');
});
