import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,build,diagnose,VIEW} from './util.mjs';
import {focus} from './focus.mjs';
import {catalog} from '../src/catalog.mjs';

const entry=join(ROOT,'tests/triptych-frame/solved/main.wl');
const text=readFileSync(entry,'utf8');
const s='Surface{normal:vec3(0.0,0.0,1.0),albedo:vec3(1.0)}';
const material=v=>'material Card{surface(_f){return '+v+'}}';

test('solar response is a typed surface operation and cannot affect the host or compute',()=>{
  assert.deepEqual(diagnose(material('with_solar('+s+',vec3(0.0))')+VIEW),[]);
  const fail=(src,code)=>assert.match(JSON.stringify(diagnose(src+VIEW)),new RegExp(code));
  fail(material('with_solar('+s+',1.0)'),'E0203');
  fail(material('with_solar(vec3(0.0),vec3(1.0))'),'E0203');
  const stmt='let x=with_solar('+s+',vec3(0.0))';
  fail('on tick(_dt){'+stmt+'}','E0240');
  fail('storage a:[vec4;1]\ncompute f(_i) frame -> a{'+stmt+';return vec4(x.albedo,1.0)}','E0240');
  assert.equal(catalog('with_solar')[0].id,'with_solar');
  const plain=build(material(s));
  assert.doesNotMatch(plain.wgsl,/wl_with_solar|solarResponse/);
});

test('same optional unit-source response in raster and reflected light, with default fallback',()=>{
  const c=focus(text,{entry});
  assert.ok(c.proof.ok);
  assert.equal(c.meta.compute.live.length,1);
  assert.equal(c.meta.compute.jobs.filter(k=>k.inverse).length,4);
  assert.equal(c.meta.compute.viewInputs,true);
  assert.equal(c.meta.rayCells.length,4);
  for(const source of [c.wgsl,c.meta.rayShader]){
    assert.equal(source.split('fn wl_with_solar(').length-1,1);
    assert.equal(source.split('s.solarResponse.xyz*F[9].xyz').length-1,1);
    assert.match(source,/solarResponse\.w>0\./);
    assert.match(source,/local_lights\(/);
  }
  assert.match(c.meta.rayShader,/raySunlight\(/);
  assert.equal(c.meta.cinema.raySunPaths,9);
});
