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
import {png} from '../src/image.mjs';

function describe(){
  const s=wl.io.state(),ink=wl.io.imprint('dots'),sel=document.querySelector('[data-run="reading"]');
  const mark=document.querySelector('[data-key="direct"] [data-mark="mark"]');
  const rect=el=>{const r=el.getBoundingClientRect();return [r.x/innerWidth,r.y/innerHeight,r.width/innerWidth,r.height/innerHeight];};
  const screen=document.querySelector('.screen');
  const occupied=[...document.querySelectorAll('#story .screen > *,#story .brand,#story .nav')].map(rect);
  const out={ink,occupied,output:s.outputs,angle:s.values.angle,selected:s.selected,pressed:sel.getAttribute('aria-pressed'),
    box:rect(sel),target:rect(mark),text:sel.textContent,value:mark.dataset.value,diagnostics:wl.io.diagnose(),
    scroll:[screen.scrollWidth-screen.clientWidth,screen.scrollHeight-screen.clientHeight],issue:s.issue};
  if(!wl.prog)return out;
  const {f32,meta}=wl.prog,p=meta.imprints[0].addresses.points/4,d=meta.layout.insts.addr/4;
  const {target:[a,b,w,h],box:[x,y,r,v]}=ink;
  let landed=0,delta=0,near=Infinity,far=-Infinity,minX=1,maxX=0,minY=1,maxY=0;
  for(let i=0;i<ink.points;i++){
    const j=d+16*i,z=f32[j+2],u=.5+f32[j]/(10-z)/s.values.aspect,t=.5-f32[j+1]/(10-z);
    near=Math.min(near,z);far=Math.max(far,z);
    minX=Math.min(minX,u);maxX=Math.max(maxX,u);minY=Math.min(minY,t);maxY=Math.max(maxY,t);
    if(u>=a-1e-6&&u<=a+w+1e-6&&t>=b-1e-6&&t<=b+h+1e-6)landed++;
    delta=Math.max(delta,Math.abs(u-(x+r*f32[p+i*4])),Math.abs(t-(y+v*f32[p+i*4+1])));
  }
  return {...out,hash:wl.hash(),stats:wl.stats(),landed,delta,near,far,extent:[minX,maxX,minY,maxY]};
}
function validateReading(s,angle){
  assert.equal(s.issue,null);
  assert.deepEqual(s.diagnostics,[]);
  assert.equal(s.angle,angle);
  assert.equal(s.ink.status,1);
  assert.equal(s.ink.points,4096);
  assert.equal(s.ink.clusters,3);
  assert.equal(s.ink.path,'{outputs.passed}');
  // Independent s and p irradiance at each of the two air/glass faces.
  const a=angle*Math.PI/180,i=Math.cos(a),j=Math.sqrt(1-(Math.sin(a)/1.5)**2);
  const ts=6*i*j/(i+1.5*j)**2,tp=6*i*j/(1.5*i+j)**2;
  const expected=Math.round(500*(ts*ts+tp*tp));
  assert.equal(s.output.passed,expected);
  assert.equal(s.output.reflected,1000-expected);
  for(const k of [s.text,s.value,s.ink.text,s.ink.value])assert.equal(k,String(expected));
  for(const key of ['box','target'])for(const [i,x] of s[key].entries())assert.ok(Math.abs(x-s.ink[key][i])<1e-6);
  const [u,v,w,h]=s.ink.fit;
  assert.ok(w>0&&h>0&&u>=0&&v>=0&&u+w<1.000001&&v+h<1.000001);
  assert.ok(Math.abs(w/h-s.box[2]/s.box[3])<1e-5);
  assert.ok(s.occupied.length>=4);
  for(const [x,y,a,b] of s.occupied)
    assert.ok(u+w<=x+1e-6||x+a<=u+1e-6||v+h<=y+1e-6||y+b<=v+1e-6,
      'occupied region '+JSON.stringify([s.ink.fit,[x,y,a,b]]));
  assert.equal(s.ink.selected,s.selected==='direct');
  assert.equal(s.pressed,String(s.ink.selected));
  assert.ok(s.scroll.every(n=>n<=3),'screen overflow '+s.scroll);
}
test('live type, projection, motion, linked selection and restore use a single optical reading',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-imprint-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const report={views:[]};
  for(const release of [false,true]){
    const c=compile(join(ROOT,'examples/photon-type/main.wl'),{portable:true,verify:validate,release});
    assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
    const html=webPage(c),file=join(dir,release?'offline.html':'manual.html');
    writeFileSync(file,html);
    report[release?'release':'manual']=digest(html);
    const p=await b.page('about:blank');
    try{
      const read=()=>p.ev('('+describe+')()');
      async function click(selector,part=.5){
        const [x,y]=await p.ev(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width*${part},r.y+r.height/2]})()`);
        await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
        await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
        if(!release)await p.ev('wl.step(1);wl.frame(0);true');
      }
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(file).href+(release?'':'?manual=1')});
      await p.ready(30000);
      await p.ev('document.fonts.ready.then(()=>true)');
      const view=await read();validateReading(view,42);
      if(!release){
        await p.ev(`window.act=(action,opts={})=>{
          const {generation,branch,revision}=wl.io.state();
          const reply=wl.io.command({id:'command-'+revision,source:'user',generation,revision,branch,expires:Date.now()+20000,action,...opts});
          if(reply.status!=='applied')throw Error(reply.reason);
          wl.step(1);wl.frame(0);return true;
        };act("pause")`);
        const first=await read();
        assert.equal(first.stats.dynamic,4096);assert.equal(first.stats.triangles,49152);assert.equal(first.stats.draws,1);
        assert.ok(first.far-first.near>.45);
        const [u,v,w,h]=first.ink.fit;
        const [x,X,y,Y]=first.extent;
        assert.ok(x>u&&X<u+w&&y>v&&Y<v+h);
        const image=png(await p.shot());
        let bright=0;
        for(let y=90;y<615;y++)for(let x=640;x<1270;x++){
          const i=4*(y*image.width+x);
          if(image.rgba[i+1]>128&&image.rgba[i+2]>128)bright++;
        }
        assert.ok(bright>20000,'visible projected digits on canvas '+bright);
        report.bright=bright;
        const motion=[];
        for(const at of [0,5.6,6.8,7.75,8.55,9.0,10.25,11.2,12]){
          await p.ev('act("jump",{key:"pane",at:'+at+'})');
          const s=await read();validateReading(s,42);
          assert.equal(s.ink.reads,first.ink.reads);
          assert.equal(s.output.revisions,1);
          assert.equal(s.stats.dynamic,4096);
          if(at===9.0)assert.equal(s.landed,4096);
          if(at===10.25)assert.ok(s.delta<2e-6,'source displacement '+s.delta);
          motion.push({at,extent:s.extent,landed:s.landed,delta:s.delta,depth:[s.near,s.far]});
        }
        assert.ok(motion[4].landed>0&&motion[4].landed<4096);
        assert.ok(motion[0].extent.every((v,i)=>Math.abs(v-motion.at(-1).extent[i])<1e-6));
        report.motion=motion;
        await p.ev('act("save",{key:"first"})');
        await p.ev('act("set",{changes:{angle:60},units:{angle:"°"}})');
        const changed=await read();validateReading(changed,60);
        assert.equal(changed.output.revisions,2);
        await p.ev('act("restore",{key:"first"})');
        const restored=await read();validateReading(restored,42);
        assert.equal(restored.output.revisions,1);
        assert.equal(restored.ink.reads,changed.ink.reads+1);
        report.restored=restored.output;
        await p.ev('act("select",{key:"direct"})');
        for(const changes of [{visible:false},{visible:true,type:'line'}]){
          await p.ev('act("object",{key:"bars",changes:'+JSON.stringify(changes)+'})');
          const invalid=await read();
          assert.equal(invalid.ink.status,-4);
          assert.ok(invalid.diagnostics.some(d=>d.code==='IMPRINT'&&d.status===-4));
          assert.deepEqual(invalid.ink.target,[0,0,0,0]);
          assert.equal(invalid.pressed,'false');
          assert.equal(invalid.stats.dynamic,0);
        }
        await p.ev('act("object",{key:"bars",changes:{type:"column"}})');
        // The intro moves for 550 ms on chapter entry. An extra solve is
        // required while its rectangle changes, even when WL time is paused.
        await p.ev('Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished)).then(()=>{wl.frame(0);return true})');
        const shown=await read();validateReading(shown,42);
        assert.equal(shown.ink.selected,true);
        const hash=await p.ev('wl.hash()');
        await p.ev('for(let i=0;i<4;i++)wl.frame(0);true');
        assert.equal(await p.ev('wl.hash()'),hash);
        const same=await read();
        assert.equal(same.ink.solves,shown.ink.solves);
        assert.equal(same.ink.reads,shown.ink.reads);
      }else{
        for(const [width,height] of [[1280,720],[390,844],[1024,768],[1920,1080]]){
          await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
          await b.wait(350);
          for(const angle of [0,60,30]){
            const prior=await p.ev('wl.io.state().outputs.revisions');
            await click('#field-tilt',angle===60?.999:angle===0?.001:.5);
            assert.ok(await p.until(`wl.io.imprint("dots").text===String(wl.io.state().outputs.passed)&&wl.io.state().values.angle===${angle}&&wl.io.state().outputs.revisions>${prior}`,5000));
            const s=await read();validateReading(s,angle);
            report.views.push({width,height,angle:s.angle,output:s.output,ink:s.ink,occupied:s.occupied});
          }
          await click('[data-run="reading"]');
          assert.ok(await p.until('wl.io.imprint("dots").selected',5000));
          await click('[data-key="other"] [data-mark="mark"]');
          assert.ok(await p.until('wl.io.state().selected==="other"&&!wl.io.imprint("dots").selected',5000));
          await p.ev('document.querySelector(\'[data-run="reading"]\').focus()');
          for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
          assert.ok(await p.until('wl.io.imprint("dots").selected',5000));
        }
      }
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
  if(process.env.WL_TYPE_REPORT)writeFileSync(process.env.WL_TYPE_REPORT,JSON.stringify(report,null,2)+'\n');
});
