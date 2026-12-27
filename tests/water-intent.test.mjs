import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveWater,profiles,fields} from '../toolkits/water/profiles.mjs';
test('Presets have stable round trips in both languages',()=>{
 for(const p of profiles)for(const intent of [p.name,p.id,...p.words]){
   const a=resolveWater(intent);
   assert.equal(a.id,p.id);
   assert.equal(a.ports.optics.length,4);
   assert(Math.abs(a.ports.wave-p.wave*0.0015)<0.000001);
   assert(a.ports.optics.every(x=>x>=0&&x<=1));
 }
});
test('Modifiers take precedence over defaults, then explicit values win',()=>{
 assert.equal(resolveWater('清澈的浅滩').values.clarity,96);
 const a=resolveWater('浑浊的海湾，无白沫',{clarity:40});
 assert.equal(a.values.clarity,40);assert.equal(a.values.whitecaps,0);
 assert.equal(resolveWater('镜面',{chop:80}).warnings.length,1);
 assert.equal(resolveWater().primaryHeightCm,6.2);
 assert.equal(resolveWater('rough',{wave:0}).primaryHeightCm,0);
});
test('Reject invalid inputs without silently setting a default',()=>{
 for(const field of fields)for(const v of [-1,101,NaN,Infinity,'1',null]){
   assert.throws(()=>resolveWater('swell',{[field.id]:v}));
 }
 for(const intent of ['no such preset','平静的风浪'])assert.throws(()=>resolveWater(intent));
 assert.throws(()=>resolveWater('glass',{salinity:1}));
});
import {properties,actions,resolvePhysics,planAction} from '../toolkits/water/profiles.mjs';
test('Describe, configure and dry-run a physical operation',()=>{
 const defaults=resolvePhysics().values;
 const copy=structuredClone(defaults);
 assert.deepEqual(resolvePhysics({density:1025,currentX:.15},defaults).ports.liquid,[1025,1,.15,0]);
 assert.deepEqual(resolvePhysics({supersample:false},defaults).ports.sampling,[.78,0]);
 const planned=planAction('装载 120 公斤',{},defaults);
 assert.equal(planned.cargo,120);assert.equal(planned.physics.ports.cargo,planned.cargo);
 assert.equal(planAction('load',{cargo:110}).cargo,110);
 assert.throws(()=>planAction('load',{cargo:null}));
 assert.equal(planAction('卸货',{}, {...defaults,cargo:120}).physics.ports.cargo,0);
 for(const op of actions){
   assert.equal(planAction(op.name).id,op.id);assert.equal(planAction(op.id).id,op.id);
 }
 assert.deepEqual(defaults,copy);
});
test('Material and fluid densities determine float prediction, regardless of shape names',()=>{
 assert.equal(planAction('投放浮标').prediction,'float');
 assert.equal(planAction('木箱').prediction,'float');
 assert.equal(planAction('投下石块').prediction,'sink');
 assert.equal(planAction('stone',{materialDensity:350}).prediction,'float');
 assert.equal(planAction('crate',{materialDensity:1000}).prediction,'neutral');
 assert.equal(planAction('drop buoy',{materialDensity:1020,density:1010}).prediction,'sink');
});
test('Reject ambiguous, non-finite and out-of-range physical commands',()=>{
 for(const [key,p] of Object.entries(properties)){
   const bad=p.min!==undefined?[p.min-1,p.max+1]:[2.5];
   for(const v of [NaN,undefined,null,'1',Infinity,...bad])assert.throws(()=>resolvePhysics({[key]:v}));
 }
 for(const op of ['装载 500kg','石块和木箱','不要推船','装载-1公斤'])assert.throws(()=>planAction(op));
 assert.throws(()=>planAction('push',{amplitude:10}));
 assert.throws(()=>planAction('push',null));
});
import {planSequence,demonstration} from '../toolkits/water/profiles.mjs';
test('Sequences validate before playback and use a fixed 60 Hz time base',()=>{
 const list=planSequence(demonstration);
 assert.equal(list[1].tick,21);
 assert.equal(list.at(-2).op.physics.ports.cargo,140);
 assert.equal(list.at(-1).op.physics.ports.cargo,0);
 assert.throws(()=>planSequence([{at:0,act:'load'},{at:.001,act:'push'}]));
 assert.throws(()=>planSequence([...demonstration,{at:9,act:'load',params:{cargo:201}}]));
});
