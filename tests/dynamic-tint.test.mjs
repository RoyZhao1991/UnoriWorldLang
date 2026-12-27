import assert from 'node:assert/strict';
import test from 'node:test';
import {instantiate} from '../wl.mjs';
import {mem,src} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {compilers,source,count,installed} from './dynamic-tint-host.mjs';
assert.ok(installed,'test the shipping compiler, not the probe');
const {world,columns}=await compilers();
const build=(code,compiler=columns)=>compiler(mem,{...src(code),verify:validate});

test('candidate preserves all recorded words and shares only proven tint aliases',()=>{
  const c=build(source),ref=build(source,world);
  assert.ok(c.proof.ok&&ref.proof.ok);
  assert.equal(ref.meta.layout.columns,undefined);
  assert.deepEqual(c.report.direct.transformColumns,['pos.x','pos.y','scale.y']);
  const col=c.meta.layout.columns;
  assert.match(c.wgsl,/let instanceTint=vec4f\(morph\[0u\+index\],morph\[4096u\+index\]/);
  const run=program=>{const p=instantiate(program);p.init();return p;};
  const a=run(c),b=run(ref);
  function records(p,t){
    p.i32[p.meta.state['main.phase'].addr>>2]=t;
    p.tick();p.view();
    const start=p.meta.layout.insts.addr>>2;
    assert.equal(p.i32[p.meta.layout.n_dyn.addr>>2],count);
    return p.i32.subarray(start,start+16*count);
  }
  for(const t of [1,2,119,180,500]){
    const words=records(a,t);
    assert.deepEqual(words,records(b,t));
    for(let i=0;i<count;i++){
      for(const [j,k] of [[0,0],[0,12],[1,1],[1,13],[2,9]])
        assert.equal(a.i32[(col.addr>>2)+col.stride*j+i],words[i*16+k]);
      const p=Math.abs((i%80+t)%22-11),q=Math.abs((Math.floor(i/80)+t)%26-13);
      assert.equal(a.f32[(col.addr>>2)+col.stride*2+i],(6+(p+q)%9)/128);
    }
  }
});

test('different call sites, independent components and disabled specializations',()=>{
  const draw=source.match(/^    draw .*$/m)[0];
  const next=tint=>draw.replace('vec4(x,y,0.0,1.0)',tint);
  const two=tint=>source.replace(draw,draw+'\n'+next(tint)).replace('0..3840','0..12');
  const changed=build(two('vec4(y,y,0.0,1.0)'));
  assert.deepEqual(changed.report.direct.transformColumns,['pos.x','pos.y','scale.y','tint.x']);
  assert.match(changed.wgsl,/let instanceTint=vec4f\(morph\[12288u\+index\],morph\[4096u\+index\]/);
  const swapped=build(two('vec4(y,x,0.0,1.0)'));
  assert.equal(swapped.meta.layout.columns,undefined);
  assert.match(swapped.wgsl,/let a=insts\[visible\[id\]\]/);
  const literal=build(source.replace(draw,next('vec4(0.25,1.0,0.0,1.0)')));
  assert.deepEqual(literal.report.direct.transformColumns,['pos.x','pos.y','scale.y']);
  assert.match(literal.wgsl,/let instanceTint=vec4f\(bitcast<f32>\(1048576000u\)/);
  for(const option of [{opt:false},{varyingDirect:false}])
    assert.equal(columns(mem,{...src(source),...option}).meta.layout.columns,undefined);
});

const header=source.slice(0,source.indexOf('on view'));
const camera='camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}';
const tile=(x,y,tx,ty)=>`draw Block with Tile at Transform{pos:vec3(${x},${y},0.0)} tint vec4(${tx},${ty},0.0,1.0)`;
function compareViews(code,lanes,indices){
  const candidate=build(code),before=build(code,world);
  assert.ok(candidate.proof.ok&&before.proof.ok);
  assert.deepEqual(candidate.report.direct.transformColumns,lanes);
  const a=instantiate(candidate),b=instantiate(before);
  a.init();b.init();
  function take(p,alpha){
    p.view(alpha);
    const l=p.meta.layout,at=k=>l[k].addr>>2;
    const n=p.i32[at('n_dyn')],nv=p.i32[at('n_visible')];
    return {instances:p.i32.slice(at('insts'),at('insts')+16*n),visible:p.i32.slice(at('visible'),at('visible')+nv)};
  }
  let latest;
  for(const t of [0.25,-0,0.0,0.75,0.375]){
    const data=take(a,t);
    assert.deepEqual(data,take(b,t));
    assert.ok(data.instances.length);
    const col=candidate.meta.layout.columns;
    for(let i=0;i<data.instances.length/16;i++)for(const [j,fields] of indices.entries()){
      const word=a.i32[(col.addr>>2)+j*col.stride+i];
      for(const field of fields)assert.equal(word,data.instances[i*16+field]);
    }
    latest=data;
  }
  return latest;
}

test('alias refers to a field at each call, even across parameter reordering, mutation and clipping',()=>{
  const code=header+`
fn paint(x:f32,y:f32){${tile('x','y','x','y')}}
fn reverse(y:f32,x:f32){${tile('x','y','x','y')}}
on view(a){
  ${camera}
  var x=a
  paint(x,0.0)
  x+=1.0
  reverse(a,x)
  x=100.0
  paint(x,0.25)
  if a>0.5 {reverse(0.75,a)}
}`;
  const data=compareViews(code,['pos.x','pos.y'],[[0,12],[1,13]]);
  assert.equal(data.instances.length,48);
  assert.equal(data.visible.length,2);
  assert.notEqual(data.instances[0],data.instances[16]);
});

test('a copy made before reassignment is an independent tint lane',()=>{
  const code=header+`
on view(a){
  ${camera}
  var x=a
  let old=x
  x+=0.75
  ${tile('x','a','old','a')}
}`;
  const {instances}=compareViews(code,['pos.x','pos.y','tint.x'],[[0],[1,13],[12]]);
  assert.notEqual(instances[0],instances[12]);
});

test('the same local number in separate functions cannot prove a cross-site alias',()=>{
  const code=header+`
fn first(x:f32,y:f32){${tile('x','y','x','y')}}
fn second(y:f32,x:f32){${tile('x','y','y','y')}}
on view(a){
  ${camera}
  first(a,0.0)
  second(0.50,a)
  first(a,1.0)
}`;
  const {instances}=compareViews(code,['pos.x','pos.y','tint.x'],[[0],[1,13],[12]]);
  assert.notEqual(instances[16],instances[28]);
});

test('reject overwide, constant, mixed, displaced and raw draws without retaining a useless column allocation',()=>{
  const draw=source.match(/^    draw .*$/m)[0];
  const wide=source.replace(draw,draw.replace('vec4(x,y,0.0,1.0)','vec4(x+1.0,y+1.0,0.0,1.0)'));
  const fixed=header+'on view(a){'+camera+';'+tile('0.0','0.0','0.0','1.0')+'}';
  const cases=[
    wide,fixed,
    source.replace('varying(v){','displace(v){return v.local*0.1}\n  varying(v){').replace('NO_ROTATION)}','NO_ROTATION); displaced(0.2,0.01)}'),
    source.replace('let key=floor(v.tint.x','let key=floor(v.normal.x'),
    source.replace('material Tile display','material Tile display blend'),
    source.replace('  clock=f32(phase)','  clock=f32(phase)\n  draw_inst(0,Transform{},vec4(1.0))'),
    source.replace('on view(_a){','material Other display {surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}\non view(_a){\n  draw Block with Other at Transform{}')
  ];
  for(const code of cases){
    const a=build(code),b=build(code,world);
    assert.equal(a.meta.layout.columns,undefined);
    assert.equal(a.report.memoryBytes,b.report.memoryBytes);
    assert.deepEqual(a.wasm,b.wasm);
  }
});

test('independent state reads are retained and opposite signs of zero remain distinguishable',()=>{
  const code=header+`
state first:f32=0.125
state second:f32=0.125
on view(a){
  ${camera}
  ${tile('first','a','second','a')}
  ${tile('first','a','second','-0.0')}
}`;
  const c=build(code);
  assert.deepEqual(c.report.direct.transformColumns,['pos.x','pos.y','tint.x','tint.y']);
  const p=instantiate(c);
  p.init();
  p.f32[p.meta.state['main.second'].addr>>2]=0.75;
  p.view(0.0);
  const col=c.meta.layout.columns,base=col.addr>>2;
  assert.equal(p.f32[base],0.125);
  assert.equal(p.f32[base+2*col.stride],0.75);
  assert.equal(p.i32[base+3*col.stride],0);
  assert.equal(p.i32[base+3*col.stride+1],-2147483648);
});
