// The film in real Chrome on WebGPU: pixels, transport, crash and device-loss recovery.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, stats, diff } from './browser.mjs';
import { serve } from '../wl.mjs';
import { PROBE } from './probe.mjs';
import { FILM, mem, overlay, src } from './util.mjs';
let s, b, p; const T = () => p.ev(`wl.state('main.t')`), seek = t => p.ev(`(()=>{const m=wl.prog.meta.state['main.t'];wl.prog.f32[m.addr>>2]=${t}})()`);
const trapKey = { [FILM]: t => t + '\nconst TABLE: [i32; 3] = [1, 2, 3]\non key "KeyT" down { print("{TABLE[i32(t) + 7]}") }\n' };
before(async () => { s = await serve(FILM, { readFile: overlay(trapKey) }); b = await launch(); p = await (await b.page(s.url + '?manual=1&size=1280x720')).ready(); }); after(async () => { await b?.close(); s?.stop(); });

test('every shot renders a lit, detailed image on a hardware adapter', async () => {
  const info = await p.ev('wl.renderer.info'); assert.equal(info.fallback, false, JSON.stringify(info)); const shots = [];
  for (const t of [5, 14, 23, 32, 41, 48]) { await seek(t); const px = await p.pixels(), k = stats(px); assert.ok(k.std > 8 && k.colours > 90, `t=${t} ${JSON.stringify(k)}`); shots.push(px); }
  for (let i = 1; i < shots.length; i++) assert.ok(diff(shots[i], shots[i - 1]).meanAbs > 5, `shots ${i - 1} and ${i} differ`); assert.deepEqual(await p.ev('wl.renderer.errors'), []); assert.deepEqual(p.errors(), []);
});
test('the same film time gives the same pixels whether played, paused or sought', async () => {
  await p.ev('wl.restart()'); await p.ev('wl.step(1320)'); const t = await T(); await p.ev(`wl.push('key', wl.prog.meta.keys.Space, 1); wl.step(240)`); await p.settle(); const played = await p.pixels(); await p.ev('wl.step(60)'); assert.equal(diff(played, await p.pixels()).max, 0, 'paused frames hold still');
  await seek(3); await p.pixels(); await seek(t); const d = diff(played, await p.pixels()); assert.equal(d.max, 0, JSON.stringify(d));
});
test('live playback, Space, arrows and the scrub bar work with real input', async () => {
  await p.ev('wl.restart()'); await p.ev('wl.start()'); await b.wait(700); const a = await T(); assert.ok(a > 0.4 && a < 1.5, `played ${a}s`); await p.key('Space', true); await p.key('Space', false); await b.wait(120); const c = await T(); await b.wait(300); assert.equal(await T(), c);
  await p.key('ArrowRight', true); await p.key('ArrowRight', false); await b.wait(120); assert.ok(Math.abs(await T() - c - 5) < 1e-3); await p.mouse('mousePressed', 640, 684, { button: 'left', buttons: 1 }); await b.wait(100); assert.ok(Math.abs(await T() - 25) < 0.2); await p.mouse('mouseReleased', 640, 684, { button: 'left' }); await p.ev('wl.stop()');
});
test('a frame whose inputs did not change costs no GPU work and stays on screen; any change draws again', async () => {
  await p.ev('wl.restart()'); await p.ev(PROBE); await seek(20); await p.ev(`wl.push('key', wl.prog.meta.keys.Space, 1); wl.step(200)`); const work = async () => (await p.ev('probe.frame({timed:false})')).work, shot = async () => (await p.cdp('Page.captureScreenshot', { format: 'png' })).data;
  assert.equal((await work()).passes, 21, 'MSAA resolves view depth alongside scene colour'); const a = await shot(); for (let i = 0; i < 3; i++) { await p.ev('wl.step(1)'); assert.deepEqual(await work(), {}); } assert.equal(await shot(), a, 'the picture stays');
  await p.pixels(); assert.equal((await work()).passes, 9, 'redraw the canvas while reusing the sky and all three cached shadow maps plus AO and blur'); assert.equal(await shot(), a); await p.ev('wl.opts({})'); assert.equal((await work()).passes, 9);
  await seek(23); const w = await work(); assert.ok(w.passes >= 20 && w.uploads >= 2, JSON.stringify(w)); assert.notEqual(await shot(), a);
});
test('a trap shows the source position; restarting recovers', async () => {
  await p.ev('wl.start()'); await p.key('KeyT', true); await p.key('KeyT', false); await b.wait(250); const msg = await p.ev(`document.getElementById('trap').hidden ? '' : document.getElementById('trapmsg').textContent`); assert.match(msg, /index out of range for \[i32; 3\]\nexamples\/orrery\/main\.wl:\d+:\d+/);
  await p.ev(`document.getElementById('restart').click()`); for (let i = 0; i < 40 && await p.ev('wl.trap !== null || !wl.renderer.alive || wl.state("main.t") < 0.2'); i++) await b.wait(100); assert.equal(await p.ev('wl.trap'), null); assert.ok(await T() >= 0.2); await p.ev('wl.stop()'); assert.ok(stats(await p.pixels()).colours > 5);
});
test('losing the GPU device rebuilds the renderer and keeps the program state', async () => {
  await seek(23); await p.settle(); const h = await p.ev('wl.hash()'), a = await p.pixels(), n = await p.ev('wl.recovered'); await p.ev('wl.renderer.device.destroy()'); for (let i = 0; i < 60 && await p.ev('wl.recovered') === n; i++) await b.wait(100);
  assert.equal(await p.ev('wl.recovered'), n + 1); assert.equal(await p.ev('wl.hash()'), h); const first = diff(a, await p.pixels()); assert.ok(first.pctOver16 < 0.05 && first.meanAbs < 0.05, JSON.stringify(first)); await p.settle(); assert.equal(diff(a, await p.pixels()).max, 0);
});
test('an even floor shades smoothly at 1080p: occlusion draws no bands on slanted surfaces', async () => {
  const flat = 'state _s: i32 = 0\nmesh Floor { let a = vert(vec3(-90.0, 0.0, -90.0)); vert(vec3(-90.0, 0.0, 90.0)); vert(vec3(90.0, 0.0, 90.0)); vert(vec3(90.0, 0.0, -90.0)); quad(a, a + 1, a + 2, a + 3) }\nmaterial Plain { surface(f) { return Surface { albedo: vec3(0.3), normal: f.normal } } }\nworld { place Floor with Plain at translate(vec3(0.0)) }\non view(_a) { camera { eye: vec3(0.0, 4.0, 9.0), look: vec3(0.0, 1.0, 0.0) }; sun { dir: vec3(0.4, 1.0, 0.3), color: vec3(2.0) } }';
  const fs = await serve(mem, src(flat));
  try { const q = await (await b.page(fs.url + '?manual=1&size=1920x1080')).ready(); await q.settle(); const px = await q.pixels(), row = y => { let t = 0; for (let x = 800; x < 1120; x++) t += px[(y * 1920 + x) * 4 + 1]; return t / 320; }; let worst = 0; for (let y = 700; y < 1000; y++) worst = Math.max(worst, Math.abs(row(y) - (row(y - 6) + row(y + 6)) / 2)); assert.ok(row(850) > 20); assert.ok(worst < 0.8, `rows differ by ${worst.toFixed(2)} levels`); await q.close(); } finally { fs.stop(); }
});

