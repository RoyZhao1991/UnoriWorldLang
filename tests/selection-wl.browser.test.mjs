import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';

function scenario(number,name,check){
  const id='09.0'+number;
  test(id+' '+name,async t=>{
    const c=compile(join(ROOT,'acceptance','09',id+'.wl'),{portable:true});
    const dir=mkdtempSync(join(tmpdir(),'wl-selection-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const file=join(dir,id+'.html');
    writeFileSync(file,webPage(c));
    const browser=await launch({width:320,height:320,developer:false});
    t.after(()=>browser.close());
    const p=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x320');
    await p.ready(30000);
    async function step(values={},ticks=1){
      return p.ev(`(async()=>{wl.io.write(${JSON.stringify(values)});await wl.step(${ticks});return wl.io.read()})()`);
    }
    await check(p,step);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
    assert.deepEqual(p.errors(),[]);
  });
}

scenario(1,'million-instance exact triangle rays, barycentric coordinates and miss without readback',async(p,step)=>{
  const read=async()=>p.ev('wl.world.compute.stats.downloaded');
  const index=(x,y)=>(y+512)*1024+x+512;
  for(const [x,y] of [[0,0],[-512,-512],[511,511],[131,-218]]){
    const {hit}=await step({cursor:[x/512,y/512]});
    assert.equal(hit[0],index(x,y));
    assert.ok(Math.abs(hit[1]-Math.hypot(x,y,512))<.002);
    assert.ok(Math.abs(hit[2]-.25)<.0005&&Math.abs(hit[3]-.5)<.0005);
  }
  assert.equal(await read(),4*16);
  const key=(await step({active:false,cursor:[.9,0]})).hit[0];
  assert.equal(key,index(131,-218));
  assert.equal(await read(),4*16);
  // Inside the triangle's bounding box, but outside the actual triangle.
  assert.equal((await step({active:true,cursor:[.4/512,.4/512]})).hit[0],-1);
  assert.equal((await step({cursor:[2,0]})).hit[0],-1);
  await p.pixels();
});

scenario(2,'identities, categories, motion and generation reach WL state',async(p,step)=>{
  for(const [x,id,kind] of [[-.4,101,0],[0,8231,1],[.4,305,2]]){
    const {selected:s}=await step({cursor:[x,0],autoMove:false});
    assert.deepEqual([s[0],s[2],s[3]],[id,3,kind]);
    assert.ok(Math.abs(s[1]-(kind===2?3.72:4))<1e-5);
  }
  const lit=await p.pixels();
  assert.equal((await step({shift:.8})).selected[0],-1);
  assert.ok(diff(lit,await p.pixels()).meanAbs>1);
  const r=(await step({cursor:[.4,.2],epoch:12})).selected;
  assert.deepEqual([r[0],r[2]],[305,12]);
});

scenario(3,'packed rectangle, lasso and condition masks agree with a separate CPU predicate',async(p,step)=>{
  const queries=[
    [{},(x,y)=>Math.max(Math.abs(x),Math.abs(y))<=.5],
    [{cornerA:[1,1],cornerB:[-1,-1],required:5,low:61,high:148},(x,y,i)=>(i&5)===5&&(i>>8)>=61&&(i>>8)<=148],
    [{lasso:true,required:0,low:0,high:255},(x,y)=>x>=Math.abs(y)-.5&&x<.5-Math.abs(y)],
    [{lasso:false,required:8},()=>false],
  ];
  for(const [inputs,contains] of queries){
    const expected=[];
    for(let i=0;i<65536;i++)if(contains(((i%256)-127.5)/128,((i>>8)-127.5)/128,i))expected.push(i);
    const out=await step(inputs);
    assert.equal(out.total,expected.length);
    assert.equal(out.first,expected[0]??-1);
    const mask=await p.ev('wl.state("09.03.mask")');
    const actual=[];
    for(let i=0;i<65536;i++)if(mask[i>>5]&(1<<(i%32)))actual.push(i);
    assert.deepEqual(actual,expected);
  }
  assert.equal(await p.ev('wl.world.compute.stats.downloaded'),4*(8192+8));
  await p.pixels();
});

scenario(4,'opacity, occluders, ray bending, flags and through selection',async(p,step)=>{
  assert.deepEqual((await step()).ids,[0,3,2,-1]);
  const hits=await p.ev('wl.state("09.04.picked")');
  // Refraction at Z = 3. Inside the second medium X advances by tan(theta2).
  const sine=.25/Math.hypot(.25,1)/1.5;
  const x=.25+sine/Math.sqrt(1-sine*sine);
  assert.ok(Math.abs(hits[7]-x)<1e-6);
  assert.ok(hits[1]<hits[5]&&hits[5]<hits[9]);
  assert.deepEqual((await step({through:true})).ids,[0,3,2,1]);
  assert.deepEqual((await step({through:false,cutoff:.5})).ids,[3,2,-1,-1]);
  assert.deepEqual((await step({ior:1})).ids,[2,-1,-1,-1]);
  // Filtering a fully opaque occluder out of the result does not erase it.
  assert.deepEqual((await step({layers:2})).ids,[-1,-1,-1,-1]);
  assert.deepEqual((await step({through:true})).ids,[1,-1,-1,-1]);
  assert.deepEqual((await step({cursor:[1,1]})).ids,[-1,-1,-1,-1]);
  await p.pixels();
});

scenario(5,'GPU tracking survives movement and snapshots but rejects a recycled generation',async(p,step)=>{
  const a=await step();
  assert.deepEqual(a.tracked,[36,0,1,1]);
  assert.equal(a.anchor[3],1);
  const image=await p.pixels();
  await p.ev('wl.world.snapshot().then(s=>{window.saved=s})');
  const moved=await step({},30);
  assert.equal(moved.tracked[0],36);
  assert.ok(moved.anchor[0]>a.anchor[0]+.1);
  const changed=await p.pixels();
  assert.ok(diff(image,changed).meanAbs>.1);
  const old=await step({epoch:2});
  assert.equal(old.tracked[0],-1);
  assert.deepEqual(old.anchor,[0,0,0,0]);
  assert.equal((await step({epoch:1})).tracked[0],-1);
  assert.deepEqual((await step({reselect:true,slot:9,epoch:2})).tracked,[9,0,2,1]);
  await p.ev('wl.world.restore(saved);true');
  const replay=await step({},30);
  assert.deepEqual(replay,moved);
  assert.ok(diff(changed,await p.pixels()).meanAbs<.01);
});
