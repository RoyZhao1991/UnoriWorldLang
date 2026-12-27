import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const scene=join(ROOT,'examples/district/main.wl'), source=join(ROOT,'examples/district/site.wl');
const compiled=compile(scene);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-4,x+' vs '+y);
function start() {
  const p=instantiate(compiled);
  p.init();
  const {api}=ports(p);
  const step=(changes={},n=1)=>{
    api.write(changes);
    for(let i=0;i<n;i++)p.tick();
    p.view();
    return api.read();
  };
  return {p,step};
}
test('a collapsed entrance is rejected at build time with the actual minimum span and source position',()=>{
  assert.throws(()=>compile(scene,{readFile:overlay({[source]:text=>text.replace('ENTRY:f32=7.3','ENTRY:f32=6.5')})}),/entrance span must be at least 7.0 m.*main.wl/);
});
test('structural edits are atomic, move the roof and preserve the parent when the facade changes',()=>{
  const {step,p}=start();
  const initial=step({moving:false});
  near(initial.roof,29);
  const good=step({floors:8,rise:4.5,span:8.4});
  near(good.roof,41.6);
  assert.notDeepEqual(good.anchor,initial.anchor);
  const bad=step({floors:4,rise:3.6,span:6.99});
  assert.equal(bad.errorCode,1);
  for(const k of ['storeys','floorPitch','gate','roof','anchor']) assert.deepEqual(bad[k],good[k]);
  const invalid=step({floors:10,rise:4.5,span:8.4});
  assert.equal(invalid.errorCode,2);
  near(invalid.roof,good.roof);
  const swap=step({floors:8,screenType:1});
  assert.equal(swap.errorCode,0);
  assert.equal(swap.variant,1);
  assert.deepEqual(swap.anchor,good.anchor);
  assert.deepEqual(swap.eye,good.eye);
  p.key('KeyB',1);
  assert.equal(step().variant,0);
});
test('camera path meets each chapter without jumps and suppresses occluded roof annotations',()=>{
  const {step}=start();
  const at=path=>step({path,moving:false});
  for(let i=1;i<=3;i++){
    const left=at(i-.0001),right=at(i);
    assert.ok(Math.hypot(...left.eye.map((x,j)=>x-right.eye[j]))<.01);
  }
  assert.equal(at(0).visibleLabel,true);
  assert.equal(at(1).visibleLabel,false);
  assert.equal(at(3).visibleLabel,true);
  const day=step({hour:0,lamps:false}),night=step({hour:1,lamps:true});
  assert.equal(day.pointCount,0);
  assert.equal(night.pointCount,9);
  assert.ok(day.exposure<night.exposure);
  assert.deepEqual(day.eye,night.eye);
});
test('appearance-only, linked and overridden mass, grip, elasticity and drag feed the bead simulation',()=>{
  const {step,p}=start();
  const original=step({physics:0,kind:0,moving:false});
  const same=step({kind:6});
  const coupled=step({physics:1});
  for(const key of ['mass','friction','restitution','drag']){
    near(original[key],same[key]);
    assert.notEqual(same[key],coupled[key]);
  }
  near(coupled.mass,.111);
  const half=step({target:0,fraction:.5});
  near(half.mass,(.111+.87)*.5);
  const manual=step({physics:2,overrideMass:.45,overrideGrip:.16,overrideBounce:.92,overrideDrag:.33});
  near(manual.mass,.45);near(manual.friction,.16);near(manual.restitution,.92);near(manual.drag,.33);
  step({moving:true},90);
  const [y]=p.state('main.bead');
  assert.ok(y>.09&&y<=.88);
});
