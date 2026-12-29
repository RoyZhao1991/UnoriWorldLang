// Offline visual parity, independent of throughput measurement. The first
// chapter remains the shipped instrument. The second adds a metadata caption.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {root,sha,base} from './source.mjs';
import {files,migrate} from './input-source.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {webPage} from '../../../src/web.mjs';
import {launch} from '../../../src/chrome.mjs';
const out=fileURLToPath(new URL('../../../evidence/optimization-24h/language/input-browser.json',import.meta.url));
const {text,after,path}=migrate(files.find(f=>f.path==='examples/signal-gain/main.wl'));
const file=join(root,path),dir=mkdtempSync(join(tmpdir(),'input-browser-'));
const sources=[
  text.replace('{values.trim} dB +','全频增益 {values.trim} dB +'),
  after.replace('{outputs.level} dB"','{outputs.level}{values.trim.unit}"')
    .replace('{values.trim} dB +','{values.trim.label} {values.trim}{values.trim.unit} +')
];
function inspect(){
  const {outputs,values,owners,chapter}=wl.io.state();
  const ids=chapter==='mix'?['adjust','reading','guide','bands']:['sum'];
  const get=id=>document.querySelector('[data-id="'+id+'"]');
  const rect=el=>{
    const r=el.getBoundingClientRect();
    return [r.x,r.y,r.right,r.bottom];
  };
  const input=get('adjust')?.querySelector('input');
  const controls=[...document.querySelectorAll('[data-id] input,[data-id] button')].map(e=>[e.id,e.type,e.tabIndex]);
  const chart=chapter==='mix'?wl.io.chart('bands'):null;
  return {chapter,outputs,values,owners,controls,focus:document.activeElement.id,
    reading:get('reading')?.textContent,guide:get('guide')?.textContent,
    labels:input?[input.labels[0].textContent,get('adjust').querySelector('output').textContent]:[],
    input:input?[input.min,input.max,input.step,input.value,...rect(input)]:[],
    sum:get('sum')?.textContent,points:chart?.points.map(p=>[p.key,p.values]),
    bounds:ids.map(id=>[id,...rect(get(id))]),issues:[...wl.io.diagnose(),...(chart?.diagnostics??[])]};
}
async function play(browser,page,width,height){
  const p=await browser.page('about:blank'),views=[],images=[];
  try{
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(page).href});
    await p.ready(30000);
    const wait=async()=>p.ev('document.fonts.ready.then(()=>Promise.all([...document.querySelectorAll(".intro")].flatMap(e=>e.getAnimations().map(a=>a.finished)))).then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
    const inspectFrame=async (name,trim,gain)=>{
      await wait();
      const v=await p.ev('('+inspect+')()');
      assert.deepEqual(v.issues,[]);
      assert.equal(v.values.trim,trim);
      assert.equal(v.outputs.gain,gain);
      assert.equal(v.outputs.level,trim+gain);
      for(const [id,x,y,right,bottom] of v.bounds)
        assert.ok(x>=0&&y>=0&&right>x&&bottom>y&&right<=width&&bottom<=height,JSON.stringify({id,name,width,height,x,y,right,bottom}));
      if(v.chapter==='mix'){
        assert.deepEqual(v.labels,['全频增益',trim+' dB']);
        assert.deepEqual(v.input.slice(0,4),['-3','3','1',String(trim)]);
        assert.equal(v.reading,'中频  ·  '+(trim+gain)+' dB');
        assert.deepEqual(v.points.map(p=>p[1]),[[trim],[trim+gain],[trim]]);
      }else assert.ok(v.sum.includes('全频增益 '+trim+' dB + ('+gain+' dB) = '+(trim+gain)+' dB'),v.sum);
      if(name==='focused'||name==='slider-key'){
        assert.equal(v.focus,'field-adjust');
        assert.equal(v.outputs.band,1);
      }
      if(name==='change')assert.equal(v.owners.trim,'user');
      if(name==='released')assert.equal(v.owners.trim,null);
      views.push({name,...v});
      images.push(sha(await p.shot()));
    };
    const send=async(action,key,args={})=>{
      const {generation,branch,revision}=await p.ev('wl.io.state()');
      const m={id:'input-'+views.length+'-'+action,source:'user',expires:Date.now()+60000,generation,branch,revision,action,key,...args};
      const r=await p.ev('wl.io.command('+JSON.stringify(m)+')');
      assert.equal(r.status,'applied',JSON.stringify(r));
    };
    await inspectFrame('start',0,0);
    await p.ev('document.getElementById("field-adjust").focus()');
    await inspectFrame('focused',0,0);
    for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await inspectFrame('slider-key',1,0);
    await p.ev('(()=>{const x=document.activeElement;x.value="2";x.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await inspectFrame('change',2,0);
    await p.ev('(()=>{const x=document.activeElement;x.dispatchEvent(new Event("change",{bubbles:true}));x.blur()})()');
    await inspectFrame('released',2,0);
    for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:'ArrowUp',code:'ArrowUp'});
    await inspectFrame('keydown',2,1);
    await send('save','checkpoint');
    await send('jump','result');
    await inspectFrame('caption',2,1);
    await send('set',null,{changes:{trim:-2},units:{trim:' dB'}});
    await inspectFrame('negative',-2,1);
    await send('restore','checkpoint');
    await inspectFrame('restored',2,1);
    assert.deepEqual(p.errors(),[]);
    return {views,images};
  }finally{await p.close();}
}
let browser;
try{
  const pages=sources.map((t,i)=>{
    const f=join(dir,'v'+i+'.html');
    writeFileSync(f,webPage(compile(file,{portable:true,release:true,readFile:p=>p===file?t:defaultRead(p)})));
    return f;
  });
  browser=await launch({width:1280,height:720,developer:false});
  const report={base,path,source:sources.map(sha),samples:[]};
  for(const [width,height] of [[1280,720],[390,844]]){
    const a=await play(browser,pages[0],width,height),b=await play(browser,pages[1],width,height);
    assert.deepEqual(a.views,b.views);
    const same=a.images.filter((v,i)=>v===b.images[i]).length;
    console.log(width,height,'same DOM, state, focus and controls',a.views.length,'same screenshot hashes',same);
    assert.deepEqual(a.images,b.images,width+'x'+height+' screenshot hashes');
    report.samples.push({width,height,same,frames:a.views.length,views:a.views,explicit:a.images,merged:b.images});
  }
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}finally{await browser?.close();rmSync(dir,{recursive:true});}
