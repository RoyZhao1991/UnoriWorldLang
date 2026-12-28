import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {controls,capture} from '../orbit-peer/build.mjs';
import {digest} from '../scatter-beam.mjs';
import {drive} from '../equation-orbit/babylon-drive.mjs';
import {bind,build,session,compileMs,sequence,version} from './build.mjs';

const engines=['world','three'];
export function checkSetup(id,{device,features,boot}){
  assert.ok(boot>0&&Number.isFinite(boot));
  assert.equal(device.isFallbackAdapter,false);
  assert.equal(device.format,'bgra8unorm');
  assert.ok(device.packed&&features.enabled.includes('rg11b10ufloat-renderable'));
  assert.equal(features.interval,id==='world'?64:null);
  assert.equal(features.revision,id==='three'?'180':null);
  assert.equal(features.timing,id==='three'?false:null);
}

export function checkMotion(state){
  const [phase,,k,,,,angle,slope,residual,status,steps]=state;
  assert.equal(state.length,11);
  assert.deepEqual(state.slice(6),JSON.parse(JSON.stringify(drive(phase,k))));
  assert.equal(status,0);
  assert.ok(Math.abs(residual)<=5.01e-7&&Number.isInteger(steps)&&steps<=8);
  // Independent bracket, with no reuse of the derivative or initial point.
  const turns=phase/Math.PI,load=turns-2*Math.floor((turns+1)/2);
  let low=-1,high=1;
  for(let i=0;i<58;i++){
    const mid=(low+high)*.5;
    if(mid+k*mid**3<(1+k)*load)low=mid;else high=mid;
  }
  const x=(low+high)*.5;
  assert.ok(Math.abs(phase+Math.PI*(x-load)-angle)<4e-6&&Math.abs(1+3*k*x*x-slope)<5e-6);
  return state.slice(0,6);
}
function expectedPasses(w){
  const image=(format,n)=>[format,w,w*9/16,n];
  return [
    {targets:[[image('rg11b10ufloat',4),image('rg11b10ufloat',1)]],draws:[[3,1]]},
    {targets:[[image('bgra8unorm',1),null]],draws:[[3,1]]}
  ];
}

function validate(data,w,info){
  assert.deepEqual(data.info,info);
  assert.deepEqual(data.keys,sequence);
  assert.equal(data.width,w);assert.equal(data.version,version);
  const {world,three}=data;
  assert.deepEqual(world.device,three.device);
  assert.deepEqual([world.device.width,world.device.height],[w,w*9/16]);
  for(const id of engines){
    const v=data[id];
    checkSetup(id,v);
    assert.ok(v.bytes.complete&&v.bytes.liveBytes>=w*w*9/16*20);
    assert.ok(v.bytes.formats.rg11b10ufloat>=2);
    assert.equal(v.samples,4);
    assert.deepEqual(v.errors,[]);
    assert.equal(v.frames.length,sequence.length);
    assert.equal(v.checkedPasses,v.frames.length);
    assert.deepEqual(v.passes,expectedPasses(w));
  }
  const tick=controls();
  for(const [i,frame] of world.frames.entries()){
    assert.deepEqual(checkMotion(frame.state),tick(sequence[i]));
    for(const key of ['hdr','rgba'])assert.match(frame[key],/^[0-9a-f]{64}$/);
    assert.equal(frame.hdrFormat,'rg11b10ufloat');
    assert.equal(frame.canvasFormat,world.device.format);
    assert.equal(frame.coverage,w*w*9/16);
    assert.ok(frame.peak>1&&Number.isFinite(frame.peak));
    assert.deepEqual(three.frames[i],frame,'frame '+(i+1));
  }
  const unique=new Set(world.frames.map(f=>f.hdr)).size;
  assert.ok(unique>=12);
  return {data,summary:{w,frames:sequence.length,unique,peak:Math.max(...world.frames.map(f=>f.peak)),
    world:world.bytes.liveBytes,three:three.bytes.liveBytes,full:digest(JSON.stringify(world.frames))}};
}

export async function quality(folder,w,record){
  assert.ok([320,1920,3840].includes(w));
  const file=join(folder,'quality-'+w+'.json'),{pages,info}=build(w,true);
  if(!record)return validate(JSON.parse(readFileSync(file)),w,info);
  mkdirSync(folder,{recursive:true});
  assert.ok(!existsSync(file));
  const data={width:w,utc:new Date().toISOString(),version,info,compileMs,keys:sequence};
  await session(w,pages,async open=>{
    for(const id of engines)await open(id,async(p,start)=>{
      const setup=await bind(id,p,w,start);
      checkSetup(id,setup);
      const bytes=await p.ev('orbitBytes()'),samples=await p.ev('orbitSamples');
      await p.ev('orbitPasses();true');
      const frames=[];
      let passes,checkedPasses=0;
      for(const k of sequence){
        const frame=await capture(p,w,k);
        const work=await p.ev('orbitPasses()');
        assert.deepEqual(work,expectedPasses(w));
        passes??=work;checkedPasses++;
        if(id==='three')assert.deepEqual(frame,data.world.frames[frames.length],'Mismatch on tick '+(frames.length+1));
        frames.push(frame);
      }
      const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
      data[id]={...setup,bytes,samples,frames,errors,passes,checkedPasses};
    });
  });
  const gate=validate(data,w,info);
  writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  return gate;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode,folder,...sizes]=process.argv.slice(2);
  assert.ok(['verify','audit'].includes(mode)&&folder);
  for(const w of sizes.length?sizes.map(Number):[1920,3840]){
    console.log(JSON.stringify((await quality(folder,w,mode==='verify')).summary));
  }
}
