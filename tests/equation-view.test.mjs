import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {instantiate} from '../wl.mjs';
import {build,diagnose,VIEW} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {liveCompute} from '../runtime/inverse.js';

const phase=`
@equation fn shift(p:vec2,k:f32)->vec2{return p+vec2(k)}
state seconds:f32=0.125
uniform phase:f32=0.0
storage gain:[f32;1] from phase
storage goals:[vec2;2]
storage hits:[vec4;6]
fn gainAt()->f32{return gain[0]}
compute values(i) frame -> goals {return vec2(gainAt())}
compute roots frame -> hits = inverse(shift,goals,[-1,1,-1,1],[8,8],phase)
on tick(dt){seconds+=dt}
on view(a){phase=seconds+a/60.0}`;

test('frame uniforms are unavailable to non-frame jobs including nested reads',()=>{
  assert.deepEqual(diagnose(phase+VIEW),[]);
  const failure=(text,re)=>assert.match(JSON.stringify(diagnose(text+VIEW)),re);
  for(const rate of ['start','tick','manual']){
    failure(phase.replace('roots frame','roots '+rate),/uniform parameters require frame/);
    failure(phase.replace('values(i) frame','values(i) '+rate),/uniform storage needs a frame/);
  }
  failure(phase.replace('gain:[f32;1]','gain:[f32;2]'),/one matching/);
  failure(phase.replace('uniform phase','uniform param:vec2=vec2(0.0)\nuniform phase')
    .replace('8],phase)','8],param)'),/f32 uniform/);
  failure(phase+'\nstate feedback:f32=0.0\nreadback tick -> feedback = gain[0]',/uniform mirror/);
  failure(phase+'\nstorage order:[i32;1]\ncompute byValue tick -> order = argsort(gain)',/uniform storage requires frame/);
});

// Execute the generated player with the real Wasm and a CPU observer in
// place of the device. Hold boot at the asset boundary, drive the same
// entry points used by the live loop, manual frames and developer readback.
async function player(c){
  const p=instantiate(c);p.init();
  const plan=c.meta.compute;
  const events=[];
  const mirror=plan.buffers.find(b=>b.name==='gain');
  const read=()=>p.f32[mirror.addr>>2];
  const {addr,indices}=plan.live[0].inputs[0];
  assert.equal(addr,mirror.addr);
  const sample=(_i,args)=>Float32Array.of(args[indices[0]],0,0,0);
  sample.parallel=async(...args)=>{
    const value=sample(...args);
    events.push(['prepare',value[0]]);
    return value;
  };
  const g=await liveCompute(async()=>({
    stats:{uploaded:0},buffer:n=>n,frame(){events.push(['frame',read()]);}
  }),sample)({queue:{writeBuffer:(_b,_o,data)=>events.push(['upload',data[0]])}},plan,p.i32);
  const program={...p,sections:{},X:{...p.X,view(...args){
    p.view(...args);events.push(['view',read()]);
  }}};
  const stage={api:{paused:false,compute:g},before(){g.frame();},after(){},tick(){},report(){}};
  const element={width:640,height:360,appendChild:n=>n,addEventListener(){}};
  const globals={
    program,stage,TextDecoder,URLSearchParams,performance,console,
    window:{},location:{search:'?manual'},navigator:{language:'en'},
    document:{getElementById:()=>element,createElementNS:()=>({})},
    programBytes:new Promise(()=>{}),devicePixelRatio:1,
    addEventListener(){},requestAnimationFrame(){return 1;}
  };
  const js=webPage(c).split('<script type="module">')[1].split('</script>')[0];
  const control=runInNewContext(js.replace(/^export /gm,'')+`
    prog=program;world=stage;R={alive:true,frame:()=>true,
      readback(prepare){return prepare(()=>this.alive);}};
    density=1;running=true;
    ({frame,wl,step:(a)=>{acc=a*prog.meta.tick;last=0;return loop(0);}})
  `,globals);
  return {p,events,control,stage};
}

test('each interpolated view feeds the mirror and inverse with the exact same f32',async()=>{
  for(const release of [false,true]){
    const c=build(phase,{portable:true,release});
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(c.meta.compute.viewInputs,true);
    const {p,events,control,stage}=await player(c);
    const value=alpha=>Math.fround(.125+Math.fround(alpha/60));
    function expect(alpha,kinds){
      assert.deepEqual(events.splice(0),kinds.map(kind=>[kind,value(alpha)]));
    }
    control.frame(0);
    expect(0,['view','upload','frame']);
    await control.step(.625);
    expect(.625,['view','prepare','upload','frame']);
    await control.step(.625);
    expect(.625,['view','frame']);
    control.frame(.5);
    expect(.5,['view','upload','frame']);
    if(!release){
      assert.equal(await control.wl.pixels(.25),.25*c.meta.tick);
      expect(.25,['view','upload','frame']);
    }
    stage.api.paused=true;
    await control.step(.75);
    expect(0,['view','upload','frame']);
    assert.equal(p.f32[c.meta.compute.live[0].inputs[0].addr/4],.125);
  }
});


test('a manual step during preparation invalidates the view and the worker table',async()=>{
  const {control,p,events}=await player(build(phase,{portable:true}));
  const task=control.step(.375);
  control.wl.step(1);
  await task;
  const second=p.f32[p.meta.state['main.seconds'].addr/4];
  const old=Math.fround(.125+.375/60),next=Math.fround(second+Math.fround(.375/60));
  assert.ok(next>old);
  assert.deepEqual(events,[['view',old],['prepare',old],['view',next],['upload',next],['frame',next]]);
});

test('either an inverse parameter or a storage mirror alone enables early view evaluation',()=>{
  const param=phase.replace('storage gain:[f32;1] from phase','').replace('gain[0]','1.0');
  const mirror=phase.replace('[8,8],phase','[8,8],0.25');
  for(const [text,live] of [[param,true],[mirror,false]]){
    const c=build(text,{portable:true,release:true});
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(c.meta.compute.viewInputs,true);
    assert.equal(!!c.meta.compute.live,live);
    const html=webPage(c);
    assert.ok(html.includes('function evaluateView('));
    assert.ok(!html.includes('/*viewinputs:'));
  }
  const normal=build(phase.replace('uniform phase','state phase').replace('on view(a){phase=seconds+a/60.0}',''));
  assert.equal(normal.meta.compute.viewInputs,undefined);
  assert.ok(!webPage(normal).includes('evaluateView('));
});
