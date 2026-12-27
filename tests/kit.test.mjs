import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {catalog} from '../src/catalog.mjs';
import {planPatch} from '../src/patch.mjs';
import {compile} from '../src/compile.mjs';
import {build,run,ROOT,mem,src} from './util.mjs';

test('catalog lists real public declarations and resolves bilingual queries and aliases',()=>{
  const rows=catalog();
  assert.ok(rows.length>=9);
  for(const mod of rows){
    const info=catalog(mod.id);
    assert.equal(info.length,1);
    assert.ok(existsSync(join(ROOT,mod.example)));
    const lines=readFileSync(join(ROOT,'lib',mod.id.slice(4)+'.wl'),'utf8').split('\n');
    assert.equal(info[0].exports.length,lines.filter(line=>line.startsWith('pub ')).length);
    for(const d of info[0].exports){
      // A declaration with many arguments can span more than one line.
      const n=d.signature.split('\n').length;
      assert.ok(lines.slice(d.line-1,d.line-1+n).join('\n').includes(d.signature),d.name);
      assert.ok(!d.signature.includes('$parent'));
    }
  }
  assert.deepEqual(catalog('field'),catalog('std/light'));
  assert.equal(catalog('折射率')[0].id,'std/optics');
  assert.equal(catalog('field.reflector')[0].exports[0].name,'reflector');
  assert.equal(catalog('field.source')[0].exports[0].name,'source');
  assert.equal(catalog('装配约束')[0].id,'std/joint');
  assert.equal(catalog('kit.frame')[0].exports[0].name,'frame');
  assert.deepEqual(catalog('absent-member'),[]);
  const out=execFileSync(process.execPath,[join(ROOT,'wl.mjs'),'catalog','stock.Post','--json']);
  assert.equal(JSON.parse(out)[0].exports[0].kind,'part');
});

const kit='use j from "std/joint"\nuse kit from "std/parts"\n';
const base='translate(vec3(0.0))';
test('assembly constraints reject bad spacing, diameter, relative pose and non-rigid scale at bake time',()=>{
  for(const [expr,reason] of [
    ['let _k=j.slot(1,3,1.0,0.3,0.2)',/does not fit/],
    ['let _k=j.slot(1,1,1.0,0.3,0.2)',/invalid array/],
    [`let _p=j.fit(${base},0.1,${base},0.102,vec2(0.0,0.01))`,/clearance outside/],
    [`j.check(${base},Transform{scale:vec3(1.2)},0.0,0.0)`,/unit scale/],
    [`j.check(${base},Transform{rot:yaw(4deg)},0.0,1deg)`,/orientation tolerance/],
    [`j.check(${base},translate(vec3(0.01)),0.001,0.0)`,/position tolerance/]
  ])assert.throws(()=>build(kit+'world{'+expr+'}'),reason);
  build(kit+`world{
    let a=Transform{pos:vec3(0.78),rot:yaw(60deg)}
    let b=Transform{pos:vec3(4.0),rot:yaw(-30deg)}
    let pose=j.fit(a,0.18,b,0.179,vec2(0.0008,0.0012))
    j.check(pose*b,a,0.00001,0.01deg)
    j.check(${base},Transform{rot:quat(0.0,0.0,0.0,-1.0)},0.0,0.0)
    require(j.slot(0,1,0.3,0.3,0.1)==0.0,"one item centers")
  }`);
});

test('mesh kit rejects thin walls, collapsed sweeps and invalid shoulders',()=>{
  for(const [expr,reason] of [
    [`kit.frame(${base},vec3(0.5),0.05,0.06,3)`,/frame wall/],
    [`kit.pipe(vec3(0.0),vec3(0.0),vec3(1.0),vec3(2.0),vec3(0.0,0.0,1.0),0.1,8,6)`,/guide/],
    [`kit.hub(${base},0.1,0.4,0.13,10)`,/hub lip/],
    [`kit.bow(${base},0.0,0.9,vec2(0.2),10)`,/bow needs/]
  ])assert.throws(()=>build(kit+'mesh M{'+expr+'}'),reason);
});

test('quintics reproduce independently sampled 3D polynomials, including second derivatives on both sides of a join',()=>{
  // P(t)=(t^5, t^4, t^3). The two segments meet at t=1.
  const p=run(`use p from "std/profile"
    state worst:f32=0.0
    fn v(t:f32)->vec3 { let a=t*t;return vec3(a*a*t,a*a,a*t) }
    fn d(t:f32)->vec3 { let a=t*t;return vec3(5.0*a*a,4.0*a*t,3.0*a) }
    fn dd(t:f32)->vec3 {return vec3(20.0*t*t*t,12.0*t*t,6.0*t)}
    on start {
      for i in 0..2 {
        let a=f32(i)
        let b=a+1.0
        for j in 0..65 {
          let u=f32(j)/64.0
          let q=p.fair(u,v(a),v(b),d(a),d(b),dd(a),dd(b))
          worst=max(worst,distance(q,v(a+u)))
        }
      }
    }`);
  assert.ok(p.state('main.worst')<0.00001);
});

test('two-axis surface grids keep declared folds, stay ordered and shrink elongated patches',()=>{
  const {grids}=planPatch((x,y)=>[x,y,Math.sin(4*x)*0.01+Math.sin(6*y)],false,[3,2]);
  assert.ok(grids.some(g=>g.u<g.v));
  for(const [i,g] of grids.entries()){
    assert.equal(g.u%3,0);
    assert.equal(g.v%2,0);
    if(i){
      assert.ok(g.u*g.v<grids[i-1].u*grids[i-1].v);
      assert.ok(g.err>=grids[i-1].err);
    }
  }
});

test('manual examples compile, include baked lighting and reject the impossible assembly',()=>{
  const guide=readFileSync(join(ROOT,'docs/AI-GUIDE.md'),'utf8');
  const render=text=>compile(mem,{...src(text),inspectParts:true});
  const examples=Array.from(guide.matchAll(/```wl\r?\n([\s\S]*?)\r?\n```/g),m=>m[1]);
  const compiled=examples.map(render);
  const stand=examples.findIndex(s=>s.includes('part Stand(')),example=examples[stand];
  assert.ok(stand>=0);
  assert.equal(compiled[stand].parts[0].instances,3);
  const lit=compiled.find(c=>c.meta.transport?.disks.length===1);
  assert.ok(lit.report.geometry.indexPages>0 && lit.report.geometry.backingBytes>0);
  const stats=lit.report.lighting;
  assert.equal(stats.transferBytes,stats.cells*4);
  assert.equal(stats.staticBytes,stats.cells*4);
  assert.equal(stats.reflectors,1);
  assert.ok(compiled.some(c=>c.meta.lightGrid?.join(',')==='26,26,26'));
  assert.throws(()=>render(example.replace('Stand(0.6)','Stand(0.15)')),/does not fit/);
});
