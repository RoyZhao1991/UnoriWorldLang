// Measure rendered pixels, not just differences between switch states.
// The geometry, motion, materials and optical settings are independent WL files.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {shutterSupport,apertureReference,neutralCode} from './film-wl-reference.mjs';
import {ROOT,overlay} from './util.mjs';
import {launch} from './browser.mjs';

const width=384,height=216;
async function stage(t,id){
  const dir=mkdtempSync(join(tmpdir(),'wl-optics-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width,height,developer:false});t.after(()=>b.close());
  const file=join(ROOT,'acceptance/08',id+'.wl');
  async function open(suffix,patch=s=>s){
    const html=join(dir,id+suffix+'.html');
    writeFileSync(html,webPage(compile(file,{portable:true,readFile:overlay({[file]:patch})})));
    const p=await b.page(pathToFileURL(html).href+'?manual=1&size=384x216');
    await p.ready(40000);await p.settle();
    p.set=values=>p.ev('wl.world.cinema.set('+JSON.stringify(values)+');wl.world.cinema.reset();true');
    p.check=async()=>{
      assert.deepEqual(p.errors(),[]);assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
      assert.equal(await p.ev('!!wl.trap'),false);
    };
    return p;
  }
  const p=await open('');
  p.variant=open;return p;
}

const px=(img,x,y,ch=1)=>img[4*(x+y*width)+ch];
const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
const std=values=>{const m=mean(values);return Math.sqrt(mean(values.map(x=>(x-m)**2)));};
const round=n=>Math.round(n*1000)/1000;
function span(img,x,y,dx,dy,r=48,threshold=16){
  const values=[];
  for(let i=-r;i<r;i++)if(px(img,x+i*dx,y+i*dy)>threshold)values.push(i);
  assert.ok(values.length>0);
  return {width:values.at(-1)-values[0]+1,center:(values[0]+values.at(-1)+1)*.5};
}

for(const [id,ys,shift] of [['08.01',[108],[-16]],['08.02',[54,108,162],[16,0,-16]]])
test(id+' shutter isolates the direction and spatial extent of each moving silhouette',async t=>{
  const p=await stage(t,id);
  await p.ev('wl.world.snapshot().then(s=>{window.originFrame=s;return true})');
  const first=await p.pixels();
  await p.ev('wl.step(1);true');
  const blurred=await p.pixels(),stopped=await p.pixels();
  await p.set({shutter:0});const reference=await p.pixels();
  async function exposure(value){
    await p.ev('wl.world.restore(originFrame);true');await p.set({shutter:value});
    await p.pixels();await p.ev('wl.step(1);true');
    return p.pixels();
  }
  const half=await exposure(.5),double=await exposure(2);
  const metrics=ys.map((y,i)=>{
    const x=192+shift[i];
    const origin=span(first,192,y,1,0);
    const h=img=>span(img,x,y,1,0);
    const v=img=>span(img,x,y,0,1,ys.length===1?40:24);
    const dx=h(reference).center+shift[i]-origin.center;
    return {dx,half:h(half).width-h(reference).width,horizontal:h(blurred).width-h(reference).width,
      double:h(double).width-h(reference).width,vertical:v(blurred).width-v(reference).width,
      stop:h(stopped).width-h(reference).width,center:h(blurred).center-h(reference).center,
      sharp:h(reference).width};
  });
  t.diagnostic(JSON.stringify({id,metrics}));
  for(const [i,m] of metrics.entries()){
    assert.ok(Math.abs(m.dx-shift[i])<=1);
    assert.equal(m.sharp,40);assert.ok(Math.abs(m.center)<=1);
    // Centered shutter. The full swept width is |dx| times exposure.
    for(const [duration,extension] of [[.5,m.half],[1,m.horizontal],[2,m.double]]){
      const ref=shutterSupport(m.dx,duration);
      assert.ok(Math.abs(m.sharp+extension-ref.support)<=2);
    }
    assert.ok(Math.abs(m.vertical)<=1);assert.ok(Math.abs(m.stop)<=1);
  }
  await p.check();
});

function spot(img,x){
  let sum=0,xx=0,yy=0,xy=0,count=0,outer=0;
  const blade=new Array(12).fill(0);
  for(let j=-18;j<18;j++)for(let i=-18;i<18;i++){
    const a=px(img,x+i,108+j),u=i+.5,v=j+.5,r=Math.hypot(u,v);
    if(a<24)continue;
    count++;sum+=a;xx+=a*u*u;yy+=a*v*v;xy+=a*u*v;
    outer=Math.max(r,outer);
    const k=(Math.round(Math.atan2(v,u)*6/Math.PI)+12)%12;
    blade[k]=Math.max(blade[k],r);
  }
  const spread=Math.hypot(xx-yy,2*xy);
  return {area:count,rms:round(Math.sqrt((xx+yy)/sum)),outer:round(outer),
    axes:round(Math.sqrt((xx+yy+spread)/(xx+yy-spread))),sectors:blade.map(round)};
}
function softness(img,x){
  const white=px(img,x+22,58);
  let n=0;for(let i=x-17;i<x+17;i++)if(px(img,i,58)>white*.1&&px(img,i,58)<white*.9)n++;
  return n;
}
test('08.03 focus edge, aperture coverage and foreground/background separation',async t=>{
  const p=await stage(t,'08.03');
  const lens=await p.pixels();
  await p.set({aperture:0});const clear=await p.pixels();
  const cards=[64,192,320].map(x=>({edge:softness(lens,x),control:softness(clear,x),spot:spot(lens,x),base:spot(clear,x).area}));
  let bleed=0,foreground=0;
  for(let y=156;y<166;y++)for(let x=288;x<352;x++){
    const d=Math.abs(x+.5-320);
    if(d>=18)bleed=Math.max(bleed,px(lens,x,y,0)-px(clear,x,y,0));
    if(d<=14)foreground=Math.max(foreground,Math.abs(px(lens,x,y,2)-px(clear,x,y,2)));
  }
  t.diagnostic(JSON.stringify({id:'08.03',cards,bleed,foreground}));
  const focus=cards[1],ideal=apertureReference(12);
  assert.equal(focus.edge,focus.control);assert.equal(focus.spot.area,focus.base);
  for(const c of [cards[0],cards[2]]){
    assert.ok(c.edge>c.control+6);assert.ok(c.spot.area>c.base*10);
    assert.ok(c.spot.axes<1.3);assert.ok(c.spot.outer>=11&&c.spot.outer<ideal.outer+1.5);
    // Measured brightness is display-mapped, the reference is linear light.
    assert.ok(Math.abs(c.spot.rms-ideal.rms)<2);
    assert.ok(Math.min(...c.spot.sectors)>8);
  }
  assert.ok(bleed<20);assert.ok(foreground<3);
  await p.check();
});

test('08.04 independent high-intensity ghost, horizontal streak, and bloom',async t=>{
  const p=await stage(t,'08.04');
  const both=await p.pixels();await p.set({flare:0});const bloom=await p.pixels();
  const q=await p.variant('control',s=>s.replace('bloom:0.18','bloom:0.0'));
  const flare=await q.pixels();await q.set({flare:0});const clear=await q.pixels();
  const peak=(a,b,x,y,w,h)=>{
    let v=0;
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)v=Math.max(v,px(a,i,j)-px(b,i,j));
    return v;
  };
  const ghost=peak(flare,clear,244,101,85,14),streak=peak(flare,clear,105,104,24,8);
  const dim=peak(flare,clear,105,50,24,8),halo=peak(bloom,clear,91,114,10,12);
  const together=peak(both,bloom,244,101,85,14);
  t.diagnostic(JSON.stringify({id:'08.04',ghost,streak,dim,halo,together}));
  assert.ok(Math.min(ghost,streak,halo,together)>6);assert.ok(dim<3);
  await p.check();await q.check();
});

test('08.05 material-aligned temporal flicker, retained low-frequency contrast and trailing ghosts',async t=>{
  const p=await stage(t,'08.05');
  const sequences=await p.ev(`(async()=>{
    const w=wl.world,s=await w.snapshot();
    async function record(taa){
      w.restore(s);w.cinema.set({taa});w.cinema.reset();
      const rows=[];
      for(let k=0;k<=32;k++){
        if(k)wl.step(1);
        const img=await wl.pixels();
        if(k<9)continue;
        rows.push([78,138].map(y=>Array.from({length:384},(_,i)=>img[4*(y*384+i)+1])));
      }
      return rows;
    }
    return [await record(0),await record(0.9)];
  })()`,60000);
  function measure(rows,band){
    let trail=0;
    const profiles=rows.map((pair,k)=>{
      const x0=92+6.25*(k+9),r=pair[band];
      for(let x=Math.ceil(x0-84);x<x0-67;x++)trail=Math.max(trail,r[x]);
      return Array.from({length:96},(_,i)=>{
        const x=x0+i-48,lo=Math.floor(x),f=x-lo;
        return r[lo]*(1-f)+r[lo+1]*f;
      });
    });
    const flicker=mean(profiles[0].map((_,i)=>std(profiles.map(row=>row[i]))));
    const contrast=mean(profiles.map(row=>std(row)));
    return {flicker:round(flicker),contrast:round(contrast),trail};
  }
  const [off,on]=sequences.map(rows=>({low:measure(rows,0),high:measure(rows,1)}));
  t.diagnostic(JSON.stringify({id:'08.05',frames:24,off,on}));
  assert.ok(off.high.flicker>10);assert.ok(on.high.flicker<.85*off.high.flicker);
  assert.ok(on.low.contrast>.7*off.low.contrast);
  // Low frequency jitter is visible separately from high frequency aliasing.
  assert.ok(on.low.flicker<off.low.flicker+6);
  assert.ok(Math.max(on.high.trail,on.low.trail)<5);
  await p.check();
});

test('08.06 exposure shifts by a stop, HDR highlights remain distinguishable, saturation and contrast act separately',async t=>{
  const p=await stage(t,'08.06');
  const ladder=img=>Array.from({length:12},(_,i)=>px(img,27+30*i,82));
  const evMinus=ladder(await p.pixels());
  await p.set({exposure:0});const rgb=await p.pixels(),evZero=ladder(rgb);
  await p.set({saturation:0});const mono=await p.pixels();
  await p.set({saturation:1,contrast:1.4});const steep=ladder(await p.pixels());
  const chroma=img=>Math.abs(px(img,237,134,0)-px(img,237,134,2));
  const color=chroma(rgb),gray=chroma(mono);
  t.diagnostic(JSON.stringify({id:'08.06',evMinus,evZero,steep,color,gray}));
  for(let i=0;i<12;i++){
    assert.ok(Math.abs(evMinus[i]-neutralCode(2**(i-7),-1))<=2);
    assert.ok(Math.abs(evZero[i]-neutralCode(2**(i-7),0))<=2);
    if(i===0)continue;
    assert.ok(evMinus[i]>=evMinus[i-1]);assert.ok(Math.abs(evZero[i-1]-evMinus[i])<=2);
  }
  assert.ok(evMinus[10]>evMinus[9]&&evMinus[9]>evMinus[8]);
  assert.ok(steep[3]<evZero[3]&&steep[7]>evZero[7]);assert.ok(color>40&&gray<3);
  await p.check();
});
