import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src,VIEW,diagnose} from './util.mjs';

const wl=`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayHitCache:true}
material Dial {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0)}}}
world {place s.Panel with Dial at Transform{}}${VIEW}`;
const build=(source,release=false)=>compile(mem,{...src(source),portable:true,release,verify:validate});

test('07.03 hit cache and medium coverage have native searchable declarations',()=>{
  for(const q of ['rayHitCache','cinema.rayHitCache','首交点缓存','首命中缓存']){
    const [entry]=catalog(q);
    assert.equal(entry.id,'cinema.rayHitCache');
    assert.equal(entry.fields.rayHitCache.default,false);
    assert.equal(entry.example,'acceptance/07/mirror-cache.wl');
  }
  for(const q of ['Medium.coverage','介质覆盖']){
    const [entry]=catalog(q);
    assert.equal(entry.id,'Medium.coverage');
    assert.equal(entry.fields.coverage.default,1);
    assert.equal(entry.example,'acceptance/07/mirror-perforated.wl');
  }
});

test('07.03 reject cache-incompatible programs at the originating field',()=>{
  for(const [code,id,reason] of [
    [wl.replace('Cache:true','Cache:1'),'E0260',/boolean/],
    [wl.replace('rayMaterials:true,',''),'E0260',/rayMaterials:true/],
    ...['reflectionBounces:2','reflectionLayers:1','reflectionLayers:2,rayMedia:true,rayMediumDepth:1',
      'reflectionBounces:2,rayRoughSamples:2'].map(x=>[wl.replace('rayHitCache',x+',rayHitCache'),'E0260',/one reflection segment/]),
    [wl.replace('at Transform{}','at Transform{} radiance vec3(1.0)'),'E0266',/reachable indexed/],
    ...['displace(v){return v.normal*0.1}','varying(v){return vec4(v.local,1.0)}']
      .map(x=>[wl.replace('surface(f)',x+' surface(f)'),'E0266',/vertex programs/])
  ]){
    const errors=diagnose(code).filter(d=>d.severity==='error');
    assert.equal(errors.length,1,JSON.stringify(errors));
    const [d]=errors;
    assert.equal(d.code,id,d.message);
    assert.match(d.message,reason);
    assert.equal(code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1),code.match(/rayHitCache:(\w+)/)[1]);
  }
});

test('07.03 cache code disappears by default. Both variants use the same WL closure and device limits',()=>{
  for(const release of [false,true]){
    const on=build(wl,release);
    assert.ok(on.proof.ok&&on.meta.cinema.rayHitCache);
    assert.match(webPage(on),/rayHitCacheBytes/);
    for(const off of [wl.replace('Cache:true','Cache:false'),wl.replace(',rayHitCache:true','')]){
      const c=build(off,release);
      assert.ok(c.proof.ok&&!c.meta.cinema.rayHitCache);
      assert.doesNotMatch(webPage(c),/rayHitCacheBytes|hitStore/);
      assert.equal(c.meta.rayShader,on.meta.rayShader);
      assert.deepEqual(c.meta.requiredLimits,on.meta.requiredLimits);
    }
  }
});

test('07.03 optional buffers trigger a warning without requiring a higher device limit',()=>{
  for(const n of [3,4,5,6]){
    const arrays=Array.from({length:n},(_,i)=>'storage x'+i+':[vec4;2]').join('\n');
    const value=Array.from({length:n},(_,i)=>'x'+i+'[0].xyz').join('+');
    const code=wl.replace('material Dial',arrays+'\nmaterial Dial').replace('albedo:vec3(1.0)','albedo:'+value);
    const c=build(code),off=build(code.replace(',rayHitCache:true',''));
    assert.equal(c.meta.rayCells.length,n);
    assert.deepEqual(c.meta.requiredLimits,off.meta.requiredLimits);
    const warnings=c.diags.json().filter(d=>d.code==='W0309');
    assert.equal(warnings.length,Number(n>3));
    if(n>3)assert.ok(warnings[0].message.includes((5+n)+' fragment storage buffers'));
    assert.ok(!off.diags.json().some(d=>d.code==='W0309'));
  }
});
