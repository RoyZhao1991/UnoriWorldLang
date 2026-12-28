import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {webPage} from '../src/web.mjs';
import {explainNetwork} from '../src/network.mjs';
import {digest} from './scatter-beam.mjs';
import {png} from '../src/image.mjs';
import {audit,build,file,sweep} from './heat-contact-audit.mjs';

function observe(){
  const q=s=>document.querySelector(s),s=wl.io.state(),{lift,slide,ceramic,isolate}=s.values;
  const row=k=>q('[data-id=levels] [data-key='+k+']'),keys=['hot','cold','base'];
  return {u:{lift,slide,ceramic,isolate},o:s.outputs,issue:s.issue,errors:wl.io.diagnose(),
    caption:q('[data-id=caption]').textContent,notes:['one','two','three'].map(wl.io.callout),
    raw:keys.map(k=>+row(k).querySelector('[data-mark=mark]').dataset.value),
    shown:keys.map(k=>row(k).querySelector('[data-mark=number]').textContent)};
}

test('offline thermal lab: physical controls, chart, projected solids and round-trip selection',async t=>{
  const c=build(),html=webPage(c),dir=mkdtempSync(join(tmpdir(),'wl-heat-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const report={source:digest(readFileSync(file)),release:digest(html),views:[],
    equations:explainNetwork(c.report.networks[0]).split('\n'),sweep:sweep(c)};
  const path=join(dir,'heat.html');writeFileSync(path,html);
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
    for(const [width,height] of [[1280,720],[390,844]]){
      const v={width,height,steps:[],selections:[],warm:0,cool:0};
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      assert.ok(await p.until(`Math.abs(wl.io.state().values.aspect-${width/height})<1e-6&&wl.io.callout('one').status==='placed'`));
      await b.wait(400);
      for(const [id,part] of [[null],['gap',.999],['gap',.001],['horizontal',.999],['swap'],['block'],['horizontal',.001],['swap'],['block']]){
        if(id){
          const prior=await p.ev('wl.io.state().outputs.updates');
          await click('#field-'+id,part);
          assert.ok(await p.until(`wl.io.state().outputs.updates>${prior}`),id+' at '+width);
        }
        await p.ev('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
        const s=await p.ev('('+observe+')()');
        assert.deepEqual(s.errors,[],JSON.stringify({width,u:s.u,errors:s.errors}));
        v.steps.push(s);
      }
      for(const [selector,key] of [['[data-id=one]','cold'],['[data-key=hot] [data-mark=mark]','hot'],['[data-id=three]','base']]){
        await click(selector);
        assert.ok(await p.until(`wl.io.state().selected==='${key}'&&wl.io.callout('${key==='hot'?'two':key==='cold'?'one':'three'}').selected`),selector+' at '+width);
        assert.equal(await p.ev('wl.io.state().outputs.updates'),v.steps.at(-1).o.updates);
        v.selections.push(key);
      }
      const img=png(await p.shot());
      const [x0,y0,x1,y1]=width>height?[.50,.23,.77,.72]:[.10,.74,.49,.91];
      for(let j=Math.ceil(height*y0);j<height*y1;j++)for(let i=Math.ceil(width*x0);i<width*x1;i++){
        const k=(j*img.width+i)*4,r=img.rgba[k],g=img.rgba[k+1],blue=img.rgba[k+2];
        if(r>140&&g>60&&blue<.7*r)v.warm++;
        if(blue>90&&blue>1.8*r&&g>80)v.cool++;
      }
      report.views.push(v);
    }
    assert.deepEqual(p.errors(),[]);
    const result=audit(report);
    assert.deepEqual(report.sweep.rounding,[]);
    if(process.env.WL_HEAT_REPORT)writeFileSync(process.env.WL_HEAT_REPORT,JSON.stringify(report,null,2)+'\n');
    t.diagnostic(JSON.stringify(result));
  }finally{await p.close();}
});
