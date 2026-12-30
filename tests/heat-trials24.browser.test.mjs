import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
import {sources,buildTrial,verifyStep} from './heat-trials24.mjs';

function observe(){
  const q=s=>document.querySelector(s),s=wl.io.state(),{lift,slide,ceramic,isolate}=s.values;
  const row=k=>q('[data-id=levels] [data-key='+k+']'),keys=['hot','cold','base'];
  const buttons=Array.from(document.querySelectorAll('[data-id=presets] button'));
  return {u:{lift,slide,ceramic,isolate},o:s.outputs,issue:s.issue,errors:wl.io.diagnose(),
    caption:q('[data-id=caption]').textContent,notes:['one','two','three'].map(wl.io.callout),
    raw:keys.map(k=>+row(k).querySelector('[data-mark=mark]').dataset.value),
    shown:keys.map(k=>row(k).querySelector('[data-mark=number]').textContent),
    active:buttons.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.id),
    labels:buttons.map(b=>b.textContent),hits:buttons.map(b=>{
      const r=b.getBoundingClientRect();
      return b===document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)&&b.scrollWidth<=b.clientWidth+1;
    }),
    font:getComputedStyle(q('[data-id=caption]')).fontFamily};
}

async function checkFonts(p,rows){
  await p.cdp('DOM.enable');
  await p.cdp('CSS.enable');
  const {root}=await p.cdp('DOM.getDocument'),faces={};
  const list=['h1','[data-id=caption] span','[data-id=height] label',
    ...rows.map(row=>'[data-id='+row.id+']')];
  for(const selector of list){
    const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert.ok(nodeId,selector);
    const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId});
    const used=fonts.filter(f=>f.glyphCount);
    assert.ok(used.length&&used.every(f=>f.isCustomFont&&/^UnoriSans02-[BC]$/.test(f.postScriptName)),
      selector+' '+JSON.stringify(used));
    faces[selector]=used.map(f=>f.postScriptName);
  }
  assert.deepEqual([...new Set(Object.values(faces).flat())].sort(),['UnoriSans02-B','UnoriSans02-C']);
  return faces;
}

test('offline trial edits update live actions, controls, three labels and the chart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-thermal-trials-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const out=process.env.WL_TRIAL_DIR;
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const report=[];
  for(const variant of ['original','extend','reorder']){
    const {source,manual,rows}=sources(variant),c=buildTrial(source),html=webPage(c);
    assert.equal(digest(html),digest(webPage(buildTrial(manual))));
    const path=join(dir,variant+'.html');writeFileSync(path,html);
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
      for(const [width,height] of [[1280,720],[1024,768],[390,844],[360,800]]){
        const view={variant,width,height,source:digest(source),release:digest(html),steps:[]};
        await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        assert.ok(await p.until(`Math.abs(wl.io.state().values.aspect-${width/height})<1e-6&&wl.io.callout('one').status==='placed'`));
        await b.wait(300);
        const capture=async id=>{
          await p.ev('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
          const step=await p.ev('('+observe+')()');
          if(out&&['start','gap'].includes(id))writeFileSync(join(out,[variant,width,id].join('-')+'.png'),await p.shot());
          verifyStep(step,rows);
          if(view.steps.length)assert.equal(step.o.updates,view.steps.at(-1).o.updates+1);
          view.steps.push(step);
          return step;
        };
        await capture('start');
        view.faces=await checkFonts(p,rows);
        const controls=await p.ev(`Array.from(document.querySelectorAll('#story .control'),box=>{
          const a=box.querySelector('input'),l=box.querySelector('label'),r=box.querySelector('output');
          return [a.type,Math.round(l.getBoundingClientRect().height/parseFloat(getComputedStyle(l).lineHeight)),
            !!r.offsetWidth,!!r.textContent];
        })`);
        assert.deepEqual(controls,[['range',1,true,true],['range',1,true,true],
          ['checkbox',1,false,false],['checkbox',1,false,false]]);
        for(const row of [...rows.filter(r=>r.id!=='flush'),rows.find(r=>r.id==='flush')]){
          await click('[data-id='+row.id+']');
          assert.ok(await p.until('wl.io.state().outputs.scenario==='+rows.indexOf(row)),row.id+' '+width);
          assert.deepEqual((await capture(row.id)).u,row.changes);
        }
        for(const [pos,expected] of [[.999,45],[.001,0]]){
          await click('#field-overlap',pos);
          assert.ok(await p.until('wl.io.state().values.slide==='+expected));
          await capture('slider');
        }
        await click('[data-id=one]');
        assert.ok(await p.until("wl.io.state().selected==='cold'&&wl.io.callout('one').selected"));
        assert.equal(await p.ev('wl.io.state().outputs.updates'),view.steps.at(-1).o.updates);
        report.push(view);
      }
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
  if(out)writeFileSync(join(out,'trials.json'),JSON.stringify(report)+'\n');
  t.diagnostic(JSON.stringify({views:report.length,steps:report.reduce((n,r)=>n+r.steps.length,0)}));
});
