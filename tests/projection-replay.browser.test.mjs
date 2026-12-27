import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';

const width=640,height=360;
const hash=b=>createHash('sha256').update(b).digest('hex');
// Numbers advance fixed simulation ticks. Other entries deliver one input
// followed by one tick. The two pages start from the same compiled Wasm.
const scenes=[
  ['veil',12,[1,90,510,97,134,50,'Digit1','Digit1','Digit2','Digit2','ArrowLeft','ArrowRight','slider','drag','wheel',90,170,'KeyR']],
  ['frost',16,[1,'Digit2','Digit1','Space','ArrowRight','ArrowLeft','Digit2','KeyR']],
  ['prism',6,[1,'KeyJ','KeyJ','KeyJ','KeyK','Space','Digit1','Digit2','KeyR']],
  ['volumes',6,[1,'Digit1','Digit2','Digit1','Space','KeyR']],
  ['lucid',6,[1,64,107,95,197,'Digit1','Digit2','Digit1','ArrowRight','Digit2','Digit3','KeyL','KeyR']],
  ['origin',6,[1,'ArrowLeft','ArrowRight','KeyT','KeyT','Space','Digit1','Digit2','Digit1','KeyR']],
  ['overlap',6,[1,'ArrowRight','ArrowRight','ArrowRight','ArrowLeft','Digit1','Digit2','Digit1','Space','KeyR']]
];

function program(label,samples){
  const file=join(ROOT,label==='veil'||label==='lucid'?'examples/'+label+'/main.wl':'acceptance/07/mirror-'+label+'.wl');
  let source=readFileSync(file,'utf8');
  if(samples===6){
    // Leave primary mirror finishes alone. Only change the closed medium.
    source=source.replace('cinema {','cinema {rayRoughSamples:6,')
      .replace(/(boundary:true,[^}]*?)rough:0\.0/,'$1rough:0.225');
    assert.match(source,/boundary:true,[^}]*?rough:0\.225/);
  }
  const c=compile(file,{portable:true,readFile:overlay({[file]:source})});
  assert.equal(c.meta.cinema.rayRoughSamples,samples);
  return {c,source:hash(source)};
}

async function input(p,action){
  if(action==='slider'||action==='drag'){
    const [x,y,dx]=action==='slider'?[90,225,70]:[365,174,104];
    await p.mouse('mouseMoved',x,y);
    await p.mouse('mousePressed',x,y,{button:'left',buttons:1});
    await p.mouse('mouseMoved',x+dx,y,{button:'left',buttons:1});
    await p.mouse('mouseReleased',x+dx,y,{button:'left'});
  }else if(action==='wheel'){
    await p.mouse('mouseWheel',402,185,{deltaX:0,deltaY:120});
  }else if(typeof action==='string'){
    await p.key(action,true);
    await p.key(action,false);
  }
}

// Executed in Chrome. Read every byte of both the output and the linear
// RGBA16F temporal target. As in ray-linear.mjs, restore TAA before awaiting.
async function capture(ticks,width,height,veil){
  const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    x=>x.toString(16).padStart(2,'0')).join('');
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  await wl.step(ticks);
  const pixels=await wl.pixels(0),canvas=document.querySelector('canvas');
  const cinema=wl.world.cinema,frames=cinema.stats.frames;
  if(cinema.save().patch.taa!==0)throw Error('expected unjittered input');
  let copy;
  cinema.set({taa:.5});
  try{copy=cinema.snapshot();}finally{cinema.set({taa:0});}
  const {w,h,image}= (await copy).temporal;
  await wl.renderer.device.queue.onSubmittedWorkDone();
  if(w!==width||h!==height||canvas.width!==width||canvas.height!==height||wl.renderScale!==1||
    pixels.length!==width*height*4||image.length!==width*height*8)throw Error('unexpected dimensions');
  if(cinema.stats.frames!==frames||wl.trap||wl.lost||wl.renderer.errors.length)
    throw Error('frame changed or renderer error '+JSON.stringify(wl.renderer.errors));
  return {rgba:await digest(pixels),hdr:await digest(image),triangles:cinema.stats.rayTriangles,
    slabs:cinema.stats.raySlabs??0,...(veil?{finish:wl.state('main.finish'),slide:wl.state('main.slide')}:{})};
}

test('07.03 projected BVH slabs preserve full output and linear HDR through motion and optical controls',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-projection-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width,height,developer:false});
  t.after(()=>browser.close());
  for(const [label,samples,actions] of scenes){
    const {c,source}=program(label,samples);
    const pages=[webPage(c,undefined,{projectRays:false}),webPage(c)];
    assert.notEqual(hash(pages[0]),hash(pages[1]));
    const frames=[];
    let adapter;
    for(const [enabled,html] of pages.entries()){
      const file=join(dir,label+enabled+'.html');
      writeFileSync(file,html);
      const p=await browser.page(pathToFileURL(file).href+'?manual=1&quality=native&size='+width+'x'+height);
      try{
        await p.ready(45000);
        await p.settle();
        const device=await p.ev('wl.world.metrics().adapter');
        assert.equal(device.fallback,false);
        assert.doesNotMatch(JSON.stringify(device),/swiftshader|llvmpipe/i);
        adapter??=device;
        assert.deepEqual(device,adapter);
        for(const [i,action] of actions.entries()){
          await input(p,action);
          const args=[typeof action==='number'?action:1,width,height,label==='veil'];
          const {slabs,...frame}=await p.ev('('+capture.toString()+')('+args.join(',')+')');
          const where=label+' state '+i+' '+action;
          assert.ok(frame.triangles>0,where);
          if(enabled){
            assert.ok(slabs>0,where+' no projected nodes');
            assert.deepEqual(frame,frames[i],where);
            frames[i]={action,slabs,...frame};
          }else{
            assert.equal(slabs,0,where);
            frames.push(frame);
          }
          if(action==='slider')assert.ok(frame.finish>.50,where);
          if(action==='drag')assert.ok(frame.slide>.8,where);
          if(action==='wheel')assert.ok(frame.finish<frames[i-1].finish,where);
        }
        assert.deepEqual(p.errors(),[]);
      }finally{await p.close();}
    }
    const distinct=new Set(frames.map(f=>f.rgba)).size;
    assert.ok(distinct>=4,label+' failed to exercise controls');
    t.diagnostic(JSON.stringify({label,width,height,samples,source,wasm:hash(c.wasm),adapter,distinct,frames}));
  }
});
