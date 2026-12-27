// Real frame readback at cell, pole and detail boundaries. No injected
// scene code or host camera. The harness only advances the standard clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {launch,diff} from './browser.mjs';
import {serve} from '../wl.mjs';
import {ROOT} from './util.mjs';

const width=640,height=360,f=height*Math.sqrt(3)/2;
function marker(pixels,k,x,y){
  let n=0,sx=0,sy=0;
  for(let i=0;i<pixels.length;i+=4){
    if(pixels[i+k]>252&&pixels[i+(k+1)%3]<3&&pixels[i+(k+2)%3]<3){
      n++;sx+=((i/4)%width)+.5;sy+=Math.floor(i/4/width)+.5;
    }
  }
  assert.ok(n>50,'missing marker channel '+k);
  const delta=Math.max(Math.abs(sx/n-x),Math.abs(sy/n-y));
  assert.ok(delta<.51,'marker centre displacement '+delta);
  return delta;
}

async function sequence(id,frames,check){
  const host=await serve(resolve(ROOT,'acceptance',id.slice(0,2),id+'.wl'));
  let b;
  try{
    b=await launch({width,height});
    const page=await b.page(host.url+'?manual=1&size='+width+'x'+height);
    await page.ready();
    await page.settle();
    let first,prev,ms=0,frame=0,worst=0;
    for(const n of frames){
      if(n>frame)await page.ev('wl.step('+(n-frame)+')');
      frame=n;
      const px=await page.pixels(0);
      assert.equal(px.length,4*width*height);
      worst=Math.max(worst,check(px,n));
      if(prev)ms=Math.max(ms,diff(prev,px).meanAbs);
      first??=px;prev=px;
    }
    assert.ok(ms>0.1,'motion absent');
    assert.equal(diff(first,prev).max,0,'complete loop returns to its start');
    assert.deepEqual(await page.ev('[wl.trap,wl.renderer.errors,wl.renderer.info.fallback]'),[null,[],false]);
    assert.deepEqual(page.errors(),[]);
    console.log(JSON.stringify({id,frames:frames.length,worstCentrePixels:worst,maxMeanAbsChange:ms}));
    await page.close();
  }finally{await b?.close();host.stop();}
}

test('03.03 a physical scale transition preserves depth order and subpixel registration',async()=>{
  const frames=[0,240,360,480,600,680,710,719,720,721,748,760,820,900,960,1080,1200,1440,1920,2160,2640,2880];
  await sequence('03.03',frames,px=>{
    const center=4*(width*180+320),rim=center+4*18;
    assert.ok(px[center]>252&&px[center+2]<3,'red front surface');
    assert.ok(px[rim+2]>252&&px[rim]<3,'blue rear surface');
    return Math.max(marker(px,0,320,180),marker(px,1,320+f*1.25/3.25,180));
  });
});

test('06.08 landmarks retain their expected parallax through a full high-speed dive',async()=>{
  const frames=[0,1,90,119,120,121,180,240,359,360,361,478,480,599,600,601,718,720,722,839,840,841,960,1079,1080,1081,1199,1319,1320,1321,1440];
  await sequence('06.08',frames,(px,n)=>{
    const a=n*Math.PI/240,b=n*Math.PI/90;
    let err=0;
    for(const [k,x,y,z] of [[0,-1.1,.3,.68],[1,1.1,-.35,-.68]]){
      const h=y*Math.cos(a)-z*Math.sin(a),d=4-y*Math.sin(a)-z*Math.cos(a);
      const u=320+f*(x*Math.cos(b)-h*Math.sin(b))/d;
      const v=180-f*(x*Math.sin(b)+h*Math.cos(b))/d;
      err=Math.max(err,marker(px,k,u,v));
    }
    return err;
  });
});
