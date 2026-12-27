// Inputs and RGBA readback only. All lighting, geometry, materials and
// motion belong to independently compiled WorldLang programs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch,diff} from './browser.mjs';
import {ROOT} from './util.mjs';
import {skies,reference,encode,coverage} from './lighting-wl-reference.mjs';

const W=192,H=128;
const rgb=(a,x=96,y=64)=>Array.from(a.subarray((y*W+x)*4,(y*W+x)*4+3));
const linear=Uint8Array.from({length:256},(_,i)=>i);
const decode=Array.from(linear,b=>b/255<.04045?b/255/12.92:((b/255+.055)/1.055)**2.4);
const percentile=(values,q)=>values.sort((a,b)=>a-b)[Math.floor(q*(values.length-1))];
function errors(){
  let count=0,squares=0,max=0;
  return {
    add(v){assert.ok(Number.isFinite(v));count++;squares+=v*v;max=Math.max(max,Math.abs(v));},
    report(){return {count,rmse:Math.sqrt(squares/count),max};}
  };
}
test('07 actual WebGPU images from eight standalone WL programs',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-lighting-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:384,height:256,developer:false});
  t.after(()=>browser.close());
  async function run(id,name,check){
    await t.test(id+' '+name,async t=>{
      const file=join(dir,id+'.html');
      writeFileSync(file,webPage(compile(join(ROOT,'acceptance','07',id+'.wl'),{portable:true})));
      const p=await browser.page(pathToFileURL(file).href+'?manual=1&size='+W+'x'+H);
      try{
        await p.ready(40000);await p.settle();
        const show=async values=>{
          await p.ev('wl.io.write('+JSON.stringify(values)+');true');
          const a=await p.pixels(0);
          assert.equal(a.length,4*W*H);
          return a;
        };
        await check(show,t);
        assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
        assert.deepEqual(p.errors(),[]);
      }finally{await p.close();}
    });
  }

  await run('07.07','low sun, backlight, 56 km, volumetric phase, depth cut and wind',async(show,t)=>{
    const stats=errors(),worst=[],p95=[];
    for(const sky of skies){
      const a=await show(sky);
      const metric=errors();
      for(let j=12;j<H-10;j+=11)for(let i=9;i<W-9;i+=12){
        const dx=(i+.5-W/2)/H,dy=(H/2-j-.5)/H;
        const ref=encode(reference(sky,[dx,dy]).radiance),pix=rgb(a,i,j);
        for(let k=0;k<3;k++){
          const v=pix[k]-ref[k];metric.add(v);stats.add(v);p95.push(Math.abs(v));
        }
      }
      worst.push(metric.report().max);
    }
    const all=stats.report();
    const first=await show({...skies[2],power:2.0,variation:1,density:.24,drift:0});
    const wind=diff(first,await show({drift:2.0}));
    const replay=diff(first,await show({drift:0}));
    t.diagnostic(JSON.stringify({all,p95:percentile(p95,.95),worst,wind,replay}));
    assert.ok(all.rmse<1.6&&all.max<6&&percentile(p95,.95)<3);
    assert.ok(wind.meanAbs>2&&wind.pctOver16>1);
    assert.equal(replay.max,0);
  });
  await run('07.08','axial and grid coverage on a moving camera, with a point-sampled control',async(show,t)=>{
    const metric=errors(),temporal=errors(),raw=errors(),rawTemporal=errors();
    let prior=null,nearLo=1,nearHi=0,farMean=0,count=0;
    // Optical zoom plus a subpixel pan through repeated high-frequency cells.
    for(const [n,metres] of [64,48.2,35.7,25,16,11,8,7.55,6.2,5,4,3,2,1.5,1].entries()){
      const shift=[.03+n*.097,.13+n*.143];
      const a=await show({metres,shift,filtered:true}),b=await show({filtered:false});
      const w=metres*16/H;
      const X=Array.from({length:W},(_,i)=>coverage(shift[0]+(i+.5-W/2)*w,w,.22));
      const Y=Array.from({length:H},(_,j)=>coverage(shift[1]+(H/2-j-.5)*w,w,.37));
      const residuals=new Float32Array(W*H*4),point=new Float32Array(residuals.length);
      for(let j=3;j<H-3;j+=2)for(let i=3;i<W-3;i+=2){
        const p=4*(W*j+i),expect=[X[i],Y[j],1-(1-X[i])*(1-Y[j])];
        for(let k=p;k<p+3;k++){
          residuals[k]=decode[a[k]]-expect[k-p];
          point[k]=decode[b[k]]-expect[k-p];
          metric.add(residuals[k]);raw.add(point[k]);
          if(prior){
            temporal.add(residuals[k]-prior.residuals[k]);
            rawTemporal.add(point[k]-prior.point[k]);
          }
        }
        if(metres===1){nearLo=Math.min(nearLo,decode[a[p+2]]);nearHi=Math.max(nearHi,decode[a[p+2]]);}
        if(metres===64){farMean+=decode[a[p+2]];count++;}
      }
      prior={residuals,point};
    }
    farMean/=count;
    const a=metric.report(),b=temporal.report(),rawA=raw.report(),rawB=rawTemporal.report();
    t.diagnostic(JSON.stringify({a,b,rawA,rawB,nearLo,nearHi,farMean}));
    assert.ok(a.rmse<.003&&a.max<.008&&b.rmse<.004);
    assert.ok(rawA.rmse>10*a.rmse&&rawB.rmse>10*b.rmse);
    assert.ok(nearHi-nearLo>.98&&Math.abs(farMean-(1-.78*.63))<.005);
  });
  await run('07.01','patina transition and two absorbing layers',async(show,t)=>{
    const dry=await show({coat:0,liquid:0});
    const varnish=await show({coat:1}),wet=await show({liquid:1});
    const copper=await show({patina:-1,coat:0,liquid:0}),oxide=await show({patina:1});
    const v=diff(dry,varnish),w=diff(varnish,wet);
    t.diagnostic(JSON.stringify({v,w,brass:rgb(copper),oxide:rgb(oxide)}));
    assert.ok(v.meanAbs>2&&w.meanAbs>2);
    assert.ok(rgb(copper)[0]>rgb(copper)[2]&&rgb(oxide)[1]>rgb(oxide)[0]);
    assert.equal(diff(dry,await show({patina:0})).max,0);
  });
  await run('07.02','a receiver behind the direct cosine needs the relay',async(show,t)=>{
    const a=await show({}),off=await show({gain:0}),direct=await show({gain:2,relay:false});
    const moved=await show({relay:true,shift:1.0});
    let count=0,peak=0,leak=0;
    for(let y=65;y<84;y++)for(let x=97;x<116;x++){
      const k=4*(W*y+x);
      peak=Math.max(peak,a[k]);
      leak=Math.max(leak,off[k],direct[k],moved[k]);
      if(a[k]>10&&a[k]>a[k+1])count++;
    }
    t.diagnostic(JSON.stringify({count,peak,leak}));
    assert.ok(count>4&&peak>20&&leak<4);
    assert.equal(diff(a,await show({shift:0})).max,0);
  });
  await run('07.03','offscreen nearest hit, translated proxy, removal and replay',async(show,t)=>{
    const a=await show({}),b=await show({shift:1.0}),c=await show({sphere:false,box:false});
    t.diagnostic(JSON.stringify({sphere:rgb(a),box:rgb(b),empty:rgb(c)}));
    // Compare the blue sphere centroid to the mirror image seen from a
    // virtual eye at z=-2. Tone mapping does not preserve pure primaries.
    function center(image){
      let n=0,x=0;
      for(let k=0;k<W*H;k++)if(image[k*4+2]>image[k*4]+120){x+=k%W+.5;n++;}
      assert.ok(n>400);
      return x/n;
    }
    const delta=center(b)-center(a);
    const ideal=H/(2*Math.tan(.87266/2)*5);
    assert.ok(Math.abs(delta-ideal)<1);
    assert.ok(rgb(a)[2]-rgb(a)[0]>130&&rgb(b)[0]-rgb(b)[2]>130);
    assert.ok(rgb(c).every(v=>v<5)&&diff(a,b).pctOver16>1);
    assert.equal(diff(a,await show({sphere:true,box:true,shift:0})).max,0);
  });
  await run('07.04','permuting three overlapping transparent sheets',async(show,t)=>{
    const a=await show({}),b=await show({reverse:true}),c=await show({layers:2});
    const d=diff(a,b);
    t.diagnostic(JSON.stringify({order:d,triple:rgb(a),pair:rgb(c)}));
    assert.ok(d.max<=2&&rgb(a).every(v=>v>60));
    assert.ok(rgb(a)[2]>rgb(c)[2]+50);
  });
  await run('07.05','neutral plate, chromatic attenuation, refracted edge and opaque foreground',async(show,t)=>{
    const bare=await show({showGlass:false});
    const clear=await show({showGlass:true,index:1,thickness:0});
    const thin=await show({thickness:.2}),thick=await show({thickness:.8});
    const tilted=await show({thickness:.8,index:1.52});
    const a=rgb(bare,111),b=rgb(thin,111),c=rgb(thick,111),front=rgb(tilted,141);
    t.diagnostic(JSON.stringify({a,b,c,front,neutral:diff(bare,clear),refract:diff(thick,tilted)}));
    assert.ok(diff(bare,clear).meanAbs<1);
    assert.ok(a[0]>b[0]&&b[0]>c[0]&&c[2]>c[1]&&c[1]>c[0]);
    assert.ok(front[0]>190&&front[1]<5);
    for(const frame of [clear,thin,thick])assert.deepEqual(front,rgb(frame,141));
    assert.ok(rgb(tilted,99)[2]+50<rgb(thick,99)[2]);
  });
  await run('07.06','bounded and exhaustive light paths, moving blocker, empty lattice exterior',async(show,t)=>{
    const open=await show({blocker:false}),shadow=await show({blocker:true});
    const moved=await show({offset:.5}),sample=await show({center:[3.82,-.73]});
    const dense=await show({fullScan:true}),outside=await show({center:[32,32]});
    let dark=0;
    for(let y=42;y<85;y++)for(let x=65;x<126;x++){
      if(Math.abs(x-95.5)<6)continue;
      const k=4*(W*y+x);
      if(open[k]-shadow[k]>8)dark++;
    }
    t.diagnostic(JSON.stringify({dark,change:diff(moved,shadow),sparse:diff(sample,dense),outside:rgb(outside)}));
    assert.ok(dark>20&&diff(moved,shadow).meanAbs>2);
    assert.ok(diff(sample,dense).max<=1&&rgb(outside).every(v=>v<4));
  });
});
