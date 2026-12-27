import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {createTypography} from '../runtime/typography.js';

test('typebook: multilingual paragraphs, embedded type, vertical shaping, curved guide and data-to-chart handoff',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-type-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1100,height:620,developer:false});
  t.after(()=>b.close());
  const folder=join(ROOT,'examples/typebook'),file=join(dir,'book.html');
  const notice=readFileSync(join(folder,'OFL.txt'),'utf8');
  const html=webPage(compile(join(folder,'main.wl'),{portable:true,assetNotices:[notice]}));
  assert.ok(html.includes('SIL OPEN FONT LICENSE'));
  writeFileSync(file,html);
  const p=await b.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1'});
  await p.ready();
  await p.ev(`window.sendType=(action,opts={})=>{
    const {generation,branch,revision}=wl.io.state();
    const reply=wl.io.command({id:'step-'+revision,source:'user',generation,revision,branch,expires:Date.now()+20000,action,...opts});
    if(reply.status!=='applied')throw Error(reply.reason);
    wl.step(1);wl.frame(0);
  };window.part=id=>document.querySelector('[data-id="'+id+'"]');document.fonts.ready.then(()=>true)`);
  assert.deepEqual(await p.ev('[...document.fonts].map(f=>f.status)'),['loaded','loaded']);
  assert.ok(await p.ev('part("flowing").textContent.includes("Marée")'));
  assert.equal(await p.ev('window.stable=part("flowing").querySelector("[lang=en]");sendType("set",{changes:{location:"北岸码头"}});stable.isConnected && part("flowing").textContent.includes("北岸码头")'),true);
  for(const [width,height] of [[1100,620],[390,844],[1440,900]]){
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await p.ev('sendType("jump",{key:"notes",at:2})');
    await b.wait(100);
    const info=await p.ev(`wl.frame(0);({
      vertical:getComputedStyle(part('couplet').firstElementChild).writingMode,
      path:part('shore').querySelector('textPath').getComputedTextLength(),
      lang:part('fieldNotes').querySelector('[lang=en]').textContent,
      count:part('couplet').querySelectorAll('[data-unit]').length,
      codes:wl.io.diagnose().map(d=>d.code)
    })`);
    assert.equal(info.vertical,'vertical-rl');assert.ok(info.path>0);
    assert.match(info.lang,/high tides/);assert.equal(info.count,10);
    assert.deepEqual(info.codes,[],width+'px');
    t.diagnostic(JSON.stringify({width,...info}));
  }
  const at=async sec=>p.ev(`sendType('jump',{key:'data',at:${sec}});(()=>{
    const row=part('months').querySelector('[data-key="jun"]');
    const mark=row.querySelector('[data-mark="mark"]');
    const u=part('finding').querySelector('[data-unit]');
    return {x:u.getBoundingClientRect().x,w:u.getBoundingClientRect().width,h:mark.getBoundingClientRect().height,
      value:mark.dataset.value,alpha:+u.style.opacity};
  })()`);
  const start=await at(.1),mid=await at(2.1),end=await at(3.4);
  assert.ok(mid.x>start.x && mid.x<end.x);
  assert.ok(mid.w>2*start.w&&mid.h>0&&mid.h<end.h);
  assert.equal(start.h,0);assert.equal(end.alpha,0);
  assert.equal(end.value,'184');
  assert.deepEqual(await p.ev('sendType("set",{changes:{june:202},units:{june:"厘米"}});[wl.io.chart("months").points.at(-1).values[0],part("finding").querySelector("[data-unit]").textContent]'),['202','202']);
  assert.deepEqual(p.errors(),[]);
});
test('runtime diagnostics cover all nine layout failures and fallback, including a dynamic shift',async t=>{
  const b=await launch({width:960,height:540,developer:false});
  t.after(()=>b.close());
  const p=await b.page('about:blank');
  const result=await p.ev(`(()=>{
    const create=${createTypography};
    const r=document.body;
    r.innerHTML='<h1 style="font-size:20px">一</h1>';
    r.style.cssText='font:16px/1.1 sans-serif;color:#143342;width:900px;background:white';
    function add(id,y,css,content='参考'){
      const d=document.createElement('div'); d.className='text'; d.dataset.id=id;
      d.style.cssText='position:absolute;left:20px;top:'+y+'px;width:190px;'+css;
      d.textContent=content;r.append(d);return d;
    }
    const typo=create(r,{background:'#ffffff'});
    add('small',55,'font-size:8px;color:white');
    add('over',55,'left:40px');
    add('overflow',90,'left:885px');
    add('head',120,'font-size:30px');
    add('punct',180,'line-height:2','内容').append(document.createElement('br'),document.createTextNode('，文本'));
    add('dense',250,'height:12px;overflow:hidden','密集'.repeat(55));
    add('missing',290,'','码点\\ufffd');
    const target=add('animated',380,'','');
    const shift=add('shift',420,'width:90px','');
    const clock={index:1,time:8,elapsed:0,simulation:0};
    const update=typo.mount(shift,{id:'shift',text:'位',flow:{}},()=>value);
    let value='短';
    update();typo.mount(target,{text:'遮挡',motion:{duration:1,from:{y:-90,opacity:1}}},v=>v)();
    typo.frame(clock);value='扩展内容'.repeat(5);update();typo.frame(clock);
    const out=typo.diagnose();
    typo.clear();typo.destroy();return out;
  })()`);
  for(const code of ['OVERFLOW','OVERLAP','LINE_BREAK','SMALL_FONT','DENSITY','CONTRAST','HIERARCHY','OCCLUSION','LAYOUT_SHIFT','MISSING_GLYPH'])
    assert.ok(result.some(x=>x.code===code && x.object && x.bounds.length===4 && x.reason && x.help && x.time===8),code+': '+JSON.stringify(result.map(x=>x.code)));
});
