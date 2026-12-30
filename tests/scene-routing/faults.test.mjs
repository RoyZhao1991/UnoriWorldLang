import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';
const root=fileURLToPath(new URL('root.wl',import.meta.url)),child=fileURLToPath(new URL('entries/capacity.wl',import.meta.url));
const fixtures=[
  ['combined','BUDGET',root,s=>s.replace('scenes:{','scenes:{budgetMB:56,')],
  ['private','WORLD_BUDGET',child,s=>s.replace('adaptive:false','adaptive:false,budgetMB:1')],
  ['geometry','GEOMETRY_LIMIT',child,s=>s.replace('adaptive:false','adaptive:false,geometryBytes:48').replace('vec3(7.5,2.0,0.2)','vec3(1.0,8.0,3.0)')],
  ['trap','SCENE_TRAP',child,s=>s.replace('input drive','input divisor:i32=0\ninput drive').replace('let h=', 'let h=f32(1/divisor)+')],
];
const failures=[];
for(const [name,code,path,edit] of fixtures){
  const program=compile(root,{portable:true,readFile(p){const s=readFileSync(p,'utf8');return p===path?edit(s):s;}});
  const {wl,key,nodes,opened}=await player(webPage(program));
  const {renderer,world,io}=wl,old=nodes.gpu,baseline=wl.scenes.report().device;
  key('Digit1');wl.step(1);await wl.scenes.settled();
  const {lastError,device:d,rejected,current}=wl.scenes.report();
  assert.equal(current,0,name);
  assert.equal(lastError?.code,code,JSON.stringify(lastError));
  assert.equal(lastError.to,1);
  assert.equal(lastError.from,0);
  assert.equal(rejected,1);
  assert.equal(d.bytes,baseline.bytes);
  assert.equal(d.scenes,1);assert.equal(d.refs,baseline.refs);
  assert.equal(d.retiring,0);
  assert.ok(d.peak<=d.limit);
  if(name==='combined'){
    assert.equal(d.requested,56*1048576);assert.equal(d.limit,d.requested);
    assert.ok(d.envelope>d.limit);
  }
  if(name==='private')assert.ok(d.envelope>d.bytes);
  assert.equal(wl.renderer,renderer);
  assert.equal(wl.world,world);
  assert.equal(wl.io,io);
  assert.equal(nodes.gpu,old);assert.ok(old.mounted);
  assert.equal(opened.length,1);assert.equal(opened[0].counts.destroy,0);
  const before=io.read().phase;
  key('Space');wl.step(10);wl.frame(0);
  assert.ok(io.read().phase>before);
  assert.equal(io.read().localKeys,1);
  assert.equal(wl.trap,null);assert.ok(renderer.alive);
  assert.equal(wl.scenes.report().rejected,1);
  failures.push([name,lastError.code,d.bytes,d.peak,d.limit]);
}
console.log(JSON.stringify({failures}));
// A refusal on the root's very first frame must not be reported as a
// successful boot. The warm device has exactly one owner on failure.
const initial=compile(root,{portable:true,readFile(p){const s=readFileSync(p,'utf8');return p===root?s.replace('adaptive:false','adaptive:false,geometryBytes:48').replace('vec3(7.5,2.0,0.2)','vec3(1.0,8.0,3.0)'):s;}});
let opening;
await assert.rejects(player(webPage(initial),{onDevice:d=>{opening=d;}}),e=>e.code==='GEOMETRY_LIMIT');
await new Promise(ok=>setImmediate(ok));
assert.equal(opening.counts.destroy,1);
