import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.mjs';
import { webPage } from '../src/web.mjs';
import { qualityControl } from '../runtime/quality.js';
import { instantiate } from '../wl.mjs';
import { mem, src, diagnose } from './util.mjs';

test('drawing primitives retain coordinates, colours and text in the shared stream', () => {
  const c = compile(mem, src(`on view(_a) {
    line(vec2(1.0),vec2(2.0),3.0,vec4(1.0))
    curve(vec2(0.0),vec2(2.0),vec2(1.0),vec2(3.0),2.0,vec4(1.0))
    circle(vec2(8.0),2.0,vec4(1.0))
    radial(vec2(2.0),7.0,vec4(1.0),vec4(0.0))
    text(vec2(12.0),16.0,vec4(1.0),LEFT,"hello")
  }`));
  const w = instantiate(c); w.init(); w.view();
  const a = w.drain().hud;
  assert.deepEqual(a[0].line, [1,1,2,2,3,1,1,1,1]);
  assert.equal(a[1].curve.length,13);
  assert.deepEqual(a[2].rect, [6,6,4,4,1,1,1,1,2]);
  assert.equal(a[3].radial.length,11);
  assert.equal(a[4].text,'hello');
  assert.deepEqual(w.drain().hud,[]);
  assert.ok(diagnose('on tick(_dt) { circle(vec2(0.0),1.0,vec4(1.0)) } on view(_a) {}').some(d=>d.severity==='error'));
});
test('standalone application contains data, not executable user text or developer paths', () => {
  const c = compile(mem,{...src(`program "安全" { aspect: 1.5 }
    on view(_t) { text(vec2(1.0),12.0,vec4(1.0),LEFT,"</script><img src=x>") }`), portable:true});
  const s=webPage(c);
  assert.equal(c.meta.aspect,1.5);
  assert.doesNotMatch(s,/<img|<script[^>]+src=|^import /m);
  assert.equal(s.match(/<\/script>/gi).length,2);
  assert.ok(c.meta.sites.every(v=>!/[\\/]/.test(v.path)));
  assert.doesNotMatch(s,/createRenderPipeline/);
});
test('quality adapts to sustained load, tolerates stalls, returns to full on idle', () => {
  const q = qualityControl(16.6);
  const run = (n,dt,ms,draw=true) => { for(let i=0;i<n;i++)q.update(dt,ms,draw); return q.scale; };
  assert.equal(run(1,105,42),1); assert.equal(run(40,16.7,10),1);
  assert.ok(run(24,33,28)<1);
  assert.equal(run(200,65,55),.48);
  assert.equal(run(75,16.7,3),.48);
  assert.ok(run(110,16.7,3)>.48);
  assert.equal(run(40,16.7,33,false),1);
  assert.ok(run(40,36,undefined)<1);
});
