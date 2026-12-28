import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {webPage} from '../src/web.mjs';

// Only the phase input changes during playback. All positions, colors,
// sampling, matching and rendering are defined in the WL programs.
function digest(floats){
  let h=2166136261;
  for(const word of new Uint32Array(floats.buffer,floats.byteOffset,floats.length))h=Math.imul(h^word,16777619);
  return h>>>0;
}

async function inspect(id,t){
  const g=wl.world.compute;
  const [p,c]=await Promise.all([g.read('points'),g.read('paint')]);
  if(!p.every(Number.isFinite)||!c.every(Number.isFinite))throw Error('Non-finite point or color');
  let error=0,mass=0;
  const near=(x,y)=>{error=Math.max(error,Math.abs(x-y))};
  const same=(a,b,i,j)=>{for(let k=0;k<3;k++)near(a[i+k],b[j+k])};
  if(id==='04.02'){
    const src=await g.read('src');
    for(let i=0;i<p.length;i+=4){
      const r=1.85/Math.hypot(src[i],src[i+1],src[i+2]);
      for(let k=0;k<3;k++)near(p[i+k],src[i+k]*(1-t+r*t));
      near(16384*p[i+3],t);near(c[i+3],.55*t);
      mass+=p[i+3];
    }
    near(1-t+mass,1);
  }else if(id==='04.03'){
    const n=Math.round(3*t);
    const ref=await g.read(['wire','wire','contour','cloudPoints'][n]);
    for(let i=0;i<p.length;i+=4){
      same(p,ref,i,i);near(p[i+3],n===0?0:1);
      near(c[i+3],[0,.22,.16,.8][n]);
    }
  }else{
    const [a,b,l]=await Promise.all(['startPos','endPos','pairs'].map(k=>g.read(k)));
    for(let i=0;i<p.length;i+=4){
      const u=4*l[i],v=4*l[i+1];
      if(t===0)same(p,a,i,u);
      else if(t===1)same(p,b,i,v);
      else{
        near(p[i],(a[u]+b[v])/2);
        near(p[i+1],(a[u+1]+b[v+1])/2+.1*a[u]);
        near(p[i+2],(a[u+2]+b[v+2])/2+.3*a[u+1]);
      }
      const weight=(1-t)/(l[i+2]*16384)+t/(l[i+3]*10240);
      near(p[i+3]*16384,weight*16384);near(c[i+3],.45*16384*weight);
      mass+=p[i+3];
    }
    near(mass,1);
  }
  return error;
}

for(const id of ['04.02','04.03','04.04'])test(id+' pure WL phases, immutable GPU sources, snapshot and round trip',async()=>{
  const c=compile(join(ROOT,'acceptance','04',id+'.wl'),{portable:true});
  const cpu=instantiate(c);cpu.init();
  const buffers=c.meta.compute.buffers;
  const fixed=buffers.filter(b=>b.immutable);
  const names=fixed.map(b=>b.name);
  const expected=fixed.map(b=>digest(cpu.f32.subarray(b.addr/4,b.addr/4+b.count*b.width)));
  const bytes=b=>4*b.count*b.width;
  const staticBytes=fixed.reduce((s,b)=>s+bytes(b),0);
  const feedback=c.meta.compute.jobs.filter(j=>j.reads.includes(j.target)).map(j=>j.target);
  const allocated=buffers.reduce((s,b)=>s+bytes(b)*(feedback.includes(b.name)?2:1),0);
  const dir=mkdtempSync(join(tmpdir(),'wl-sampling-'));
  const browser=await launch({width:320,height:320,developer:false});
  try{
    const file=join(dir,id+'.html');
    writeFileSync(file,webPage(c));
    const page=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x320');
    await page.ready(30000);
    await page.settle();
    const gpuHashes=()=>page.ev(`Promise.all(${JSON.stringify(names)}.map(async k=>(${digest})(await wl.world.compute.read(k))))`);
    assert.deepEqual(await gpuHashes(),expected);
    assert.equal(await page.ev('wl.world.compute.stats.bytes'),allocated);
    for(const restoring of [false,true])assert.equal(await page.ev(`(()=>{try{wl.world.compute.write('${names[0]}',[1,2,3,4],0,${restoring});return false}catch{return true}})()`),true);
    const images=[];
    const phases=id==='04.03'?[0,1/3,2/3,1,0]:[0,.5,1,0];
    const uploaded=await page.ev("wl.world.compute.stats.uploaded");
    assert.ok(uploaded>=staticBytes&&uploaded<=staticBytes+16);
    let maxError=0;
    for(const t of phases){
      await page.ev(`wl.io.write({phase:${t}});wl.step(1);true`);
      images.push(await page.pixels(0));
      const e=await page.ev(`(${inspect})('${id}',${t})`);
      assert.ok(Number.isFinite(e)&&e<1e-5,'GPU delta at phase '+t+' was '+e);
      maxError=Math.max(maxError,e);
      if(images.length===1){
        const slots=await page.ev('wl.world.snapshot().then(s=>{window.first=s;return s.compute.data.map(a=>a===null)})');
        assert.deepEqual(slots,buffers.map(b=>!!b.immutable));
      }
      if(images.length===phases.length){
        assert.ok(await page.ev('wl.world.compute.stats.uploaded')-uploaded<=16*phases.length);
        await page.ev('wl.io.write({phase:1.0});wl.step(1);wl.pixels().then(d=>d.length)');
        const restored=await page.ev(`(async()=>{
          const g=wl.world.compute,n=g.stats.uploaded;
          wl.world.restore(first);
          return [g.stats.uploaded-n,await (${inspect})('${id}',0)];
        })()`);
        assert.equal(restored[0],buffers.filter(b=>!b.immutable).reduce((n,b)=>n+bytes(b),0));
        assert.ok(restored[1]<1e-5);
        assert.deepEqual(await gpuHashes(),expected);
      }
    }
    const changes=images.slice(1,-1).map((img,i)=>diff(images[i],img).meanAbs);
    const roundTrip=diff(images[0],images.at(-1)).meanAbs;
    console.log({id,staticBytes,allocated,maxError,changes,roundTrip});
    assert.ok(changes.every(delta=>delta>1));
    assert.ok(roundTrip<.01);
    assert.deepEqual(await page.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
    assert.deepEqual(page.errors(),[]);
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
});
