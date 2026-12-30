import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {VIEW,build,diagnose} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {explainNetwork} from '../src/network.mjs';
const source=name=>readFileSync(new URL('./optimization-24h/spatial/mixed/'+name+'.wl',import.meta.url),'utf8');
function prepare(name,opt){
 const c=build(source(name),{opt,portable:true});
 const w=instantiate(c);w.init();const {api}=ports(w);
 const step=values=>{api.write(values);w.tick();return api.read();};
 return {step,plan:c.report.networks[0]};
}
for(const opt of [false,true])test('spatial and external response share a checked tangent, opt='+opt,()=>{
 const {step,plan}=prepare('brush',opt);
 assert.deepEqual(plan.spatial.bodies,['left','right']);
 assert.equal(plan.spatial.candidates.length,3);
 assert.match(explainNetwork(plan),/anchor check at first tangent/);
 const a=step({});
 assert.equal(a.code,0);
 assert.ok(Math.abs(a.volts[0]-.5461295)<1e-6);
 assert.equal(step({gap:.25,highV:0,rightShunt:0}).code,11);
 assert.equal(step({gap:0}).code,0);
 const blocked=step({authorMode:1});
 assert.equal(blocked.code,11);
 assert.equal(blocked.gain,0);assert.equal(blocked.automatic,2);
 assert.equal(step({authorMode:0,linear:0}).code,6);
 assert.equal(step({linear:-1}).code,6);
 assert.equal(step({linear:1,highV:1,rightShunt:1}).code,0);
});
test('a disabled exchange still covers a face, an inactive high boundary does not set the tolerance',()=>{
 const {step}=prepare('fin',true);
 const a=step({}),b=step({blocked:true}),c=step({blocked:false,gap:.25});
 assert.deepEqual([a.code,b.code,c.code],[0,0,0]);
 assert.deepEqual([a.bare,b.bare,c.bare],[4,4,5]);
 assert.ok(a.gain>0&&a.gain===b.automatic&&b.gain===0&&c.gain===0);
 assert.equal(step({linear:0}).code,2);
 const {step:bounded}=prepare('grazing',true);
 const first=bounded({drive:1.12005615234375});
 assert.equal(first.code,0);
 assert.deepEqual(first,bounded({offsetV:1e9}));
});
test('inferred interactions reject duplicates and unsupported transient coupling at the source',()=>{
 const s=source('brush');
 for(const [change,message] of [
   [s.replace('feed(left,terminal)','feed(right,left)'),/inferred interaction/],
   [s.replace('feed(left,terminal)','feed(missing,terminal)'),/unknown endpoint/],
   [s.replace('fixed terminal','advance high\n fixed terminal'),/steady/]
 ])assert.ok(diagnose(change+VIEW).some(d=>d.code==='E0471'&&d.line>0&&message.test(d.message)));
});
