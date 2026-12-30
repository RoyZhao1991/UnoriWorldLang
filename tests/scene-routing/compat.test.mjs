// Compare the ordinary loader and renderer against a clean compiler tree,
// without leasing or test introspection in either artifact.
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
const baseline=process.argv[2];
assert.ok(baseline,'Provide the matching unmodified directory');
const old=file=>import(pathToFileURL(resolve(baseline,'src',file+'.mjs')).href);
const {compile:before}=await old('compile'),{webPage:pack}=await old('web');
const fixture=fileURLToPath(new URL('entries/capacity.wl',import.meta.url));
const stock=readFileSync(fixture,'utf8');
const mixed=stock.replace('material Enamel {','material Enamel display {');
const direct=mixed.replace('with asset.Brushed','with Enamel');
const hash=x=>createHash('sha256').update(x).digest('hex');
function canonical(x){
  if(Array.isArray(x))return Array.from(x,canonical);
  if(x===null||typeof x!=='object')return x;
  return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
}
async function sample(html,packed){
  const {wl,opened,context,dispatch,messages}=await player(html,{packed});
  assert.equal(wl.scenes,undefined);assert.ok(wl.ready);
  const [d]=opened,states=[];
  for(const [width,height,n] of [[128,72,0],[131,79,2],[131,79,0],[192,108,3],[128,72,1]]){
    context.innerWidth=width;context.innerHeight=height;dispatch('resize');
    wl.step(n);wl.frame(0);states.push([wl.hash(),wl.stats(),wl.io.read()]);
    assert.equal((await wl.pixels()).byteLength,width*height*4);
  }
  assert.deepEqual(messages,[]);
  const allocs=d.allocs.map(x=>JSON.stringify(canonical(JSON.parse(x)))).sort();
  const uploads=d.uploaded.map(x=>hash(x.bytes));
  return {state:hash(JSON.stringify(states)),commands:hash(JSON.stringify(d.trace)),writes:hash(JSON.stringify(d.writes)),
    uploads:hash(JSON.stringify(uploads)),allocations:hash(JSON.stringify(allocs)),counts:d.counts};
}
const capped=stock.replace('adaptive:false','adaptive:false,budgetMB:1');
for(const [mode,src] of [['scene',stock],['mixed',mixed],['direct',direct],['scene',capped]]){
  const readFile=p=>p===fixture?src:readFileSync(p,'utf8');
  const options={readFile,portable:true};
  const a=before(fixture,options),b=compile(fixture,options);
  assert.equal(b.meta.output??'scene',mode);
  assert.equal(b.meta.scenes,undefined);
  assert.equal(b.meta.universe.scenes,undefined);
  assert.deepEqual(b.meta.universe,a.meta.universe);
  assert.equal(hash(a.wasm),hash(b.wasm));
  const x=pack(a),y=webPage(b);
  for(const forbidden of ['createSceneSwitch','ownDevice','scenePool(','lease.release(','alloc.drop(','alloc.forecast(','world.scene.','readRadiance=','sceneInspection','wl-staged-','WORLD_BUDGET','SCENE_INDEX','scenes?.','wl.scenes'])
    assert.ok(!y.includes(forbidden),forbidden);
  for(const packed of [false,true]){
    const baseline=await sample(x,packed),candidate=await sample(y,packed);
    assert.deepEqual(candidate,baseline);
    console.log(JSON.stringify({mode,packed,budget:b.meta.universe.budgetMB,wasm:b.wasm.length,html:[Buffer.byteLength(x),Buffer.byteLength(y)],...candidate}));
  }
}
// An opt-in direct root must not erase postprocessing used only by its guest.
const root=fileURLToPath(new URL('root.wl',import.meta.url));
const source=direct.replace('adaptive:false','adaptive:false,scenes:{select:"route",files:["entries/capacity.wl"]}').replace('output route:i32=-1','output route:i32=-1\non key "Digit1" down {route=1}');
const linked=compile(root,{portable:true,readFile:p=>p===root?source:readFileSync(p,'utf8')});
assert.equal(linked.meta.output,'direct');assert.equal(linked.meta.scenes.plan.post.enabled,true);
const {wl,key,messages}=await player(webPage(linked));
for(const [code,output] of [['Digit1','scene'],['Digit0','direct']]){
  key(code);wl.step(1);await wl.scenes.settled();
  assert.equal(wl.prog.meta.output??'scene',output);
  assert.ok(wl.renderer.alive);assert.equal(wl.trap,null);
}
assert.equal(messages.length,0);
