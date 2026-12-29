import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,src,mem,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {compile} from '../src/compile.mjs';
import {ports} from '../runtime/ports.js';
import {createStory} from '../runtime/story.js';
import {mountWorld} from '../runtime/world.js';
import {createLineage} from '../runtime/lineage.js';
import {createSpatial} from '../runtime/spatial.js';
import {explainImpact} from '../src/impact.mjs';
import {dependencies} from '../src/dependency-graph.mjs';
import {editSession} from '../src/edit-session.mjs';

function instance(c){
  const wasm=new WebAssembly.Module(c.wasm);
  const meta=JSON.parse(new TextDecoder().decode(WebAssembly.Module.customSections(wasm,'world.meta')[0]));
  const p=instantiate(c);
  p.init();
  const io=ports({...p,meta});
  return {p,io,meta};
}
const data=`output gain:[i32]=[bass "Low":10,voice "Mid":20]
output flags:[bool]=[active:false,valid:true]
input trim:i32=1
output axis:[vec3]=[north:(0,1,0),east:(1,0,0)]
output power:[f32]=[watts:0.5]
output bounds:[vec4]=[upper:(0,0,1,1)]
output pair:[vec2]=[center:(2,3)]
on tick(dt){
  gain[gain.index.bass]+=trim
  gain[1]-=trim
  flags[0]=!flags[0]
  axis[1]=(2,3,4)
  power[0]+=0.5
}`;
const flat=`output bass:i32=10
output voice:i32=20
output active:bool=false
output valid:bool=true
input trim:i32=1
output north:vec3=(0,1,0)
output east:vec3=(1,0,0)
output watts:f32=0.5
output upper:vec4=(0,0,1,1)
output center:vec2=(2,3)
on tick(dt){bass+=trim;voice-=trim;active=!active;east=(2,3,4);watts+=0.5}`;

test('named outputs share exact scalar and vector ABI, release slots, state bytes and reset',()=>{
  for(const release of [false,true])for(const opt of [false,true]){
    const a=instance(compile(mem,{...src(data),release,opt}));
    const b=instance(compile(mem,{...src(flat),release,opt}));
    const {p,io,meta}=a;
    assert.deepEqual(meta.state,b.meta.state);
    assert.deepEqual(meta.ports,b.meta.ports);
    assert.deepEqual(p.meta.stateRange,b.p.meta.stateRange);
    assert.deepEqual(Object.keys(meta.state),Object.keys(b.meta.state));
    assert.equal(meta.ports[0].key,release?'0':'main.bass');
    assert.equal(io.layout,b.io.layout);
    assert.deepEqual(io.api.schema,b.io.api.schema);
    assert.throws(()=>io.api.write({bass:3}));
    assert.throws(()=>io.api.read('trim'));
    const [from,to]=p.meta.stateRange,bytes=x=>new Uint8Array(x.i32.buffer,from,to-from);
    const initial=bytes(p).slice();
    for(let i=0;i<40;i++){
      for(const v of [a,b]){
        v.io.api.write({trim:i%7-2});
        v.p.tick();v.p.drain();
      }
      assert.deepEqual(io.api.read(),b.io.api.read());
      assert.deepEqual(bytes(p),bytes(b.p));
      assert.equal(io.api.read('voice').voice,p.state('main.voice'));
      assert.equal(io.api.read('active').active,i%2===0);
      const copy=io.api.read('east');
      copy.east[0]=-1;
      assert.deepEqual(io.api.read('east').east,[2,3,4]);
    }
    p.init();
    assert.deepEqual(bytes(p),initial);
  }
});

test('world and story reject incompatible layouts before restore and replay the next step',async t=>{
  // The offline linker normally places these two functions in world.js scope.
  for(const [name,value] of Object.entries({createLineage,createSpatial})){
    assert.equal(Object.hasOwn(globalThis,name),false);
    globalThis[name]=value;
    t.after(()=>{delete globalThis[name];});
  }
  const open=async(text,release)=>{
    const {p,io,meta}=instance(build('universe{}\n'+text,{release}));
    const [from,to]=meta.rewind,mem=new Uint8Array(p.i32.buffer,from,to-from);
    let restores=0;
    const bridge={save:()=>({state:mem.slice()}),validate(s){assert.equal(s.state.length,mem.length);},
      restore(s){restores++;mem.set(s.state);}};
    const story=createStory({controls:{},objects:{},chapters:[{id:'mix',duration:1,nodes:[]}]},{io,bridge});
    const renderer={redraw(){}};
    const world=await mountWorld({...p,meta,inputs:io,story},renderer,{},bridge,false);
    t.after(()=>world.destroy());
    return {p,io,story,api:world.api,restores:()=>restores};
  };
  for(const release of [false,true]){
    const {p,io,story,api}=await open(data,release);
    io.api.write({trim:-7});
    const tick=()=>{p.tick();p.drain();};
    tick();
    const saved=structuredClone(await api.snapshot()),hash=p.hash(),readings=io.api.read();
    assert.deepEqual(saved.story.inputs.values,{trim:-7});
    tick();
    const after=p.hash();
    for(const load of [()=>story.load(saved.story),()=>api.restore(saved)]){
      io.api.write({trim:3});tick();
      load();
      assert.equal(p.hash(),hash);
      assert.deepEqual(io.api.read(),readings);
      tick();
      assert.equal(p.hash(),after);
    }
    const base='output pair:[i32]=[left:1,right:2]';
    const old=await open(base,release),snap=await old.api.snapshot();
    for(const code of ['output pair:[f32]=[left:1.0,right:2.0]',
        'output pair:[i32]=[right:2,left:1]','output pair:[i32]=[left:9,top:6]',
        'output pair:[i32]=[left:9,right:6,top:3]']){
      const other=await open(code,release);
      const otherHash=other.p.hash();
      assert.throws(()=>other.story.load(snap.story),/Incompatible snapshot/);
      assert.throws(()=>other.api.restore(snap),/another world/);
      assert.equal(other.restores(),0);
      assert.equal(other.p.hash(),otherHash);
    }
    const missing=structuredClone(snap.story);
    delete missing.layout;
    assert.throws(()=>old.story.load(missing),/Incompatible snapshot/);
    for(const corrupt of [{...snap,story:missing},{...snap,checkpoint:{...snap,story:missing}}])
      assert.throws(()=>old.api.restore(corrupt),/Incompatible snapshot/);
    assert.equal(old.restores(),0);
  }
});

