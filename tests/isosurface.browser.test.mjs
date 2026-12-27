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
import {field,reference} from './isosurface-reference.mjs';

const size=512,mid=size/2;
function gold(p,x,y){
  const i=(y*size+x)*4;
  return p[i]-p[i+1]>15 && p[i]-p[i+2]>35;
}
function profile(p,phase){
  const {inner,outer}=reference(phase),lo=size*inner,hi=size*outer;
  let mismatches=0,worst=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const r=Math.hypot(x+.5-mid,y+.5-mid);
    if(gold(p,x,y)!==(r<lo||r>hi)){
      mismatches++;
      worst=Math.max(worst,Math.min(lo>0?Math.abs(r-lo):Infinity,Math.abs(r-hi)));
    }
  }
  return {phase,lo,hi,mismatches,worst};
}
// Independent oblique rays. Omit tangencies near the surface, where
// discretization can change coverage. No geometry from WL is read.
function oblique(p,phase,angle){
  const s=Math.sin(angle),c=Math.cos(angle);
  let inside=0,outside=0,missed=0;
  for(let y=0;y<size;y+=4)for(let x=0;x<size;x+=4){
    const a=(x+.5-mid)/size,b=(mid-y-.5)/size;
    let min=Infinity;
    for(let i=0;i<=128;i++){
      const d=1.75+2.5*i/128;
      min=Math.min(min,field([(3-d)*s+d*a*c,d*b,(3-d)*c-d*a*s],phase));
    }
    if(Math.abs(min)<.08)continue;
    if(min<0)inside++;
    else outside++;
    if(gold(p,x,y)!==(min>0))missed++;
  }
  return {inside,outside,missed};
}
test('04.04 WebGPU projects reconstructed skin and sees the backplate through the opening',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-section-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'main.html');
  writeFileSync(file,webPage(compile(join(ROOT,'acceptance/04/04.04-surface.wl'),{portable:true})));
  const b=await launch({width:size,height:size,developer:false});
  t.after(()=>b.close());
  const p=await b.page(pathToFileURL(file).href+'?manual=1&size='+size+'x'+size);
  await p.ready(45000);
  await p.settle();
  async function show(phase,azimuth=0,contrast=true){
    await p.ev('wl.io.write('+JSON.stringify({phase,azimuth,contrast})+');true');
    return p.pixels();
  }
  const start=await p.pixels();
  const closed=await show(0,0,false),opened=await show(1,0,false);
  assert.equal(diff(start,closed).max,0);
  assert.ok(!gold(closed,mid,mid)&&gold(opened,mid,mid));
  assert.ok(diff(closed,opened).pctOver16>10);
  for(const phase of [0,.25,.49,.5,.51,.75,1]){
    const result=profile(await show(phase),phase);
    t.diagnostic(JSON.stringify(result));
    assert.ok(result.worst<3,'coverage error outside the silhouette tolerance');
  }
  const side=await show(.75,.48);
  const rays=oblique(side,.75,.48);
  t.diagnostic(JSON.stringify(rays));
  assert.ok(rays.inside>3000&&rays.outside>3000);
  assert.equal(rays.missed,0);
  assert.equal(diff(closed,await show(0,0,false)).max,0);
  assert.equal(diff(side,await show(.75,.48)).max,0);
  await show(-1,0,false);
  await p.ev('wl.step(262)');
  const opening=await p.pixels();
  await p.ev('wl.step(262)');
  const returnTrip=await p.pixels();
  assert.ok(!gold(start,mid,mid)&&gold(opening,mid,mid)&&!gold(returnTrip,mid,mid));
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost]'),[null,[],0]);
  assert.deepEqual(p.errors(),[]);
});
