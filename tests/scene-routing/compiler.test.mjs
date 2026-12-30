import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {checkOnly,compile,createCheckSession} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {buildIdentity} from '../../src/build-identity.mjs';
import {scenePlan} from '../../runtime/scene-plan.js';
const file=name=>fileURLToPath(new URL(name,import.meta.url));
const root=file('root.wl'),child=file('entries/capacity.wl'),read=p=>readFileSync(p,'utf8');
const a=read(root),b=read(child),path='entries/capacity.wl';
const spec='scenes:{select:"route",files:["'+path+'"]}';
let main=a,other=b;
const readFile=p=>p===root?main:p===child?other:read(p);
const opts={readFile,semantic:true};
const check=createCheckSession(root,opts);
assert.equal(check().errors.length,0);
let failures=0;
const reject=(code,evidence)=>{
  const errs=check().errors;
  assert.ok(errs.some(e=>e.code===code&&evidence.test(e.msg)),JSON.stringify(errs));
  main=a;other=b;failures++;
};
for(const [from,to,code,reason] of [
  [path,'entries/../root.wl','E0494',/own root/],
  [path,'missing.wl','E0494',/cannot read/],
  [path,path+'","entries/./capacity.wl','E0494',/duplicate/],
  [path,'https://invalid.example/no.wl','E0260',/relative/],
  [path,'/tmp/not-local.wl','E0260',/relative/],
  [path,'std/stock.wl','E0260',/relative/],
  ['"'+path+'"','','E0260',/nonempty/],
  ['false,' ,'true,','E0493',/adaptive/],
  ['select:', 'budgetMB:0,select:', 'E0260',/budgetMB/],
  ['select:', 'bad:2,select:', 'E0260',/unknown/],
  ['"route"','"phase"','E0493',/selector/],
  ['route:i32=-1','route:i32=0','E0493',/initially/],
]){
  main=a.replace(from,to);reject(code,reason);
}
for(const [from,to,reason] of [
  ['adaptive:false','adaptive:false,'+spec,/nested/],
  ['output route:i32=-1','state route:i32=-1',/selector/],
  ['route:i32=-1','route:i32=1',/initially/],
  ['adaptive:false','adaptive:true',/adaptive/],
  ['universe {adaptive:false}','',/adaptive/],
  ['output route:i32=-1','output route:i32=-1\non start {route=0}',/on start/],
]){
  other=b.replace(from,to);reject('E0493',reason);
}
other=b.replace('universe {adaptive:false}','universe {adaptive:false}\ncinema {contrast:1.0}');
reject('E0495',/cinema/);
assert.equal(check().errors.length,0);
assert.equal(checkOnly(child).errors.length,0);
// Each child resolves modules relative to its own directory, including ../.
// Supply a virtual import and do not authorize an alternative lookup.
const helper=file('helper.wl');
const module='use n from "../helper.wl"\n'+b.replace('=0.3','=n.initial');
const virtual=p=>p===child?module:p===helper?'pub const initial:f32=0.3':readFile(p);
assert.equal(checkOnly(root,{readFile:virtual}).errors.length,0);
const independent=compile(child,{portable:true});
const parent=compile(root,{portable:true});
const [linked]=WebAssembly.Module.customSections(new WebAssembly.Module(parent.wasm),'world.scene.1');
assert.deepEqual(new Uint8Array(linked),independent.wasm);
assert.equal(parent.meta.scenes.rows[1].build,buildIdentity(independent.wasm,independent.inversePrograms));
assert.equal(parent.meta.universe.scenes,undefined);
const single=webPage(independent);
for(const name of ['createSceneSwitch','scenePool(','ownDevice','alloc.forecast(','lease.release(','world.scene.','readRadiance='])assert.ok(!single.includes(name),name);
const row=mb=>({meta:{universe:{budgetMB:mb},output:'direct'}});
assert.equal(scenePlan([row(1),row(2),row(3)],{concurrent:2}).limit,5*1048576);
assert.equal(scenePlan([row(1),row(2),row(3)],{concurrent:2,bytes:6000000}).limit,5*1048576);
console.log({failures,independent:linked.byteLength,linked:parent.wasm.byteLength,single:single.length});