test('only inputs to displacement invalidate the shadow and depth caches', async () => {
  // No sun produces three empty cascades. Also exercise three real
  // casters so skipping empty clears cannot hide stale displacement.
  for (const sun of [false,true]) for (const animated of [false,true]) {
    const fs=await serve(mem,src(`use form from "std/form"
      uniform pigment: f32 = 0.0
      uniform height: f32 = 0.0
      fn offset(n:vec3)->vec3 { return n * height }
      mesh Q { form.box(vec3(0.0),vec3(1.0),NO_ROTATION); displaced(0.3,0.1) }
      material Paint {
        displace(v){return offset(v.normal)${animated?' + v.normal * (0.05 * sin(v.time))':''}}
        surface(f){return Surface{normal:f.normal,albedo:vec3(pigment + 0.1 * sin(f.time))}}
      }
      world { place Q with Paint at translate(vec3(0.0)) }
      on view(a) {
        ${sun?'sun {dir:vec3(0.4,1.0,-0.4),color:vec3(2.0)}':''}
        pigment = a
        height = max(0.0,a - 0.5)
        camera {eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
      }`));
    try {
      const q=await (await b.page(fs.url+'?manual=1&size=320x240')).ready();
      await q.settle();
      await q.ev(PROBE);
      assert.deepEqual(await q.ev('wl.prog.meta.motion'),{slots:[1],clock:animated});
      const measure=async alpha=>(await q.ev(`probe.frame({alpha:${alpha},timed:false})`)).work;
      await measure(0);
      const tint=await measure(.25), shape=await measure(.65);
      assert.ok(tint.passes>0);
      const visible=await q.ev(`(()=>{
        const {meta,i32}=wl.prog,stride=meta.lodLevels*meta.batches.length;
        const offset=meta.layout.count.addr>>2;
        return [0,1,2,3].map(v=>i32.slice(offset+stride*v,offset+stride*(v+1)).reduce((a,b)=>a+b,0));
      })()`);
      assert.deepEqual(visible,sun?[1,1,1,1]:[1,0,0,0]);
      const cascades=sun?3:0;
      assert.equal(tint.depthOnly??0,animated?cascades:0);
      assert.equal(shape.depthOnly??0,cascades);
      assert.equal(shape.draws,1+cascades);
      if (!animated) assert.equal(shape.passes,tint.passes+cascades+2, 'all occupied cascades and two occlusion passes');
      await q.ev('wl.step(1)');
      const next=await measure(.65);
      assert.ok(next.passes>0);
      assert.equal(next.depthOnly??0,animated?cascades:0);
      const warm=await q.pixels(.65);
      await q.ev('wl.restart()');
      await q.settle();
      await q.ev('wl.step(1)');
      assert.equal(diff(warm,await q.pixels(.65)).max,0);
      assert.deepEqual([...await q.ev('wl.renderer.errors'),...q.errors()],[]);
      await q.close();
    } finally { fs.stop(); }
  }
});

