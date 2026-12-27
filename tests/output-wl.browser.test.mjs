import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';

const source=readFileSync(new URL('../acceptance/08/extended.wl',import.meta.url),'utf8');
const encode=v=>v<.0031308?12.92*v:1.055*v**(1/2.4)-.055;
const close=(v,x,d=.003)=>assert.ok(Math.abs(v-x)<=d,v+' != '+x);

test('08.06 extended target preserves superwhite radiance and converts linear primaries before encoding',async t=>{
  const run=await harness(t);
  for(const [gamut,curve,headroom] of [['display-p3','linear',4],['srgb','reinhard',2],['display-p3','linear',1],['srgb','aces',4]]){
    const wl=source.replace('display-p3',gamut).replace('curve:"linear"','curve:"'+curve+'"').replace('headroom:4.0','headroom:'+headroom+'.0');
    await run({source:wl},async p=>{
      const data=await p.ev(`(async()=>{
        wl.frame(0);
        const config=document.querySelector('canvas').getContext('webgpu').getConfiguration();
        const native=await wl.renderer.readback(0,true),sdr=await wl.pixels();
        const half=native.BYTES_PER_ELEMENT===2;
        const rgba=half?new Float16Array(native.buffer):Array.from(native,x=>x/255);
        const samples=(a,y)=>[40,100,160,220,280].map(x=>Array.from(a.slice(4*(320*y+x),4*(320*y+x+1))));
        const again=await wl.renderer.readback(0,true);
        return {format:config.format,gamut:config.colorSpace,mode:config.toneMapping.mode,half,
          white:samples(rgba,63),red:samples(rgba,117),preview:samples(sdr,117),bytes:sdr.length,
          repeat:native.every((v,i)=>v===again[i]),errors:wl.renderer.errors};
      })()`);
      t.diagnostic(JSON.stringify({gamut,curve,headroom,...data}));
      assert.deepEqual(data.errors,[]);
      assert.equal(data.gamut,gamut);
      assert.equal(data.mode,headroom>1?'extended':'standard');
      assert.equal(data.half,headroom>1);
      assert.equal(data.bytes,320*180*4);assert.ok(data.repeat);
      if(headroom>1)assert.equal(data.format,'rgba16float');
      if(curve==='aces'){
        assert.ok(data.white[4][0]>data.white[3][0]&&data.white[3][0]>1);
        return;
      }
      for(const [k,x] of [.25,.5,1,2,4].entries()){
        const v=curve==='linear'?Math.min(x,headroom):x/(1+x/headroom);
        const rgb=gamut==='srgb'?[1,0,0]:[.822462,.033194,.017083];
        for(let i=0;i<3;i++){
          close(data.white[k][i],encode(v),.006);
          close(data.red[k][i],encode(v*rgb[i]),.006);
          close(data.preview[k][i],i?0:255*Math.min(1,encode(v)),2);
        }
        assert.equal(data.white[k][3],1);
      }
    });
  }
});
test('08.06 portable release uses the declared extended Display P3 surface',async t=>{
  const run=await harness(t);
  await run({source},async p=>{
    const output=await p.ev(`(()=>{const c=document.querySelector('canvas').getContext('webgpu').getConfiguration();return [c.format,c.colorSpace,c.toneMapping.mode]})()`);
    assert.deepEqual(output,['rgba16float','display-p3','extended']);
  },true);
});
