import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {diff} from './browser.mjs';
import {png} from '../src/image.mjs';

const hash=data=>createHash('sha256').update(data).digest('hex');
const file=new URL('../examples/silkfall/main.wl',import.meta.url);
const width=257,count=width*10;

// One forced tick starting at rest, with wind off. Neighbour acceleration,
// drag and the rest spring are all zero. Check both angular and linear
// responses in all strips against a double-precision reference.
function firstPull(rest,joints){
  assert.equal(rest.length,count*4);
  assert.equal(joints.length,count*4);
  let error=0;
  for(let i=0;i<count;i++){
    const j=i%width,x=j/64-2,y=rest[4*i];
    const weight=j&&j<256?Math.exp(-((4.1*x)**2+(2.05*y)**2)):0;
    const velocity=112*weight/60;
    const lift=.4*velocity,roll=(2.6*.2+1.35*.4)*velocity;
    for(const [k,v] of [lift/60,roll/60,lift,roll].entries()){
      error=Math.max(error,Math.abs(joints[4*i+k]-v));
    }
  }
  return error;
}

// Total kinetic + elastic energy in the clamped chains (unit inertia).
function energy(a){
  let e=0;
  for(let i=0;i<count;i++){
    const j=i%width,b=i*4;
    if(j===0||j===256)for(let k=0;k<4;k++)assert.ok(a[b+k]===0);
    e+=13*a[b]**2+11*a[b+1]**2+a[b+2]**2+a[b+3]**2;
    if(j)e+=2480*(a[b]-a[b-4])**2+1680*(a[b+1]-a[b-3])**2;
  }
  return .5*e;
}

test('Silkfall couples mirrored GPU ribbon motion to a drag, damps after release and replays',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const step=n=>p.ev('wl.step('+n+');true');
    const key=async code=>{await p.key(code,true);await p.key(code,false);await step(1);};
    const pointer=async(type,x,y)=>{
      await p.mouse(type,x,y,{button:'left',buttons:type==='mouseReleased'?0:1});
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
      await step(1);
    };
    const read=name=>p.ev('wl.world.compute.read("'+name+'").then(a=>Array.from(a))');
    const frame=async()=>hash(await p.pixels());
    const screen=async()=>hash(png(await p.shot()).rgba);
    const state=()=>p.ev('["frame","live","breeze","held","cool","hud"].map(k=>wl.state("main."+k))');
    await key('KeyR');
    const rest=await p.pixels();
    assert.deepEqual(await state(),[0,1,1,0,0,1]);
    await key('KeyW');
    await step(9);
    assert.equal(await frame(),hash(rest));
    await key('Space');
    assert.equal(await frame(),hash(rest));
    const paused=await screen();
    await key('KeyH');
    assert.equal(await frame(),hash(rest));
    assert.notEqual(await screen(),paused);
    await key('KeyC');
    const blue=await frame();
    assert.notEqual(blue,hash(rest));
    await step(11);
    assert.equal(await frame(),blue);
    await key('KeyC');
    await key('Space');
    assert.deepEqual(await state(),[11,1,0,0,0,0]);
    assert.deepEqual(await p.ev('[wl.world.compute.stats.downloaded,wl.prog.meta.rayCells.length,wl.world.cinema.stats.rayTriangles]'),[0,2,4]);

    // From here on the harness explicitly reads the two GPU tables.
    const loom=await read('loom');
    await pointer('mousePressed',160,90);
    assert.equal(energy(await read('joints')),0);
    await pointer('mouseMoved',178,54);
    const lifted=await frame(),first=await read('joints');
    const error=firstPull(loom,first);
    t.diagnostic(JSON.stringify({error,initial:hash(rest),blue,lifted}));
    assert.ok(error<2e-5);
    assert.notEqual(lifted,hash(rest));
    // Freeze on the next ping-pong slot. A lagging ray binding would
    // still show the rest state on the first frame of the pull.
    await key('Space');
    assert.equal(await frame(),lifted);
    assert.deepEqual(await read('joints'),first);
    assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayStorageBindings,wl.world.cinema.stats.rayBuilds]'),[2,1]);
    await key('Space');
    await step(27);
    const pulled=await p.pixels();
    const delta=diff(rest,pulled);
    assert.ok(delta.pctOver16>3);
    await pointer('mouseReleased',178,54);
    const released=energy(await read('joints'));
    await step(120);
    const decay=energy(await read('joints'));
    assert.ok(released>1&&decay>0&&decay<.02*released);
    assert.equal((await state())[3],0);
    t.diagnostic(JSON.stringify({delta,released,decay}));

    const replay=async()=>{
      await key('KeyR');
      assert.equal(await frame(),hash(rest));
      await step(53);
      return {display:await frame(),storage:hash(new Float32Array(await read('joints')))};
    };
    const animated=await replay();
    assert.notEqual(animated.display,hash(rest));
    assert.deepEqual(await replay(),animated);
    assert.deepEqual(await p.ev('[wl.renderer.errors,wl.trap,wl.lost,wl.renderScale]'),[[],null,0,1]);
    t.diagnostic(JSON.stringify({animated}));
  });
});

test('Silkfall portable release renders offline, pauses and recolours without a storage download',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.equal(await p.ev('location.protocol==="file:"&&!wl.prog&&!wl.step&&document.getElementById("trap").hidden'),true);
    const advance=async()=>{
      const jobs=await p.ev('wl.world.compute.stats.dispatches');
      assert.ok(await p.until('wl.world.compute.stats.dispatches>='+ (jobs+4)));
      await p.ev('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    };
    const shot=async()=>png(await p.shot()).rgba;
    const press=async key=>{await p.key(key,true);await p.key(key,false);await advance();};
    await press('Space');
    const red=await shot();
    await advance();
    assert.equal(hash(await shot()),hash(red));
    await press('KeyC');
    const blue=await shot();
    const dye=diff(red,blue);
    assert.ok(dye.pctOver16>10);
    await press('KeyC');
    assert.equal(hash(await shot()),hash(red));
    await press('Space');
    await advance();
    const motion=diff(red,await shot());
    assert.ok(motion.pctOver16>2);
    const stats=await p.ev(`(()=>{
      const {rayTriangles,rayStorageBindings,rayBuilds}=wl.world.cinema.stats;
      return {rayTriangles,rayStorageBindings,rayBuilds,downloaded:wl.world.compute.stats.downloaded};
    })()`);
    // Consecutive animation frames can be an even number of ticks apart.
    assert.ok([1,2].includes(stats.rayStorageBindings));
    assert.deepEqual([stats.rayTriangles,stats.rayBuilds,stats.downloaded],[4,1,0]);
    t.diagnostic(JSON.stringify({dye,motion,stats}));
  },true);
});
