import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {skies,reference,coverage} from './lighting-wl-reference.mjs';

const file=i=>join(ROOT,'acceptance','07','07.0'+i+'.wl');
function open(i,options={}){
  const build=compile(file(i),options);
  assert.deepEqual(build.diags.list,[]);
  const p=instantiate(build);
  p.init();
  return {build,p,api:ports(p).api,offset:name=>build.meta.layout[name].addr>>2};
}
test('07.01–08 checked WL programs, nonempty draws, finite camera data and -O0 replay',()=>{
  for(let i=1;i<=8;i++){
    const {build,p,offset}=open(i,{verify:validate,portable:true,release:true});
    const q=open(i,{opt:false}).p;
    assert.ok(build.proof.ok);
    for(let frame=0;frame<3;frame++){
      p.tick();q.tick();
      p.view(0,192,128);q.view(0,192,128);
      assert.ok(p.i32[offset('stats')]>0);
      assert.ok(p.f32.subarray(offset('frame'),offset('frame')+40).every(Number.isFinite));
      assert.equal(p.hash(),q.hash());
    }
  }
});
test('07.06 light selection equals all 4096 candidates, including boundaries and empty views',t=>{
  const {api,p,offset}=open(6);
  const lo=offset('lights');
  let peak=0,empty=0;
  for(let i=-2;i<180;i++){
    const center=i===-2?[0,0]:i===-1?[25.2,-25.2]:[30*Math.sin(i*.127),27*Math.cos(i*.35)];
    const expected=[];
    for(let y=0;y<64;y++)for(let x=0;x<64;x++){
      const a=(x-31.5)*.8,b=(y-31.5)*.8;
      const dx=Math.max(0,Math.abs(a-center[0])-.9),dy=Math.max(0,Math.abs(b-center[1])-.6);
      if(Math.hypot(dx,dy,.55)<1.2)expected.push([a,b]);
    }
    const lights=fullScan=>{
      api.write({center,fullScan});p.view(0,192,128);
      const count=p.f32[offset('frame')+39];
      return [...p.f32.subarray(lo,lo+count*8)];
    };
    const actual=lights(false);
    assert.equal(actual.length,expected.length*8);
    assert.deepEqual(actual,lights(true));
    expected.forEach(([x,y],k)=>assert.ok(Math.hypot(actual[8*k]-x,actual[8*k+1]-y)<1e-5));
    peak=Math.max(peak,expected.length);
    empty+=expected.length===0;
  }
  assert.ok(peak>=16&&peak<=30&&empty>0);
  t.diagnostic(JSON.stringify({peak,empty}));
});
test('07.07 independent f64 transfer integration under long paths, backlight, horizon and foreground cuts',t=>{
  const {api,p}=open(7);
  let pathError=0,throughError=0,rgbError=0,count=0;
  for(const sky of skies)for(const x of [-.55,-.16,0,.01,.44])for(const y of [-.12,-.000001,0,.005,.22,.4]){
    const probe=[x,y];
    const expected=reference(sky,probe);
    api.write({...sky,probe});p.tick();
    const a=api.read();
    pathError=Math.max(pathError,Math.abs(a.opticalPath/expected.opticalPath-1));
    for(let i=0;i<3;i++){
      assert.ok(a.transmittance[i]>=0&&a.transmittance[i]<=1&&Number.isFinite(a.radiance[i]));
      throughError=Math.max(throughError,Math.abs(a.transmittance[i]-expected.transmittance[i]));
      rgbError=Math.max(rgbError,Math.abs(a.radiance[i]-expected.radiance[i]));
    }
    count++;
  }
  t.diagnostic(JSON.stringify({count,pathError,throughError,rgbError}));
  assert.ok(pathError<.00001&&throughError<.00001&&rgbError<.0001);
});
test('07.08 projected WL coverage against independent interval clipping across magnification and minification',t=>{
  const {api,p}=open(8);
  let maxError=0,count=0;
  for(const pixels of [128,1080,2160])for(const metres of [1,2.31,6.7,8,16.03,40.72,64]){
    const w=16*metres/pixels;
    for(let i=-85;i<=85;i++){
      const probe=[Math.fround(i*.119),Math.fround(i*.47)];
      api.write({pixels,metres,probe});p.tick();
      const a=api.read().coverage;
      const x=coverage(probe[0],w,.22),y=coverage(probe[1],w,.37);
      const expect=[x,y,1-(1-x)*(1-y)];
      a.forEach((v,c)=>{
        assert.ok(v>=-1e-6&&v<=1.000001);
        maxError=Math.max(maxError,Math.abs(v-expect[c]));
      });
      count++;
    }
  }
  t.diagnostic(JSON.stringify({count,maxError}));
  assert.ok(maxError<.00005);
});
