import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {digest} from './scatter-beam.mjs';

function observe(){
  const s=wl.io.state(),q=k=>document.querySelector(k);
  const screen=q('.screen'),nodes=[...screen.querySelectorAll('h1,p,input,button,.number,svg')];
  const outside=nodes.filter(n=>n.getClientRects().length).filter(n=>{
    const b=n.getBoundingClientRect();
    return b.left< -1||b.right>innerWidth+1||b.top< -1||b.bottom>innerHeight+1;
  }).map(n=>n.textContent.slice(0,32));
  const bonds=[...screen.querySelectorAll('[data-bond]')].map(n=>[n.textContent,n.getClientRects().length]);
  // Check the actual last line. A lone character and its punctuation
  // can pass width/overflow diagnostics while leaving an orphan.
  const intro=q('[data-id="intro"] p');
  const lines={};
  if(intro){
    const it=document.createTreeWalker(intro,NodeFilter.SHOW_TEXT),range=document.createRange();
    let n;
    while((n=it.nextNode()))for(let j=0;j<n.length;j++){
      range.setStart(n,j);range.setEnd(n,j+1);
      const y=Math.round(range.getBoundingClientRect().top/8);
      lines[y]=(lines[y]??'')+n.data[j];
    }
  }
  const unit=q('[data-id="transfer"] [data-unit]');
  const label=q('[data-key="through"] [data-mark="number"]');
  const bar=q('[data-key="through"] [data-mark="mark"]');
  return {chapter:s.chapter,angle:s.values.angle,outputs:s.outputs,control:q('input')?.value,
    introLines:Object.values(lines),angleWidth:q('[data-id="intro"] [data-run="1"]')?.getBoundingClientRect().width,
    rangeOverflow:screen.scrollWidth-screen.clientWidth,issue:s.issue,clip:outside,bonds,
    text:screen.innerText,diagnostics:wl.io.diagnose(),
    bar:bar&&{value:bar.dataset.value,height:bar.getBoundingClientRect().height,
      unitText:unit.textContent,unitOpacity:unit.style.opacity,chartOpacity:label.style.opacity,
      chartText:label.textContent,source:unit.parentNode.dataset.numberCopy}};
}
test('offline optical presentation binds one measurement to text, geometry and chart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-lab-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=compile(join(ROOT,'examples/light-lab/main.wl'),{verify:validate,portable:true,release:true});
  assert.ok(c.proof.ok);assert.deepEqual(c.diags.json(),[]);
  const html=webPage(c),file=join(dir,'lab.html');
  writeFileSync(file,html);
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const record={html:digest(html),model:c.report.opticalModels[0],dependencies:c.report.onChange[0],views:[]};
  for(const [width,height] of [[1280,720],[390,844],[1024,768],[1920,1080]]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
      await p.ready(30000);
      const steps=[];
      async function check(chapter,angle){
        await b.wait(200);
        const f=await p.ev('('+observe+')()');
        const {outputs:o}=f;
        assert.equal(f.chapter,chapter);assert.equal(f.angle,angle);
        assert.equal(f.control,String(angle));assert.equal(f.issue,null);
        assert.equal(o.status,0);
        assert.equal(f.rangeOverflow,0);assert.deepEqual(f.clip,[]);
        assert.deepEqual(f.diagnostics,[],width+' '+chapter+' '+JSON.stringify(f.diagnostics));
        const i=angle*Math.PI/180,j=Math.asin(Math.sin(i)/1.5);
        assert.ok(Math.abs(o.hit[0]-20*(Math.tan(i)+Math.tan(j)))<.00003);
        assert.equal(o.passed+o.reflected,1000);
        for(const [,lines] of f.bonds)assert.equal(lines,1);
        const bond=s=>f.bonds.some(([v])=>v.includes(s));
        if(chapter==='beam'){
          assert.ok(bond(angle+'°')&&bond('20 mm'));
          assert.ok(f.introLines.at(-1).length>=5,JSON.stringify(f.introLines));
        }
        if(chapter==='distance')assert.ok(f.text.includes(String(o.landing))&&bond('20 mm，'));
        if(chapter==='power'){
          assert.ok(bond(o.passed+' 份'));
          assert.equal(Number(f.bar.value),o.passed);
          assert.ok(f.bar.height>0);
          assert.equal(f.bar.unitText,String(o.passed));
          assert.equal(f.bar.source,String(o.passed));
          assert.ok(f.bar.chartText.includes(f.bar.unitText));
          assert.equal(f.bar.unitOpacity,'0');
          assert.equal(f.bar.chartOpacity,'1');
        }
        steps.push(f);
      }
      async function drag(name,fraction){
        const [x,y]=await p.ev(`(()=>{let q=document.querySelector('#field-${name}').getBoundingClientRect();return [q.left+q.width*${fraction},q.top+q.height/2]})()`);
        await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
        await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
        await b.wait(95);
      }
      async function advance(){
        const [x,y]=await p.ev('(()=>{const r=document.querySelector(".screen .action").getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()');
        await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
        await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
        await b.wait(430);
      }
      await b.wait(560);await check('beam',42);
      await drag('tilt',.004);await check('beam',0);
      assert.ok(steps[1].angleWidth>0);
      assert.equal(steps[0].angleWidth,steps[1].angleWidth);
      await advance();await check('distance',0);
      await drag('change',.996);await check('distance',60);
      await advance();
      assert.ok(await p.until(`document.querySelector('[data-id="transfer"] [data-unit]')?.style.opacity==="0"`,8500));
      await check('power',60);
      await drag('adjust',.5);await check('power',30);
      assert.notEqual(steps[4].outputs.passed,steps[5].outputs.passed);
      assert.equal(steps[1].outputs.revisions,steps[2].outputs.revisions);
      assert.equal(steps[3].outputs.revisions,steps[4].outputs.revisions);
      assert.deepEqual(p.errors(),[]);
      record.views.push({width,height,steps});
      t.diagnostic(width+'x'+height+' '+steps.map(s=>s.outputs.passed).join(' '));
    }finally{await p.close();}
  }
  if(process.env.WL_LAB_EVIDENCE)writeFileSync(process.env.WL_LAB_EVIDENCE,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
});
