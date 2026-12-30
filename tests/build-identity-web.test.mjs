import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {buildIdentity} from '../src/build-identity.mjs';
import {webPage} from '../src/web.mjs';
import {pngFixture} from './png-fixture.mjs';

test('linked identity uses the complete program even when an image moves outside the initial Wasm',()=>{
  const src='universe {}\ntexture Chart from "chart.png" nearest';
  const make=n=>{
    const row=Buffer.alloc(1+4*128);row[1]=n;row[4]=255;
    const png=pngFixture(128,128,4,8,Buffer.concat(Array(128).fill(row)));
    return build(src,{portable:true,release:true,readImage:()=>png});
  };
  const a=make(8),b=make(9);
  assert.deepEqual(a.streaming().wasm,b.streaming().wasm);
  assert.notEqual(buildIdentity(a.wasm),buildIdentity(b.wasm));
  for(const c of [a,b]){
    const html=webPage(c);
    assert.ok(html.includes(buildIdentity(c.wasm)));
    assert.ok(!html.includes(buildIdentity(c.streaming().wasm)));
  }
});
