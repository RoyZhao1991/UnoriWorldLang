import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {emitWgsl} from '../../src/wgsl.mjs';
import {mem,src} from '../util.mjs';
import {analyze,specialize} from './visibility.mjs';
import {recorded,supports,lower} from './commands.mjs';

// No camera, variable name, loop count or implicit hit convention from
// the comparison scene. The observed field here is x and flips to false.
function program({write='tag=f32(k)',init='7.0',cmp='answer.x>5.0',
  extra='',result='vec2(tag,dist)',rule='',late=''}={}){
  const text=`
universe {adaptive:false}
cinema {curve:"linear"}
fn pick(p:vec3)->vec2{
  var tag=${init}
  var dist=9.0
  ${rule}
  for k in 0..5{
    let score=p.x*f32(k)
    if score>0.0 && score<dist {dist=score;${write};${late}}
  }
  return ${result}
}
sky(ray){
  let answer=pick(ray)
  let x=if ${cmp}{0.0}else{1.0}
  return vec3(x${extra})
}
on view(t){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}`;
  const c=compile(mem,{...src(text),portable:true});
  assert.deepEqual(c.diags.json().filter(d=>d.severity==='error'),[]);
  return c;
}

test('single monotone predicate specialization does not mutate the regular shader graph',()=>{
  const c=program(),before=webPage(c),v=specialize(c);
  assert.equal(v.plan.slot,0);
  assert.deepEqual(v.plan.intervals,[[0,4]]);
  assert.equal(v.plan.start,true);
  assert.match(v.compiled.wgsl,/fn f_\d+_pick_predicate\([^)]*\) -> bool/);
  assert.ok(WebAssembly.validate(v.compiled.wasm));
  assert.equal(webPage(c),before);
  assert.equal(emitWgsl(c.prog,c.diags).code,c.wgsl);
  for(const options of [
    {extra:'+answer.y'}, {cmp:'answer.x>2.0'}, {init:'1.0'}, {write:'tag=p.y'},
    {write:'tag+=1.0'}, {late:'dist=1.0'}, {rule:'if p.y<0.0{return vec2(dist,tag)}'}
  ])assert.equal(analyze(program(options).prog),undefined);
});

test('one-pass color lifetime rejects other render plans and an unrecognized host',()=>{
  const c=program();
  assert.ok(supports(c.meta));
  for(const change of [{emptyDepth:false},{batches:[{}]},{cloud:{}},{materials:[{}]},
    {reflection:true},{patches:[{}]},{output:'mixed'},{output:'direct'},{presentation:true}])
    assert.ok(!supports({...c.meta,...change}));
  const page=webPage(c);
  assert.notEqual(lower(c,page).html,page);
  assert.deepEqual(lower(c,'unknown'),{html:'unknown'});
});

test('recorded geometry executes every frame, regenerates on each binding change and on resize',()=>{
  let built=0,executed=0;
  const device={createRenderBundleEncoder(desc){
    built++;
    const ops=[];
    return {
      setPipeline(pipe){ops.push(pipe);},setBindGroup(i,g){ops.push(g);},
      draw(n){ops.push(n);},finish(){return {desc,ops};}
    };
  }};
  const a={},b={},c={},d={};
  const target={};
  function draw(samples,format,pipe,first,second,t=target){
    const pass={executeBundles(list){
      executed++;
      assert.equal(list.length,1);
      assert.deepEqual(list[0].desc,{colorFormats:[format],sampleCount:samples});
      assert.deepEqual(list[0].ops,[pipe,first,...second?[second]:[],3]);
    }};
    recorded(device,t,'command',pass,format,samples,pipe,first,second);
  }
  draw(4,'rg11b10ufloat',a,b,c);
  b.live=99;
  draw(4,'rg11b10ufloat',a,b,c);
  assert.equal(built,1);
  draw(4,'rg11b10ufloat',d,b,c);
  draw(4,'rg11b10ufloat',d,a,c);
  draw(4,'rg11b10ufloat',d,a);
  draw(4,'bgra8unorm',d,a);
  draw(1,'bgra8unorm',d,a);
  draw(1,'bgra8unorm',d,a,undefined,{});
  assert.equal(executed,8);assert.equal(built,7);
});
