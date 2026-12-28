import assert from 'node:assert/strict';
import {toolchain,read,base} from './architecture-build.mjs';
import {openPages} from './scatter-beam.mjs';
import {replay} from './beam-cost.mjs';
import {pathToFileURL} from 'node:url';

export const controls={breakwater:['KeyF','KeyW','KeyB','KeyL'],lattice:['KeyC','KeyG','KeyP','KeyF'],
  orbits:['KeyP','KeyB','KeyC','KeyD'],veil:['Digit1','Digit2','ArrowRight','ArrowLeft'],
  lantern:['KeyS','KeyB','ArrowLeft','ArrowRight']};
export const names=Object.keys(controls);
export const file=name=>'examples/'+name+'/main.wl';
const width=1280,height=720;
const corpus=read('compiled').records;
export async function render(dir){
  const engine=await toolchain(dir),works={};
  for(const name of names){
    const {page,info}=engine.build(file(name));
    assert.deepEqual(info,corpus[file(name)].debug);
    const keys=controls[name];
    await openPages(width,{work:page},async open=>{
      works[name]=await open('work',async p=>{
        const rows=[];
        for(let frame=0;frame<24;frame++){
          const which=frame%6;
          const code=which===2||which===4?keys[Math.floor(frame/6)]:null;
          if(code){await p.key(code,true);await p.key(code,false);}
          const shot=await p.ev('('+replay+')(1,'+width+','+height+')',60000);
          const {ticks,state,faces,scale,adapter,bytes,wasm}=await p.ev(`(()=>{
            const m=wl.world.metrics();
            return {ticks:m.ticks,state:wl.hash(),faces:wl.world.cinema.stats.rayTriangles,
              scale:wl.renderScale,adapter:m.adapter,bytes:m.gpuKnownBytes,wasm:m.wasmBytes};
          })()`);
          assert.ok(!adapter.fallback&&bytes>0&&wasm>0&&faces>0&&scale===1);
          assert.equal(ticks,frame+1);
          rows.push({code,ticks,state,faces,bytes,wasm,...shot});
        }
        return {page:info.page,rows,adapter:await p.ev('wl.world.metrics().adapter'),browser:await p.ev('navigator.userAgent')};
      });
    });
    console.error(name,new Set(works[name].rows.map(r=>r.hdr)).size);
  }
  return {base,width,height,works};
}
export function audit(data){
  assert.deepEqual([data.base,data.width,data.height,Object.keys(data.works)],[base,width,height,names]);
  for(const name of names){
    const {page,rows,adapter,browser}=data.works[name];
    assert.equal(page,corpus[file(name)].debug.page);
    assert.equal(rows.length,24);
    assert.deepEqual([adapter,browser],[data.works.breakwater.adapter,data.works.breakwater.browser]);
    assert.equal(adapter.fallback,false);
    assert.deepEqual(rows.map(r=>r.code).filter(Boolean),controls[name].flatMap(k=>[k,k]));
    for(const [i,r] of rows.entries()){
      assert.equal(r.ticks,i+1);assert.ok(r.faces>0&&r.wasm>0&&r.bytes>0);
      for(const k of ['hdr','rgba'])assert.match(r[k],/^[a-f0-9]{64}$/);
    }
    for(const k of ['state','hdr','rgba'])assert.ok(new Set(rows.map(r=>r[k])).size>=8,name+' '+k);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,dir]=process.argv.slice(2);
  if(mode==='record'){
    const data=await render(dir);
    console.log(JSON.stringify(data,null,2));
    audit(data);
  }else{
    const previous=read('previous'),current=mode==='live'?await render():read('current');
    audit(previous);audit(current);assert.deepEqual(current,previous);
    console.log(JSON.stringify({base,works:names,matched:names.length*24,width,height}));
  }
}