test('per-instance colour keeps depth unless a transform or tint-driven position moves',async()=>{
  for(const driven of [false,true]){
    const fs=await serve(mem,src(`use form from "std/form"
      mesh Block {form.box(vec3(0.0),vec3(0.3,0.24,0.17),NO_ROTATION);displaced(0.3,0.2)}
      fn pulse(v:Vertex)->vec3{return v.normal*v.tint.x*0.14}
      material Signal {
        ${driven?'displace(v){return pulse(v)}':''}
        surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,glow:f.tint.xyz*0.1}}
      }
      on view(a){
        camera {eye:vec3(0.0,1.5,3.0),look:vec3(0.0)}
        sun {dir:vec3(0.4,1.0,-0.4),color:vec3(2.0)}
        for i in 0..3 {
          let pos=vec3(f32(i)-1.0,0.0,0.0)
          // The first and last edits affect only colour. A rotation
          // between them preserves the bounding sphere but changes depth.
          let angle=if i==1&&a>0.5 {0.6} else {0.0}
          draw Block with Signal at transform(pos,yaw(angle),vec3(1.0)) tint vec4(a,1.0-a,0.3,1.0)
        }
      }`));
    try{
      const q=await(await b.page(fs.url+'?manual=1&size=320x240')).ready();
      await q.settle();await q.ev(PROBE);
      assert.equal(!!await q.ev('wl.prog.meta.motion.tint'),driven);
      const first=await q.pixels(.1);
      for(const [a,expected] of [[.25,0],[.6,3],[.7,0],[.2,3]]){
        const {work}=await q.ev(`probe.frame({alpha:${a},timed:false})`);
        assert.ok(work.passes>0);
        assert.equal(work.depthOnly??0,driven?3:expected);
      }
      assert.ok(diff(first,await q.pixels(.2)).max>8);
      assert.deepEqual([...await q.ev('wl.renderer.errors'),...q.errors()],[]);
      await q.close();
    }finally{fs.stop();}
  }
});

test('animated fog only rebuilds the camera depth passes when it drives shafts', async () => {
  for (const shafts of ['0.0','a']) {
    const fs=await serve(mem,src(`use stock from "std/stock"
      world { place stock.Block with stock.Brushed at translate(vec3(0.0)) }
      on view(a) {
        camera {eye:vec3(1.0,2.0,5.0),look:vec3(0.0)}
        sun {dir:vec3(0.2,0.9,0.4),color:vec3(1.0)}
        fog {color:vec3(0.9),density:0.2,falloff:a,base:a,shafts:${shafts}}
      }`));
    try {
      const q=await (await b.page(fs.url+'?manual=1&size=320x240')).ready();
      await q.settle();
      await q.ev(PROBE);
      const sample=async alpha=>(await q.ev(`probe.frame({alpha:${alpha},timed:false})`)).work;
      await sample(.1);
      const fog=await sample(.7);
      assert.equal(fog.depthOnly??0,0);
      assert.equal(fog.passes,shafts==='0.0'?9:11);
      const warm=await q.pixels(.7);
      await q.ev('wl.restart()');
      await q.settle();
      const cold=await q.pixels(.7);
      assert.equal(diff(warm,cold).max,0);
      assert.deepEqual([...await q.ev('wl.renderer.errors'),...q.errors()],[]);
      await q.close();
    } finally { fs.stop(); }
  }
});
