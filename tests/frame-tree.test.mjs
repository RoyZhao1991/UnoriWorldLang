import test from 'node:test';
import assert from 'node:assert/strict';
import {build,mem,src,VIEW} from './util.mjs';
import {check} from '../src/check.mjs';
import {Diags} from '../src/diag.mjs';
import {frameProjection} from '../src/frame-projection.mjs';

const polar=`
storage sensor:[vec2;299]
storage field:[vec4;299]
storage result:[vec4;299]
compute basis(i) frame -> field {
  let p=sensor[i]
  let a=atan2(p.y,p.x)
  return vec4(p,a,sin(a))
}
compute shade(i) frame -> result {
  let q=field[i].yx
  return vec4(atan2(q.x,q.y),sin(atan2(q.x,q.y)),atan2(q.y,q.x),sin(field[i].z))
}
`;
const joined=c=>c.meta.frameRanges?.[0]?.joined;
function kernels(source){
  const d=new Diags();
  const {kernels}=check(mem,src(source+VIEW).readFile,d,{},[]);
  assert.deepEqual(d.errors,[]);
  return kernels;
}

test('ordered scalar trees transport raw components and skip only matched roots',()=>{
  const [a,b]=kernels(polar);
  const args=b.fn.body.body.at(-1).e.args;
  const hits=frameProjection(a,b);
  assert.equal(hits.size,2);
  assert.deepEqual(hits.get(args[0]),{op:'atan2',component:'z'});
  assert.deepEqual(hits.get(args[1]),{op:'sin',component:'w'});
  assert.equal(hits.has(args[1].args[0]),false);
  assert.equal(frameProjection(a,kernels(polar)[1]).size,0);
  const c=build(polar),code=joined(c);
  assert.deepEqual(c.report.frameMath[0].shared,{with:1,op:'atan2,sin',eliminated:2});
  assert.match(code,/wl_forward\.z, wl_forward\.w, wl_angle_f32\(v_q\.y, v_q\.x\), sin\(wl_forward\.z\)/);
  assert.equal(code.split('wl_angle_f32(').length-1,3); // one definition, two calls
  assert.equal(code.split('sin(').length-1,2);
  const separate=build(polar,{frameShare:false});
  assert.equal(joined(separate),undefined);
  assert.deepEqual(c.meta.compute,separate.meta.compute);
});

test('an earlier local remains an independent call site when another root consumes it',()=>{
  const source=polar.replace('return vec4(atan2(q.x,q.y),sin(atan2(q.x,q.y))',
    'let t=atan2(q.x,q.y); return vec4(t,sin(t)');
  const c=build(source);
  assert.deepEqual(c.report.frameMath[0].shared,{with:1,op:'atan2,sin',eliminated:2});
  assert.match(joined(c),/v_t.*= wl_forward\.z/);
  assert.match(joined(c),/v_t, wl_forward\.w/);
});

test('two raw inputs with the same lane index retain their storage identities',()=>{
  const source=polar.replace('storage field','storage second:[vec2;299]\nstorage field')
    .replace('let p=sensor[i]','let p=vec2(sensor[i].x,second[i].x)');
  const c=build(source);
  assert.deepEqual(c.report.frameMath[0].reads,['sensor','second']);
  assert.match(joined(c),/wl_forward\.z, wl_forward\.w/);
  const hidden=source.replace('atan2(p.y,p.x)','atan2(second[i].y,p.x)');
  assert.equal(joined(build(hidden)),undefined);
});

function pair(left,right){
  return polar.replace('let a=atan2(p.y,p.x)\n  return vec4(p,a,sin(a))',
    'return vec4(p,'+left+',0.0)').replace(/return vec4\(atan2.*\)/,'return vec4('+right+')');
}

test('nested calls can match without transmitting any intermediate',()=>{
  for(const [op,left,right] of [
    ['sqrt','sqrt(max(abs(p.x),abs(p.y)))','sqrt(max(abs(q.y),abs(q.x)))'],
    ['cos','cos(sin(p.y))','cos(sin(q.x))'],
    ['sin','sin(atan2(p.x,p.y))','sin(atan2(q.y,q.x))']
  ]){
    const c=build(pair(left,right));
    assert.deepEqual(c.report.frameMath[0].shared,{with:1,op,eliminated:1});
    const code=joined(c);
    assert.match(code,/vec4f\(wl_forward\.z\)/);
    assert.equal(code.split(op+'(').length-1,1);
  }
});

test('different operand identity, ordering, rounding or type cannot establish a hit',()=>{
  const a='atan2(p.y,p.x)',b='atan2(q.x,q.y)';
  for(const source of [
    pair(a,'atan2(q.y,q.x)'),
    pair(a,'atan2(q.x,q.x)'),
    pair(a,'atan2(-q.x,q.y)'),
    pair(a,'atan2(q.x+0.0,q.y)'),
    pair('sin(cos(p.x))','cos(sin(q.y))'),
    pair('sin(max(p.x,p.y))','sin(max(q.x,q.y))'),
    pair('cos(p.x*p.x+p.y)','cos(q.y*q.y+q.x)'),
    pair('sin(p).x','sin(q.y)'),
    pair('sin(p.x)','sin(q).y'),
    pair('max(p.y,p.x)','max(q.x,q.y)'),
    pair(a,b).replace('vec4(p,','vec4(p.xx,'),
    pair(a,b).replace('let p=sensor[i]','let r=sensor[i];let p=vec2(r.x*r.y+r.x,r.y)'),
    pair(a,b).replace('field[i]','field[i+1]'),
    pair(a,b).replace('let q=field[i].yx','var q=field[i].yx;q=q.yx'),
    pair(a,b).replace('let q=field[i].yx','let q=if field[i].x>0.0 {field[i].yx} else {field[i].xy}'),
    pair(a,b).replaceAll('atan2(','angle(')+'fn angle(y:f32,x:f32)->f32{return atan2(y,x)}'
  ]){
    const c=build(source);
    assert.equal(joined(c),undefined,source);
    assert.equal(c.report.frameMath[0].shared,undefined,source);
  }
});
