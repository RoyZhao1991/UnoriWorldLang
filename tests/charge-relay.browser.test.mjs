import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {launch} from './browser.mjs';
import {digest} from './scatter-beam.mjs';

// Only observations here. Physics, presentation and controls are all WL.
function read(){
  const {outputs:o,values:v}=wl.io.state();
  const node=id=>document.querySelector('[data-id='+id+']');
  const selected=wl.io.state().selected;
  const chart=node('trace');
  const nodes=['trace','readout','leftTag','midTag','rightTag'].map(node);
  globalThis.initialNodes??=nodes;
  const phase=['wait','open','edge','film','flow','end','issue','precision'].map(node);
  return {o,v,selected,issues:wl.io.diagnose(),persistent:nodes.every((n,i)=>n===initialNodes[i]),
    tags:['leftTag','midTag','rightTag'].map(wl.io.callout),text:node('readout').textContent,
    shown:phase.map((n,i)=>!n.hidden?i:-1).filter(i=>i>=0),
    rows:wl.io.chart('trace').points,chartBottom:chart.getBoundingClientRect().bottom/innerHeight,
    series:['leftV','midV','rightV'].map(key=>chart.querySelectorAll('[data-series='+key+'][data-mark=mark]').length),
    controls:['apart','isolate','again'].map(key=>node(key).getBoundingClientRect().top)};
}
function check(state){
  const {o,v,rows,tags,issues}=state;
  assert.deepEqual(issues,[]);
  assert.equal(o.status,0);
  assert.ok(state.persistent);
  assert.deepEqual(state.shown,[o.phase]);
  assert.ok(Math.max(...state.controls)-Math.min(...state.controls)<16);
  for(const [value,unit] of [[o.charge,' C'],[o.area,' m²'],[o.current,' A']])
    assert.ok(state.text.includes(value.toFixed(2)+unit),state.text);
  assert.equal(rows.length,9);
  assert.deepEqual(state.series,[9,9,9]);
  const keys=['leftV','midV','rightV'];
  for(const [j,row] of rows.entries()){
    const ago=8-j;
    assert.equal(row.key,ago?'ago'+ago:'now');
    const values=keys.map(k=>o['history-record-'+k+'-'+60*ago]);
    assert.deepEqual(row.values.map(Number),values);
    assert.deepEqual(row.text,values.map(x=>x.toFixed(2)));
  }
  for(const [j,tag] of tags.entries()){
    assert.equal(tag.status,'placed');
    assert.equal(tag.key,keys[j]);
    assert.deepEqual(tag.at,[o.leftPin,o.midPin,o.rightPin][j]);
    assert.ok(tag.text.includes(o[keys[j]].toFixed(2)+' V'));
    assert.equal(rows.at(-1).text[j],o[keys[j]].toFixed(2));
    const [x,y,w,h]=tag.box;
    assert.ok(x+w<=1.00001&&y+h<=1&&x>tag.at[0]);
    if(j)assert.ok(y>tags[j-1].box[1]+tags[j-1].box[3]);
  }
  if(v.aspect<1)assert.ok(state.chartBottom<tags[0].box[1]);
}

// Independently project the 24 physical meter strips. Compare both
// sides of the meniscus with each channel of the measured pixel data.
// Skip strips too close to the indicator, where the moving line overlays.
function ink(raw,o,dx,dz){
  const {width:w,height:h,rgba}=png(raw),a=w/h,narrow=a<1.05;
  const zoom=narrow?Math.min(1.85*a,.92):Math.min(1.31*a,2.84);
  const ox=((narrow?.27:.62)-.5)*10*a,oy=(.5-(narrow?.803:.49))*10;
  const project=(x,y,z)=>{
    const u=x*Math.cos(.25)-z*Math.sin(.25),r=z*Math.cos(.25)+x*Math.sin(.25);
    const v=y*Math.cos(.28)-r*Math.sin(.28),d=y*Math.sin(.28)+r*Math.cos(.28);
    const t=10-.5*d*zoom;
    return [Math.floor(w*(.5+(ox+u*zoom)/(a*t))),Math.floor(h*(.5-(oy+v*zoom)/t))];
  };
  return [o.leftV,o.midV,o.rightV].map((voltage,i)=>{
    const x=(i-1)*.625+(i===2?dx:0),z=.324+(i===2?dz:0);
    const channel=[0,2,1][i];
    let dark=0,bright=0,misread=0;
    for(let j=0;j<24;j++){
      const level=(j+.5)/24;
      if(Math.abs(level-voltage/6)<.05)continue;
      const y=1.52*(level-.5);
      const samples=[-.09,-.06,-.03,0,.03,.06,.09].map(offset=>{
        const [px,py]=project(x+offset,y,z);
        return rgba[4*(px+w*py)+channel];
      });
      const active=level<voltage/6;
      if(active)bright++;else dark++;
      if((samples.sort((a,b)=>a-b)[3]>150)!==active)misread++;
    }
    return {dark,bright,misread};
  });
}

