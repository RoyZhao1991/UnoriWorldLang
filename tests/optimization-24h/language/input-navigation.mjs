// Multiple controls, real keyboard navigation and thermal re-solve.
// Clock and animation settle before comparing the two offline pages.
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
const out=fileURLToPath(new URL('../../../evidence/optimization-24h/language/input-navigation.json',import.meta.url));
const {text,after,path}=migrate(files.find(f=>f.path==='examples/heat-contact/main.wl'));
const file=join(root,path),dir=mkdtempSync(join(tmpdir(),'input-navigation-'));
function inspect(){
  const {outputs,values,owners,issue}=wl.io.state(),chart=wl.io.chart('levels');
  const caption=document.querySelector('[data-id=caption]').textContent;
  const fields=[...document.querySelectorAll('[data-id] input')].map(e=>{
    const {x,y,right,bottom}=e.getBoundingClientRect();
    return [e.id,e.type,e.tabIndex,e.labels[0].textContent,e.checked,e.value,x,y,right,bottom];
  });
  return {outputs,values,owners,issue,caption,fields,focus:document.activeElement.id,
    points:chart.points.map(p=>p.values[0]),errors:[...wl.io.diagnose(),...chart.diagnostics],
    pins:['one','two','three'].map(k=>wl.io.callout(k).status)};
}
async function play(b,page,width,height){
  const p=await b.page('about:blank'),rows=[];
  try{
    await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(page).href+'?quality=native'});
    await p.ready(30000);
    let serial=0;
    async function send(action,key){
      const {generation,branch,revision}=await p.ev('wl.io.state()');
      const cmd={id:'nav-'+serial++,source:'user',generation,branch,revision,expires:Date.now()+60000,action,key};
      const r=await p.ev('wl.io.command('+JSON.stringify(cmd)+')');
      assert.equal(r.status,'applied',JSON.stringify(r));
    }
    await send('pause');
    await send('jump','trial');
    await p.ev('document.fonts.ready.then(()=>Promise.all([...document.querySelectorAll(".intro")].flatMap(e=>e.getAnimations().map(a=>a.finished)))).then(()=>true)');
    assert.ok(await p.until("wl.io.callout('one').status==='placed'"));
    await p.ev('document.getElementById("field-gap").focus()');
    const fields=['gap','horizontal','swap','block'].map(x=>'field-'+x);
    async function inspectFrame(name,i,u){
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
      const v=await p.ev('('+inspect+')()');
      assert.deepEqual(v.errors,[]);
      assert.deepEqual(v.pins,['placed','placed','placed']);
      assert.deepEqual(v.fields.map(a=>a[0]),fields);
      assert.equal(v.focus,fields[i],name+' focus '+v.focus);
      const {lift,slide,ceramic,isolate}=v.values;
      assert.deepEqual([lift,slide,ceramic,isolate],u,name);
      assert.equal(v.outputs.status,0);
      const area=lift?0:Math.max(0,Math.min(50,54-slide))*0.5;
      assert.ok(Math.abs(v.outputs.area-area)<1e-4,JSON.stringify({area,v}));
      if(isolate||lift)assert.ok(Math.abs(v.outputs.watts)<1e-5);
      assert.deepEqual(v.points.map(Number),[v.outputs.hot,v.outputs.top,v.outputs.bottom]);
      for(const f of v.fields){
        const [x,y,right,bottom]=f.slice(-4);
        assert.ok(x>=0&&y>=0&&x<right&&y<bottom&&right<=width&&bottom<=height,JSON.stringify(f));
      }
      rows.push({name,focus:v.focus,u,area:v.outputs.area,watts:v.outputs.watts,
        geometry:v.fields.map(a=>a.slice(-4)),state:sha(JSON.stringify(v))});
    }
    const key=async(code,n)=>{
      for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:code==='Space'?' ':code,code,windowsVirtualKeyCode:n});
    };
    const initial=[0,0,false,false];
    await inspectFrame('start',0,initial);
    await send('save','startNav');
    await key('ArrowRight',39);await inspectFrame('lift',0,[1,0,false,false]);
    await key('ArrowLeft',37);await inspectFrame('return',0,initial);
    await key('Tab',9);await inspectFrame('slide',1,initial);
    await key('End',35);await inspectFrame('shift',1,[0,45,false,false]);
    await key('Tab',9);await inspectFrame('material',2,[0,45,false,false]);
    await key('Space',32);await inspectFrame('ceramic',2,[0,45,true,false]);
    await key('Tab',9);await inspectFrame('isolation',3,[0,45,true,false]);
    await key('Space',32);await inspectFrame('disabled',3,[0,45,true,true]);
    await send('restore','startNav');await inspectFrame('restore',3,initial);
    assert.deepEqual(p.errors(),[]);
    return rows;
  }finally{await p.close();}
}
let b;
try{
  const pages=[text,after].map((s,i)=>{
    const f=join(dir,'nav'+i+'.html');
    writeFileSync(f,webPage(compile(file,{portable:true,release:true,readFile:p=>p===file?s:defaultRead(p)})));
    return f;
  });
  b=await launch({developer:false});
  const report={path,base,source:[text,after].map(sha),samples:[]};
  for(const [width,height] of [[1280,720],[390,844]]){
    const a=await play(b,pages[0],width,height),z=await play(b,pages[1],width,height);
    assert.deepEqual(a,z);
    console.log(width,height,'same keyboard order, control geometry, chart and thermal readings',a.length);
    report.samples.push({width,height,rows:a});
  }
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}finally{await b?.close();rmSync(dir,{recursive:true});}