test('row views connect numeric readings to text, charts, derived geometry and edit tools',()=>{
  const code=`input trim=1
output gains:[i32]=[low:3,mid:5]
on tick(dt){gains[gains.index.low]=trim}
imprint beam[3] from "caption.reading" to "bars.row"
presentation{chapters:[{id:"one",title:"One",nodes:[
  {id:"caption",kind:"text",rich:[{id:"reading",text:"{outputs.low}"}]},
  {id:"bars",kind:"chart",type:"column",rows:[{key:"row",label:"Low",value:"{outputs.low}"}]},
  {id:"second",kind:"text",text:"{outputs.mid}"}
]}]}`;
  const c=build(code),g=dependencies(c.prog,c.diags);
  assert.deepEqual(g.through('trim','main.beam').steps.map(s=>s.to),
    ['main.gains','main.low','presentation.caption.reading','main.beam']);
  assert.equal(g.through('main.low','presentation.bars').found,true);
  assert.equal(g.through('mid','presentation.caption').found,false);
  const i=explainImpact(c.prog,c.diags,'main.mid');
  assert.equal(i.state,'main.gains');
  assert.equal(i.outputRow.index,1);
  assert.equal(i.outputRow.at.line,2);
  const ask=editSession(mem,{...src(code+VIEW),semantic:true});
  for(const selector of ['mid','main.mid',{at:['main.wl',2,28]}]){
    const r=ask({context:selector}).context;
    assert.equal(r.focus[0].name,'main.gains');
    assert.ok(r.sites.some(s=>s.role==='display'),JSON.stringify(r));
    assert.ok(r.sites.some(s=>s.role==='output row'));
  }
  assert.ok(diagnose(code.replace('[i32]=[low:3,mid:5]','[bool]=[low:true,mid:false]')
    .replace('input trim=1','input trim=true')).some(d=>d.code==='E0470'));
});

test('row exports reject unsafe names, ambiguous aliases, implicit copies and invalid ports',()=>{
  const bad=(s,k,files)=>{
    const errors=diagnose(s+VIEW,files);
    const d=errors.find(d=>d.code===k);
    assert.ok(d,JSON.stringify({s,errors}));
    return d;
  };
  for(const head of ['state x=1','input x=1','output x=1','uniform x=1','output b:[bool]=[x:false]']){
    const d=bad(head+'\noutput a:[i32]=[x:2]','E0488');
    assert.equal(d.notes[0].line,1);
    assert.equal(d.line,2);
  }
  for(const id of ['constructor','toString','__proto__','a'])
    bad('output a:[i32]=['+id+':2]','E0488');
  for(const s of ['output a:[i32]=[2]','output a:[i32;1]=[2]',
      'output a:[i32]=["Only":2]','input a:[i32;1]=[2]',
      'struct V{x:i32}\noutput a:[V]=[other:V{x:2}]'])bad(s,'E0232');
  bad('output a:[i32;1]=[x:1,y:2]','E0203');
  bad('use t from "table.wl"','E0232',{'table.wl':'pub output a:[i32]=[x:1]'});
  bad('output a:[i32]=[low:2]\non tick(dt){low=4}','E0206');
  assert.ok(diagnose('output a:[i32]=[x:1]').some(d=>d.code==='E0239'));
});

test('ambiguity with an imported state requires a qualified query and never merges the two bindings',()=>{
  const c=build('use m from "bank.wl"\noutput a:[i32]=[left:2,right:3]\non tick(dt){a[0]=m.left}',
    {},{'bank.wl':'pub state left=4'});
  const graph=dependencies(c.prog,c.diags);
  assert.throws(()=>graph.through('left'),/ambiguous dependency/);
  assert.throws(()=>explainImpact(c.prog,c.diags,'left'),/ambiguous state/);
  assert.ok(graph.through('bank.left','main.left').found);
  assert.equal(explainImpact(c.prog,c.diags,'main.left').state,'main.a');
});
