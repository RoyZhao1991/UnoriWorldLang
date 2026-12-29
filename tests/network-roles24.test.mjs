import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {build,diagnose,ROOT,overlay,VIEW} from './util.mjs';
import {compile,createCheckSession} from '../src/compile.mjs';
import {explainNetwork} from '../src/network.mjs';
import {ports} from '../runtime/ports.js';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';

const prefix=`use hot from "std/thermal"
use another from "std/thermal"
use cold from "std/circuit"
network branch(cell:another.Cell,air:hot.Bath,spare:cold.Cell,plate:hot.Cell){
  environment air
  inject cell=12.0
  solve cell
}`;
const selection=list=>prefix.replace('environment','body '+list+'; environment');

test('a shared imported type includes even unobserved bodies, ignoring unrelated homonyms',()=>{
  const inferred=build(prefix).report.networks[0];
  const {bodies,candidates,bodyInference}=inferred.spatial;
  assert.deepEqual(bodies,['cell','plate']);
  assert.equal(candidates.length,3);
  assert.deepEqual(bodyInference,{type:'another.Cell',order:'parameters',signatures:['reference','exposed','between']});
  assert.match(explainNetwork(inferred),/inferred in parameter order from another\.Cell/);
  for(const list of ['cell','plate,cell']){
    const {spatial}=build(selection(list)).report.networks[0];
    assert.deepEqual(spatial.bodies,list.split(','));
    assert.equal(spatial.bodyInference,undefined);
  }
});

test('the same type spelling from another import instance cannot introduce a hidden contact',()=>{
  const law='@option pub const width:i32=1\n'+readFileSync(join(ROOT,'lib/thermal.wl'),'utf8');
  const code=prefix.replace('hot from "std/thermal"','hot from "cells.wl" with {width:2}')
    .replace('another from "std/thermal"','another from "cells.wl" with {width:2}')
    .replace('inject cell','inject plate').replace('solve cell','solve plate');
  const c=build(code,{}, {'cells.wl':law});
  assert.deepEqual(c.report.networks[0].spatial.bodies,['plate']);
});

function lower(file,code,opt=true){
  const c=compile(file,{opt,portable:true,verify:validate,readFile:overlay({[file]:code})});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  return c;
}
function steps(c){
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  return inputs=>{api.write(inputs);w.tick();return api.read();};
}
test('advance takes storage objects, distinct from the projected material in another module',()=>{
  const file=join(ROOT,'tests/transient-charge/main.wl');
  const text=readFileSync(file,'utf8').replace('body middle,right,left','body left,middle,right');
  const implicit=text.replace('  body left,middle,right\n','');
  for(const opt of [true,false]){
    const a=lower(file,text,opt),b=lower(file,implicit,opt);
    const {bodies,bodyInference}=b.report.networks[0].spatial;
    assert.deepEqual(bodies,['left','middle','right']);
    assert.equal(bodyInference.type,'rc.Site');
    assert.deepEqual(bodyInference.signatures,['reference','exposed','properties','capacity','between']);
    assert.equal(a.wgsl,b.wgsl);
    const x=steps(a),y=steps(b);
    for(let i=0;i<256;i++){
      const args={gap:[0,0.5,1.25,0][(i>>3)%4],amps:i%5,density:1+i%7};
      assert.deepEqual(x(args),y(args));
    }
  }
});

test('inferred membership reaches retained histories, overrides and publications before allocation',()=>{
  const file=join(ROOT,'examples/shore-power/main.wl'),text=readFileSync(file,'utf8');
  const implicit=text.replace('  body plug,dock\n','').replace('  body a,b\n','');
  const a=lower(file,text),b=lower(file,implicit);
  const spatial=b.report.networks.map(n=>n.spatial).filter(Boolean);
  assert.deepEqual(spatial.map(s=>s.bodies),[['plug','dock'],['a','b']]);
  assert.ok(spatial.every(s=>s.bodyInference));
  assert.equal(a.wgsl,b.wgsl);
  const x=steps(a),y=steps(b);
  for(let i=0;i<384;i++){
    const params={isolate:i%7===3,release:i%11===5,slide:(i*19)%101,voltage:(i*3)%37};
    assert.deepEqual(x(params),y(params));
  }
});

test('absent or ambiguous membership is a located error before solving',()=>{
  function rejected(code,msg,dep){
    const ds=diagnose(code,dep);
    assert.ok(ds.some(d=>d.code==='E0471'&&msg.test(d.message)),JSON.stringify(ds));
  }
  rejected(prefix.replace('environment air',''),/missing|unknown|undeclared|defined/);
  rejected(prefix.replace('environment air','environment room'),/missing property parameter/);
  rejected(prefix.replace('environment air','environment air; environment air'),/exactly one environment/);
  rejected(prefix.replace('another.Cell','cold.Cell').replace('plate:hot.Cell','plate:cold.Cell'),/no parameter/);
  rejected(prefix.replace('air:hot.Bath','air:hot.Cell'),/reference argument/);
  rejected(prefix.replace('environment air','environment air; link second(cell,plate)=1.0'),/conflicts/);
  const law=readFileSync(join(ROOT,'lib/thermal.wl'),'utf8');
  const main=prefix.replaceAll('"std/thermal"','"cells.wl"');
  rejected(main,/public hot.between/,{'cells.wl':law.replace('pub fn between','fn between')});
  rejected(main,/both between endpoints/,{'cells.wl':law.replace(/(pub fn between\(\w+:Cell,\s*\w+:)Cell/,'$1Bath')});
  const other='pub struct Extra {tag:i32}\n'+law.replace('exposed(a:Cell','exposed(a:Extra');
  rejected(main.replace('spare:cold.Cell','spare:hot.Extra'),/both between endpoints/,{'cells.wl':other});
});

test('a checked session invalidates inferred membership if a dependency changes its law signature',()=>{
  const file=join(ROOT,'mem/main.wl'),api=join(ROOT,'mem/thermal.wl');
  const law=readFileSync(join(ROOT,'lib/thermal.wl'),'utf8');
  const sources={[file]:prefix.replaceAll('"std/thermal"','"thermal.wl"')+VIEW,[api]:law};
  const check=createCheckSession(file,{semantic:true,readFile:p=>sources[p]??readFileSync(p,'utf8')});
  const ask=()=>check.context('main.branch');
  const first=ask().context;
  assert.equal(first.ok,true,JSON.stringify(first));
  assert.ok(first.risks.some(x=>x.includes('another.Cell in parameter order: cell, plate')));
  assert.equal(ask().incremental.contextReused,true);
  sources[api]=law.replace('pub fn reference','fn reference');
  assert.ok(ask().json().some(x=>x.code==='E0471'&&/hot.reference/.test(x.message)));
  sources[api]=law;
  assert.equal(ask().context.ok,true);
});
