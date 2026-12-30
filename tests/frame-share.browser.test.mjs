import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {build} from './util.mjs';

const storage=`
storage sensor:[f32;299]
storage field:[vec2;299]
storage result:[vec4;299]
`;
const cases=[
  {op:'sin',lane:0,source:storage+`
    compute basis(i) frame -> field {let x=sensor[i];return vec2(x,sin(x))}
    compute shade(i) frame -> result {let q=field[i];return vec4(q,sin(q.x),sin(q.y))}
  `},
  {op:'cos',lane:1,source:storage+`
    compute basis(i) frame -> field {let x=sensor[i];return vec2(cos(x),x)}
    compute shade(i) frame -> result {let q=field[i];return vec4(q,cos(q.y),cos(q.x))}
  `}
];

// Run in the generated page. Capture the work actually encoded by this device
// independently of the runtime counter. Never change browser prototypes.
function tapDevice(){
  const gpu=navigator.gpu,request=gpu.requestAdapter.bind(gpu);
  gpu.requestAdapter=async(...args)=>{
    const a=await request(...args),make=a.requestDevice.bind(a);
    a.requestDevice=async(...params)=>window.testDevice=await make(...params);
    return a;
  };
}
async function exercise(){
  const g=wl.world.compute,device=window.testDevice;
  const original=Object.getOwnPropertyDescriptor(device,'createCommandEncoder');
  const encode=device.createCommandEncoder.bind(device);
  let groups;
  device.createCommandEncoder=(...args)=>{
    const encoder=encode(...args),begin=encoder.beginComputePass.bind(encoder);
    encoder.beginComputePass=(...args)=>{
      const pass=begin(...args),dispatch=pass.dispatchWorkgroups.bind(pass);
      pass.dispatchWorkgroups=(...args)=>{
        groups?.push(args[0]);
        return dispatch(...args);
      };
      return pass;
    };
    return encoder;
  };
  const trace=[],input=new Float32Array(299);
  function write(start,values){
    input.set(values,start);
    g.write('sensor',values,start);
  }
  async function frame(label){
    const prior=g.stats.dispatches;
    groups=[];
    g.frame(.125);
    const row={label,groups};
    groups=null;
    if(g.stats.dispatches-prior!==row.groups.length)throw Error('dispatch count '+label);
    for(const name of ['sensor','field','result']){
      const data=await g.read(name);
      row[name]=[...new Uint32Array(data.buffer,data.byteOffset,data.length)];
    }
    if(new Uint32Array(input.buffer).some((word,i)=>word!==row.sensor[i]))
      throw Error('input mismatch '+label);
    trace.push(row);
  }
  try{
    const initial=Float32Array.from(input,(_,i)=>(i-149)/128);
    initial[0]=0;initial[1]=-0;
    write(0,initial);
    await frame('initial');
    await frame('held');
    const saved=await g.snapshot();
    write(144,[.75]);await frame('middle');
    write(63,[-0,0]);await frame('crossing');
    write(93,[-.625]);write(201,[.25]);await frame('separated');
    write(298,[-1.375]);await frame('tail');
    for(let k=0;k<3;k++){
      write(0,Float32Array.from(input,(_,i)=>((i*13+17*k)%299-149)/128));
      await frame('full'+k);
    }
    g.restore(saved);input.set(initial);
    await frame('restore');
    await frame('held again');
    write(0,[-0,0]);await frame('signed zeros');
    for(const i of [65,162,239]){
      write(i,[-i/256]);await frame('local'+i);
    }
    if(wl.trap||wl.lost||wl.renderer?.errors.length)throw Error('WebGPU failure');
    return trace;
  }finally{
    if(original)Object.defineProperty(device,'createCommandEncoder',original);
    else delete device.createCommandEncoder;
  }
}

