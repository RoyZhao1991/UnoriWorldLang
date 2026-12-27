import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {png} from '../src/image.mjs';

const digest=b=>createHash('sha256').update(b).digest('hex');

// For a single drop measure the strongest height along the row through
// its centre. The slope channels and foam are not part of the water volume.
function waves(wl){
  const state=wl.prog.meta.state['main.sea.cells'];
  const grid=wl.prog.f32.subarray(state.addr/4,state.addr/4+state.words);
  const [x,z]=wl.state('main.last');
  const row=Math.round(84+(z-9.2)/.08);
  let sum=0,absolute=0,front=0,amp=0;
  for(let i=0;i<grid.length;i+=4){
    const h=grid[i];
    sum+=h;
    absolute+=Math.abs(h);
    if(Math.floor(i/964)===row&&Math.abs(h)>amp){
      front=Math.abs(((i/4)%241-120)*.08-x);
      amp=Math.abs(h);
    }
  }
  return {x,z,sum,absolute,amp,front,words:grid.length};
}

// Compare the actual illuminated patch against the exact same clock tick
// with no wave. Only the state field can change the reflected image here.
function footprint(flat,wet){
  let x0=320,y0=180,x1=-1,y1=-1,count=0;
  for(let y=0;y<180;y++)for(let x=0;x<320;x++){
    const i=4*(320*y+x);
    let change=0;
    for(let j=i;j<i+3;j++)change+=Math.abs(flat[j]-wet[j]);
    if(change<=30)continue;
    x0=Math.min(x0,x);y0=Math.min(y0,y);
    x1=Math.max(x1,x);y1=Math.max(y1,y);
    count++;
  }
  return {x0,y0,x1,y1,count};
}

test('07.03 Tideglass maps pointer strokes to the reflected pool, propagates a wave and replays',async t=>{
  const run=await harness(t);
  await run(new URL('../examples/tideglass/main.wl',import.meta.url),async p=>{
    await p.settle();
    assert.deepEqual(await p.ev('[wl.prog.meta.rayFields,wl.world.cinema.stats.rayTriangles]'),[[0],6]);
    const step=n=>p.ev('wl.step('+n+');true');
    const key=async code=>{
      await p.key(code,true);await p.key(code,false);await step(1);
    };
    const pointer=async(type,x,y)=>{
      const pressed=type==='mousePressed';
      await p.mouse(type,x,y,{button:'left',buttons:type==='mouseReleased'?0:1});
      if(pressed||type==='mouseMoved')await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
      await step(1);
    };
    const field=()=>p.ev('('+waves+')(wl)');
    const controls=()=>p.ev('["frame","live","rain","strikes","drag","hud"].map(n=>wl.state("main."+n))');
    const read=async()=>{
      const frame=await p.pixels(),screen=png(await p.shot());
      assert.deepEqual([screen.width,screen.height],[320,180]);
      return {frame:digest(frame),screen:digest(screen.rgba)};
    };
    await key('KeyR');
    const initial=await read();
    assert.deepEqual(await controls(),[1,1,1,0,0,1]);
    await key('Space');
    const paused=await read();
    assert.equal(paused.frame,initial.frame);
    assert.notEqual(paused.screen,initial.screen);
    await step(63);
    assert.deepEqual(await read(),paused);
    await key('KeyH');
    const hidden=await read();
    assert.equal(hidden.frame,paused.frame);
    assert.notEqual(hidden.screen,paused.screen);

    await key('KeyC');
    assert.equal((await field()).absolute,0);
    assert.deepEqual(await controls(),[1,0,0,0,0,0]);
    const flat=await p.pixels();
    assert.notEqual(digest(flat),initial.frame);
    await pointer('mousePressed',160,22);
    await pointer('mouseReleased',160,22);
    assert.equal(digest(await p.pixels()),digest(flat));
    assert.deepEqual(await controls(),[1,0,0,0,0,0]);

    await pointer('mousePressed',160,114);
    await pointer('mouseReleased',160,114);
    assert.deepEqual(await controls(),[1,0,0,1,0,0]);
    const impact=await field();
    const center=footprint(flat,await p.pixels());
    const v=-24/90*Math.tan(.36);
    const depth=2.65*(1+.14*v)/(.14-v)-2;
    t.diagnostic(JSON.stringify({impact,center,depth}));
    assert.ok(Math.abs(impact.z-depth)<1e-4&&impact.x===0&&impact.amp>.05);
    assert.ok(center.count>24&&center.x0<160&&center.x1>160&&center.y0<114&&center.y1>114);
    assert.ok(center.y0>95&&center.y1<137&&center.x0>140&&center.x1<180);

    const snapshots=[impact];
    await key('Space');
    await step(29);
    snapshots.push(await field());
    await step(30);
    snapshots.push(await field());
    const ring=await p.pixels();
    await key('Space');
    await key('KeyC');
    const spread=footprint(await p.pixels(),ring);
    t.diagnostic(JSON.stringify({snapshots,spread}));
    for(const [i,q] of snapshots.entries()){
      const elapsed=(1+i*30)/60;
      assert.equal(q.words,241*169*4);
      assert.ok(Math.abs(q.sum)<1e-5&&q.absolute>1);
      assert.ok(Math.abs(q.front-elapsed*Math.sqrt(9.81*.7))<.2);
    }
    assert.ok(spread.count>center.count*5&&spread.x1-spread.x0>80&&spread.y0>72);
    assert.equal((await field()).absolute,0);

    await pointer('mousePressed',120,136);
    await pointer('mouseMoved',195,134);
    await pointer('mouseReleased',195,134);
    assert.deepEqual(await controls(),[61,0,0,2,0,0]);
    const drag=await field();
    assert.ok(drag.x>1&&drag.absolute>2);
    await p.mouse('mouseMoved',240,118);
    await step(10);
    assert.deepEqual(await field(),drag);
    await key('KeyA');
    await key('Space');
    await step(35);
    assert.deepEqual(await controls(),[97,1,1,2,0,0]);
    await key('KeyR');
    assert.deepEqual(await read(),initial);
    const animate=async()=>{
      await step(60);
      return {phase:await read(),grid:await field()};
    };
    const active=await animate();
    assert.notEqual(active.phase.frame,initial.frame);
    await key('KeyR');
    assert.deepEqual(await animate(),active);
    assert.deepEqual(await p.ev('[wl.renderer.errors,wl.renderScale,wl.lost,wl.trap]'),[[],1,0,null]);
    t.diagnostic(JSON.stringify({initial,paused,hidden,flat:digest(flat),ring:digest(ring),drag,active}));
  });
});
