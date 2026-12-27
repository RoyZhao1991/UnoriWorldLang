import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';
import {diff} from './browser.mjs';
import {png} from '../src/image.mjs';

const digest=data=>createHash('sha256').update(data).digest('hex');
const file=new URL('../examples/motes/main.wl',import.meta.url);
const left=[0,0,24,180],below=[0,174,320,180];
const k=.38*(1.55-.55*.38**2);

// Outside the wing silhouette, with the blue lamp beyond its cutoff and
// the environment disabled, only the amber lamp lights the dust layer.
// Its unknown opacity, attenuation and albedo cancel in the reverse/forward
// ratio. Compare before tone mapping, dither and bloom.
function phaseRatio(t,forward,reverse){
  let error=0,checked=0,min=Infinity,max=0;
  for(let y=left[1];y<left[3];y++)for(let x=left[0];x<left[2];x++){
    const u=(x-159.5)/270,v=(89.5-y)/270;
    const px=7.436*u,py=7.436*v;
    assert.ok(Math.hypot(4.94-px,py,6.85-5.44)>8.5);
    const a=-2.3-px,b=-.46-py,c=6.5-5.44;
    const cosine=(a*u+b*v+c)/(Math.hypot(a,b,c)*Math.hypot(u,v,1));
    const expected=((1-k*cosine)/(1+k*cosine))**2;
    min=Math.min(min,expected);max=Math.max(max,expected);
    const i=((y-left[1])*(left[2]-left[0])+x-left[0])*3;
    for(let j=i;j<i+3;j++){
      if(forward.hdr[j]<.0001)continue;
      const ratio=reverse.hdr[j]/forward.hdr[j];
      error=Math.max(error,Math.abs(ratio/expected-1));
      checked++;
    }
  }
  t.diagnostic(JSON.stringify({checked,min,max,error}));
  assert.ok(checked>=12000&&min<.8&&max>1.5&&error<.004);
}

// The bottom six rows pass under the wings. Intersect each dust-to-lamp
// segment with the shutter at Z=5.83. In each channel the surviving flux
// fraction cancels the dust's procedural grain and the mirror response.
function shutterRatio(t,open,closed){
  let checked=0,error=0,cool=0,warm=0;
  for(let y=174;y<180;y++)for(let x=0;x<320;x++){
    const u=(x-159.5)/270,v=(89.5-y)/270;
    const px=7.436*u,py=7.436*v;
    function light(lx,ly,lz,radius){
      const a=lx-px,b=ly-py,c=lz-5.44;
      const d=Math.hypot(a,b,c);
      const mu=(a*u+b*v+c)/(d*Math.hypot(u,v,1));
      const w=(1-(d/radius)**4)**2/((1-k*mu)**2*(d*d+.35));
      const edge=Math.abs(px+a*(5.83-5.44)/c-.35)-.315;
      return {w,edge};
    }
    const blue=light(.92,.82,6.85,8.5),gold=light(-2.3,-.46,6.5,7.5);
    if(Math.min(Math.abs(blue.edge),Math.abs(gold.edge))<.0001)continue;
    if(blue.edge<0)cool++;
    if(gold.edge<0)warm++;
    for(let j=0;j<3;j++){
      const i=((y-174)*320+x)*3+j;
      if(open.hdr[i]<.0001)continue;
      const b=[24,38,51][j]*blue.w,g=[48,25,8][j]*gold.w;
      const fraction=((blue.edge<0?0:b)+(gold.edge<0?0:g))/(b+g);
      error=Math.max(error,Math.abs(closed.hdr[i]/open.hdr[i]-fraction));
      checked++;
    }
  }
  t.diagnostic(JSON.stringify({shadow:{checked,cool,warm,error}}));
  assert.ok(checked>=5000&&cool>150&&warm>150&&error<.003);
}

test('Motes reflects animated particle wings, probe fill, a real shadow and the phase response',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const step=n=>p.ev('wl.step('+n+');true');
    const key=async code=>{await p.key(code,true);await p.key(code,false);await step(1);};
    const image=()=>p.pixels();
    const hash=async()=>digest(await image());
    await key('KeyR');
    const start=await image();
    await key('Space');
    await step(19);
    assert.equal(await hash(),digest(start));
    assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),260);
    await key('KeyB');
    const shadow=await image();
    assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),262);
    const blocked=diff(start,shadow);
    assert.ok(blocked.pctOver16>2);
    await key('KeyB');
    assert.equal(await hash(),digest(start));
    await key('KeyL');
    const env=await image();
    await key('KeyB');
    assert.equal(await hash(),digest(env)); // the black vane and backstop are identical without lamps
    await key('KeyB');
    await key('KeyE');
    const dark=await image();
    let peak=0;
    for(let i=0;i<dark.length;i++)if(i%4!==3)peak=Math.max(peak,dark[i]);
    const fill=diff(env,dark);
    t.diagnostic(JSON.stringify({blocked,fill,peak}));
    assert.ok(peak<=1&&fill.pctOver16>2);
    await key('KeyL');
    const clear=await linearFrame(p,below);
    await key('KeyB');
    shutterRatio(t,clear,await linearFrame(p,below));
    await key('KeyB');
    for(const [type,x] of [['mousePressed',160],['mouseMoved',316],['mouseReleased',316]]){
      await p.mouse(type,x,90,{button:'left',buttons:type==='mouseReleased'?0:1});
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      await step(1);
    }
    assert.ok(Math.abs((await p.ev('wl.state("main.beam")'))[0]-4.94)<.001);
    const forward=await linearFrame(p,left);
    await key('KeyP');
    const reverse=await linearFrame(p,left);
    phaseRatio(t,forward,reverse);
    const initialG=await p.ev('wl.state("main.g")');
    await p.mouse('mouseWheel',160,90,{deltaX:0,deltaY:-101});
    await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    await step(1);
    assert.ok((await p.ev('wl.state("main.g")'))>initialG);
    assert.notEqual(await hash(),digest(reverse.rgba));
    await key('KeyR');
    assert.equal(await hash(),digest(start));
    await step(44);
    const closed=await image(),motion=diff(start,closed);
    assert.ok(motion.pctOver16>5);
    await key('KeyR');
    await step(44);
    assert.equal(await hash(),digest(closed));
    assert.deepEqual(await p.ev('[wl.trap,wl.lost,wl.renderer.errors,wl.renderScale]'),[null,0,[],1]);
    t.diagnostic(JSON.stringify({motion,initial:digest(start),closed:digest(closed)}));
  });
});

test('Motes standalone release freezes, reverses the phase, restores and resumes through the real keys',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev('!wl.prog&&!wl.step&&location.protocol==="file:"'));
    const capture=async code=>{
      if(code){await p.key(code,true);await p.key(code,false);}
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
      return png(await p.shot()).rgba;
    };
    await capture('Space');
    const before=await capture('KeyH');
    assert.equal(digest(await capture()),digest(before));
    const backward=await capture('KeyP');
    assert.equal(digest(await capture('KeyP')),digest(before));
    const moving=await capture('Space');
    const phase=diff(before,backward),motion=diff(before,moving);
    t.diagnostic(JSON.stringify({phase,motion}));
    assert.ok(phase.pctOver16>10&&motion.pctOver16>1);
    assert.ok(await p.ev('document.getElementById("trap").hidden'));
  },true);
});
