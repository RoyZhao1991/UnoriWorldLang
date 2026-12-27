import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';

const wave=x=>`state value:i32=${x}
pub fn bump(){value+=1}
pub fn read()->i32{return value}`;
const root=`use east from "east/wave.wl"
use west from "west/wave.wl"
use shared from "east/wave.wl"
state count:i32=0
on start {east.bump();count=shared.read()+west.read()}`;
const files={'east/wave.wl':wave(3),'west/wave.wl':wave(7)};
function values(code,more){
  const c=build(code,{},more),p=instantiate(c);
  p.init();
  return Object.fromEntries(Object.entries(c.meta.state).map(([k,s])=>[k,p.i32[s.addr>>2]]));
}

test('debug state distinguishes same basenames and shares repeat imports using the first route',()=>{
  assert.deepEqual(values(root,files),{'main.count':11,'main.east.value':4,'main.west.value':7});
  const extra='use earlier from "main.east.wl"\n';
  assert.deepEqual(values(extra+root,{...files,'main.east.wl':wave(8)}),
    {'main.count':11,'@main.east.value':4,'main.west.value':7,'main.east.value':8});
});

test('nested aliases stay distinct, while unique keys and the entry name stay short',()=>{
  const code=`use e from "east/item.wl"
use w from "west/item.wl"
use unique from "other/solo.wl"
use local from "lib/main.wl"
state value:i32=19`;
  const mod='use s from "wave.wl"';
  const more={...files,'east/item.wl':mod,'west/item.wl':mod,'lib/main.wl':wave(17),'other/solo.wl':wave(5)};
  assert.deepEqual(values(code,more),{'main.value':19,'main.e.s.value':3,'main.w.s.value':7,'solo.value':5,'main.local.value':17});
});
