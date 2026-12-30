import {readFileSync} from 'node:fs';
import {buildIdentity} from '../../../src/build-identity.mjs';
import {ports} from '../../../runtime/ports.js';
import {createStory} from '../../../runtime/story.js';

// Link the same whole runtime modules as the offline loader. No replacements,
// generated global bindings or browser shims. No compute or particles here.
const runtime=new URL('../../../runtime/',import.meta.url);
const linked=['lineage.js','spatial.js','world.js'].map(name=>readFileSync(new URL(name,runtime),'utf8')).join('\n');
const {mountWorld}=await import('data:text/javascript;base64,'+Buffer.from(linked).toString('base64'));

export async function mountFixture(t,c,{mod=new WebAssembly.Module(c.wasm),withStory=false,
    identity=buildIdentity(c.wasm,c.inversePrograms),legacy=false}={}){
  const meta=JSON.parse(new TextDecoder().decode(WebAssembly.Module.customSections(mod,'world.meta')[0]));
  const {exports:X}=new WebAssembly.Instance(mod);
  const {buffer}=X.memory;
  const i32=new Int32Array(buffer),f32=new Float32Array(buffer);
  const prog={mod,X,meta,i32,f32,mem:X.memory};
  if(!legacy)prog.buildIdentity=identity;
  X.init();
  if(meta.ports)prog.inputs=ports(prog);
  const [from,to]=meta.rewind,mem=new Uint8Array(buffer,from,to-from);
  let restores=0;
  const bridge={save:()=>({state:mem.slice(),queue:[],clock:0,acc:0}),validate(s){
    if(!(s?.state instanceof Uint8Array)||s.state.length!==mem.length||!Array.isArray(s.queue)||
        !Number.isFinite(s.clock)||!Number.isFinite(s.acc))throw Error('Invalid CPU snapshot');
  },restore:s=>{restores++;mem.set(s.state);},resetTime(){}};
  if(withStory){
    prog.story=createStory({controls:{},objects:{},chapters:[{id:'one',duration:1,nodes:[]}]},{io:prog.inputs,bridge,buildIdentity:prog.buildIdentity});
    t.after(()=>prog.story.destroy());
  }
  let world;
  async function remount(){
    world?.destroy();world=await mountWorld(prog,{redraw(){}},null,bridge,false);
  }
  await remount();t.after(()=>world.destroy());
  const tick=()=>{X.tick();world.tick();return prog.inputs?.api.read().value;};
  return {prog,meta,tick,remount,mem,compiled:c.meta,restores:()=>restores,get pending(){return world.pending;},get api(){return world.api;}};
}
