import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {png} from '../src/image.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';

function sample(){
  const s=wl.io.state(),q=k=>document.querySelector('[data-id='+k+']');
  const {outputs:o,values:v}=s;
  const chart=wl.io.chart('trace');
  const notes=['hotTag','coldTag'].map(wl.io.callout);
  const nodes=['caption','trace','hotTag','coldTag'].map(q);
  window.firstNodes??=nodes;
  const box=q('trace').getBoundingClientRect();
  return {o,v,notes,points:chart.points,selected:s.selected,issues:wl.io.diagnose(),
    same:nodes.every((n,i)=>n===firstNodes[i]),caption:q('caption').textContent,
    chartBottom:box.bottom/innerHeight,
    series:['hot','cold'].map(k=>q('trace').querySelectorAll('[data-series='+k+'][data-mark=mark]').length),
    rows:[...q('actions').querySelectorAll('label')].map(l=>l.getBoundingClientRect().height/parseFloat(getComputedStyle(l).lineHeight))};
}
function check(s){
  const {o,notes}=s;
  assert.equal(o.status,0);assert.equal(s.same,true);
  assert.deepEqual(s.issues,[]);
  assert.ok(s.caption.includes(o.area.toFixed(2)+' cm²')&&s.caption.includes(o.flow.toFixed(2)+' W'),s.caption);
  assert.deepEqual(s.series,[9,9]);
  assert.ok(s.rows.every(lines=>lines<1.25),JSON.stringify(s.rows));
  assert.equal(s.points.length,9);
  for(let i=0;i<=8;i++){
    const point=s.points[8-i],values=i?o['lag'+i]:[o.hot,o.cold];
    assert.equal(point.key,i?'ago'+i:'now');
    assert.deepEqual(point.values.map(Number),values);
    assert.deepEqual(point.text,values.map(x=>x.toFixed(1)));
  }
  for(const [j,tag] of notes.entries()){
    assert.equal(tag.status,'placed');
    assert.equal(tag.key,['hot','cold'][j]);
    assert.ok(tag.text.includes(s.points[8].text[j]+' °C'),tag.text);
    assert.deepEqual(tag.at,j?o.coldPin:o.hotPin);
  }
  const [a,b]=notes.map(n=>n.box).sort((x,y)=>x[1]-y[1]);
  assert.ok(a[1]+a[3]<b[1]);
  if(s.v.aspect<1)assert.ok(s.chartBottom<a[1]);
}

test('history and live tags stay linked during rotation, isolation, release, cooling and pause',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-afterheat-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const file=join(ROOT,'examples/thermal-history/main.wl');
  const path=join(dir,'experiment.html');
  writeFileSync(path,webPage(compile(file,{portable:true,release:true})));
  const p=await b.page('about:blank');
  const read=async()=>{const s=await p.ev('('+sample+')()');check(s);return s;};
  const wait=async cond=>assert.ok(await p.until(cond,15000),cond);
  async function click(selector,part=.5){
    const [x,y]=await p.ev('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return [r.left+r.width*'+part+',r.top+r.height/2]})()');
    await p.mouse('mousePressed',x,y,{buttons:1,button:'left',clickCount:1});
    await p.mouse('mouseReleased',x,y,{buttons:0,button:'left',clickCount:1});
  }
  async function control(id,cond,part){
    await click('#field-'+id,part);
    // A render between pointer down and up may have advanced the old
    // settings. Read only once a simulation step follows the input.
    const count=await p.ev('wl.io.state().outputs.ticks');
    await wait('wl.io.state().outputs.ticks>'+count+'&&('+cond+')');
    return read();
  }
  try{
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?quality=native'});
    await p.ready(45000);
    assert.equal(await p.ev('!!wl.prog'),false);
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
    for(const [width,height] of [[1280,720],[390,844]]){
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await wait('Math.abs(wl.io.state().values.aspect-'+width/height+')<1e-6&&wl.io.state().outputs.ticks>=65');
      await b.wait(200);
      const before=await read();
      assert.ok(before.o.area>0&&before.o.flow>0);
      await wait('wl.io.state().outputs.ticks>'+before.o.ticks+'+10');
      const moving=await read();
      assert.notEqual(moving.o.area,before.o.area);
      const fixed=await control('auto','!wl.io.state().values.spin');
      const turned=await control('turn','wl.io.state().values.offset===180',.999);
      const delta=(turned.o.angle-fixed.o.angle+360)%360;
      assert.ok(Math.abs(delta-(180-fixed.v.offset))<0.0001,JSON.stringify([fixed.o.angle,turned.o.angle,fixed.v.offset]));
      const up=await control('lift','wl.io.state().outputs.area===0');
      assert.equal(Math.abs(up.o.flow),0);
      assert.equal(up.o.conductance,0);
      const down=await control('lift','wl.io.state().outputs.area>0');
      assert.equal(down.o.area,turned.o.area);
      const cut=await control('cut','wl.io.state().outputs.priority===3');
      assert.ok(cut.o.automatic>0&&cut.o.conductance===0);
      assert.equal(Math.abs(cut.o.flow),0);
      assert.equal(cut.o.area,down.o.area);
      const separated=await control('lift','wl.io.state().outputs.area===0');
      assert.equal(separated.o.priority,3);
      assert.equal(separated.o.automatic,0);
      assert.equal(Math.abs(separated.o.flow),0);
      const restored=await control('lift','wl.io.state().outputs.area>0');
      assert.equal(restored.o.priority,3);
      assert.equal(restored.o.automatic,cut.o.automatic);
      assert.equal(restored.o.conductance,0);
      const auto=await control('cut','wl.io.state().outputs.priority===1');
      assert.equal(auto.o.conductance,cut.o.automatic);
      const off=await control('power','wl.io.state().outputs.power===0');
      await wait('wl.io.state().outputs.ticks>'+off.o.ticks+'+8');
      const cooling=await read();
      assert.ok(cooling.o.hot<off.o.hot);
      await click('[data-id=coldTag]');
      await wait('wl.io.state().selected==="cold"&&wl.io.callout("coldTag").selected');
      const chosen=await read();
      assert.ok(chosen.notes[1].selected&&!chosen.notes[0].selected);
      await click('#story .nav button.resume');
      await wait('wl.io.state().values.paused');
      await b.wait(120);
      const frozen=await read();
      await b.wait(130);
      assert.deepEqual((await read()).o,frozen.o);
      const raw=await p.shot(),img=png(raw);
      const [x0,y0,x1,y1]=width>height?[.49,.20,.79,.77]:[.05,.69,.51,.92];
      let warm=0,cool=0;
      for(let j=Math.ceil(height*y0);j<height*y1;j++)for(let i=Math.ceil(width*x0);i<width*x1;i++){
        const k=(j*img.width+i)*4,[r,g,b]=img.rgba.subarray(k,k+3);
        if(r>125&&g>45&&b<.65*r)warm++;
        if(b>100&&b>1.8*r&&g>80)cool++;
      }
      assert.ok(warm>100&&cool>150,JSON.stringify({width,height,warm,cool}));
      t.diagnostic(JSON.stringify({width,height,warm,cool}));
      await click('#story .nav button.resume');
      await wait('wl.io.state().outputs.ticks>'+frozen.o.ticks);
      await control('power','wl.io.state().outputs.power===18');
      await control('turn','wl.io.state().values.offset===0',.001);
      await control('auto','wl.io.state().values.spin');
    }
    assert.deepEqual(p.errors(),[]);
  }finally{await p.close();}
});