function check(trace,op,lane,shared){
  assert.equal(trace.length,15);
  const values=[];
  for(const {groups,...row} of trace){
    const {label,sensor,field,result}=row;
    assert.equal(groups.length,label.startsWith('held')?0:shared?1:2,label);
    if(groups.length)assert.ok(groups.every(n=>n===groups[0]&&n>=1&&n<=5),label);
    if(['initial','restore','tail'].includes(label)||label.startsWith('full'))assert.equal(groups[0],5,label);
    if(label==='signed zeros')assert.equal(groups[0],1);
    assert.deepEqual([sensor.length,field.length,result.length],[299,598,1196]);
    const floats=new Float32Array(Uint32Array.from(result).buffer);
    for(let i=0;i<299;i++){
      const p=2*i,r=4*i;
      assert.equal(field[p+lane],sensor[i]);
      assert.equal(result[r],field[p]);
      assert.equal(result[r+1],field[p+1]);
      assert.equal(result[r+2],field[p+1-lane]);
      // The other projection is a distinct argument, including when the
      // first projection was eligible for reuse. Check it independently.
      const y=Math[op](floats[r+lane]);
      assert.ok(Math.abs(floats[r+2]-y)<2e-6);
      assert.ok(Math.abs(floats[r+3]-Math[op](floats[r+1-lane]))<2e-6);
    }
    values.push(row);
  }
  assert.deepEqual(values[0].sensor.slice(0,2),[0,0x80000000]);
  assert.deepEqual(values[11].sensor.slice(0,2),[0x80000000,0]);
  for(const k of ['sensor','field','result'])assert.deepEqual(values[9][k],values[0][k]);
  return values;
}

test('independent and shared frame jobs agree bitwise across projections, partial writes and restore',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-frame-share-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:320,height:180,developer:false});
  t.after(()=>browser.close());
  for(const {source,op,lane} of cases)for(const release of [false,true]){
    const runs=[];
    for(const frameShare of [false,true]){
      const c=build(source,{portable:true,release,frameShare});
      assert.equal(!!c.meta.frameRanges?.[0]?.joined,frameShare);
      const path=join(dir,[op,release,frameShare].join('-')+'.html');
      writeFileSync(path,webPage(c));
      const page=await browser.page('about:blank');
      try{
        await page.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+tapDevice+')()'});
        await page.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&size=320x180'});
        await page.ready();
        const trace=await page.ev('('+exercise+')()',60000);
        assert.deepEqual(page.errors(),[]);
        runs.push({values:check(trace,op,lane,frameShare),groups:trace.map(row=>row.groups)});
      }finally{await page.close();}
    }
    const [separate,shared]=runs;
    assert.deepEqual(shared.values,separate.values);
    assert.deepEqual(shared.groups,separate.groups.map(g=>g.slice(0,1)));
    t.diagnostic(op+' release='+release+' dispatches '+separate.groups.flat().length+' -> '+
      shared.groups.flat().length+' in '+shared.values.length+' frames');
  }
});

const law=(formula,seed)=>`
storage observation:[f32;173]
storage solved:[vec4;173]
storage stateCode:[i32;173]
@equation fn calibrate(x:f32,observed:f32)->f32{return ${formula}-observed}
compute invert(i) frame -> solved {
  let x=observation[i]
  let a=calibrate_solve(${seed},0.000001,x)
  let b=calibrate_solve(x,0.000001,x)
  return vec4(a.point,f32(a.status),b.point,f32(b.status))
}
compute classify(i) frame -> stateCode {
  let r=solved[i]
  return i32(r.y)*16+i32(r.w)
}
`;

test('constant, dynamic and singular starting points keep the same solver status and f32 values',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-initial-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:320,height:180,developer:false});
  t.after(()=>browser.close());
  async function run(){
    const g=wl.world.compute,trace=[];
    for(const step of [0,1,2]){
      const start=step===1?70:0;
      g.write('observation',Float32Array.from({length:start?80:173},(_,i)=>.75+((i+3*step)%61)/128),start);
      g.frame(.125);
      const result=await g.read('solved');
      trace.push([[...new Uint32Array(result.buffer,result.byteOffset,result.length)],[...await g.read('stateCode')]]);
    }
    return trace;
  }
  for(const [i,[eq,seed]] of [['x+log(x)','1.0'],['sin(x)+1.0/x','0.0'],['x+0.1*sin(x)','0.0']].entries()){
    let reference;
    for(const seedStep of [false,true]){
      const c=build(law(eq,seed),{portable:true,frameShare:true,seedStep});
      assert.equal(!!c.meta.frameRanges[0].joined,seedStep);
      const path=join(dir,i+'-'+seedStep+'.html');
      writeFileSync(path,webPage(c));
      const page=await browser.page(pathToFileURL(path).href+'?manual=1&size=320x180');
      try{
        await page.ready();
        const actual=await page.ev('('+run+')()');
        assert.deepEqual(page.errors(),[]);
        reference??=actual;
        assert.deepEqual(actual,reference);
      }finally{await page.close();}
    }
  }
});