test('offline WebGPU · charge marks, explanation, pins and history stay linked through physical controls',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-relay-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'index.html');
  writeFileSync(file,webPage(compile(join(ROOT,'examples/charge-relay/main.wl'),{portable:true})));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  for(const [width,height] of [[1280,720],[390,844]]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(file).href+'?manual=1&quality=native'});
      await p.ready(30000);
      const device=await p.ev(`(()=>{
        const {vendor,architecture,isFallbackAdapter}=wl.renderer.device.adapterInfo;
        const {width,height}=document.querySelector('canvas');
        return {vendor,architecture,isFallbackAdapter,width,height};
      })()`);
      assert.deepEqual([device.isFallbackAdapter,device.width,device.height],[false,width,height]);
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      const visited=[];
      async function advance(n){
        await p.ev('wl.step('+n+');wl.frame(0);wl.renderer.device.queue.onSubmittedWorkDone().then(()=>true)');
        await b.wait(110);
        const state=await p.ev('('+read+')()');
        check(state);
        visited.push([state.o.ticks,state.o.phase]);
        return state;
      }
      async function click(selector,portion=.5){
        const [x,y]=await p.ev('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return [r.left+r.width*'+portion+',r.top+r.height/2]})()');
        await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
        await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
      }
      async function photograph(s,dx,dz){
        const raw=await p.shot(),levels=ink(raw,s.o,dx,dz);
        const stem=process.env.WL_RELAY_SCREEN_PREFIX;
        if(stem)writeFileSync(stem+'-'+width+'-'+s.o.ticks+'.png',raw);
        t.diagnostic(JSON.stringify({device,tick:s.o.ticks,levels,bytes:raw.length,sha256:digest(raw)}));
        for(const row of levels)assert.ok(row.misread<=1,JSON.stringify({device,tick:s.o.ticks,levels}));
      }
      const open=await advance(90);
      assert.equal(open.o.phase,0);
      await photograph(open,.25,0);
      const joined=await advance(169);
      assert.equal(joined.o.phase,4);
      assert.ok(joined.o.current>0&&joined.o.area===1&&joined.o.rightV>0);
      await photograph(joined,0,0);
      await click('#field-apart');
      const cut=await advance(27);
      assert.equal(cut.o.phase,1);
      assert.equal(cut.o.rightV,joined.o.rightV);
      await click('#field-isolate');
      await click('#field-apart');
      const closed=await advance(5);
      assert.equal(closed.o.phase,3);
      assert.deepEqual([closed.o.gain,closed.o.automatic,closed.o.area],[0,1,1]);
      await click('#field-shift',.999);
      assert.equal((await advance(1)).o.phase,2);
      await click('#field-shift',.5);
      await click('#field-isolate');
      const partial=await advance(30);
      assert.equal(partial.o.phase,4);
      assert.ok(Math.abs(partial.o.area-.5)<.02&&partial.o.current>0);
      await photograph(partial,0,.5*partial.v.offset/100);
      await click('[data-id=rightTag]');
      const selected=await advance(1);
      assert.ok(selected.tags[2].selected&&selected.selected==='rightV');
      await click('#story .nav button.resume');
      const frozen=await advance(20);
      assert.ok(frozen.v.paused);
      assert.deepEqual(frozen.o,selected.o);
      await click('#story .nav button.resume');
      const live=await advance(2);
      assert.ok(live.o.ticks>frozen.o.ticks);
      await click('[data-id=again]');
      const replay=await advance(90);
      assert.deepEqual(replay.o,open.o);
      assert.deepEqual(p.errors(),[]);
      t.diagnostic(JSON.stringify({width,height,visited}));
    }finally{await p.close();}
  }
});