// Project a grid from the upper face with ordinary 3D rotation matrices.
// At a safe distance from an edge, red/blue contrast on that grid tracks
// the independently classified footprint of the stationary rectangle.
function projectedInk(raw,degrees,raised){
  const {width:w,height:h,rgba}=png(raw),a=w/h,tall=a<1.05;
  const ox=((tall?.273:.643)-.5)*10*a,oy=(.5-(tall?.805:.505))*10;
  const zoom=tall?Math.min(45*a,25):Math.min(31*a,64);
  const rot=(x,z,t)=>[x*Math.cos(t)+z*Math.sin(t),z*Math.cos(t)-x*Math.sin(t)];
  const stats={inside:0,highlighted:0,outside:0,stray:0};
  for(let i=-16;i<=16;i++)for(let j=-8;j<=8;j++){
    const [x,z]=rot(.002*i,.002*j,degrees*Math.PI/180);
    const distance=Math.max(Math.abs(x+.011)-.032,Math.abs(z)-.015);
    if(Math.abs(distance)<.0025)continue;
    const [u,r]=rot(x+.005,z,-.34),[v,d]=rot(raised?.030:.014,r,-.53);
    const px=Math.floor((.5+(ox+u*zoom)/(a*(10-.5*d*zoom)))*w);
    const py=Math.floor((.5-(oy+v*zoom)/(10-.5*d*zoom))*h);
    const k=(px+w*py)*4;
    const bright=rgba[k]>.60*(1+rgba[k+2]);
    if(distance<0){
      stats.inside++;
      if(bright)stats.highlighted++;
    }else{
      stats.outside++;
      if(bright)stats.stray++;
    }
  }
  return stats;
}

test('the hot footprint follows physical contact, disappears in the air and never replaces the temperature data',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-afterheat-projection-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(ROOT,'examples/thermal-history/main.wl');
  const path=join(dir,'projection.html');
  writeFileSync(path,webPage(compile(file,{portable:true})));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  for(const [width,height] of [[1280,720],[390,844]]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native'});
      await p.ready(30000);
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      await p.ev('wl.step(360);wl.frame(0);document.querySelector("#field-power").click();wl.step(178);wl.frame(0);true');
      for(const raised of [false,true]){
        if(raised)await p.ev('document.querySelector("#field-power").click();document.querySelector("#field-lift").click();wl.step(1);wl.frame(0);true');
        await b.wait(170);
        const s=await p.ev('('+sample+')()');
        check(s);
        assert.equal(s.o.ticks,raised?539:538);
        assert.equal(s.v.raised,raised);assert.equal(s.v.off,!raised);
        if(raised)assert.equal(s.o.area,0);
        else assert.ok(s.o.area>12&&s.o.area<13&&s.o.cold>s.o.lag2[1]&&s.o.hot<s.o.lag2[0]);
        const raw=await p.shot();
        const x=projectedInk(raw,s.o.angle,raised);
        assert.ok(x.inside>150&&x.outside>150);
        assert.ok(x.stray/x.outside<.05,JSON.stringify(x));
        assert.ok(raised?x.highlighted/x.inside<.05:x.highlighted/x.inside>.85,JSON.stringify(x));
        t.diagnostic(JSON.stringify({width,height,raised,...x}));
        const prefix=process.env.WL_THERMAL_HISTORY_SCREEN_PREFIX;
        if(prefix)writeFileSync(prefix+'.'+width+(raised?'.raised':'')+'.png',raw);
      }
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
});
