import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {build} from './util.mjs';

const source=`
storage sensor:[vec2;299]
storage field:[vec4;299]
storage result:[vec4;299]
storage levels:[vec4;299]
storage response:[vec2;299]
compute basis(i) frame -> field {
  let p=sensor[i]
  let a=atan2(p.y,p.x)
  return vec4(p,a,sin(a))
}
compute shade(i) frame -> result {
  let q=field[i].yx
  return vec4(atan2(q.x,q.y),sin(atan2(q.x,q.y)),atan2(q.y,q.x),sin(field[i].z))
}
compute envelope(i) frame -> levels {
  let p=sensor[i]
  return vec4(p,sqrt(max(abs(p.x),abs(p.y))),cos(sin(p.y)))
}
compute respond(i) frame -> response {
  let q=levels[i].yx
  return vec2(sqrt(max(abs(q.y),abs(q.x))),cos(sin(q.x)))
}
`;

// Run on the page. Keep the reference independent of the compiled shaders
// and compare the full storage bit patterns between the two builds below.
async function exercise(){
  const g=wl.world.compute,trace=[],expected=new Float32Array(598);
  const words=a=>new Uint32Array(a.buffer,a.byteOffset,a.length);
  const batch=k=>Float32Array.from(expected,(_,i)=>(((i*83+k*391)%601)-300.5)/128);
  function write(i,data){
    expected.set(data,2*i);
    g.write('sensor',data,i);
  }
  async function frame(label){
    const before=g.stats.dispatches;
    g.frame(.125);
    const calls=g.stats.dispatches-before;
    const data=await Promise.all(['sensor','field','result','levels','response'].map(key=>g.read(key)));
    const [input,polar,color,levels,output]=data;
    if(words(input).some((w,i)=>w!==words(expected)[i]))throw Error('input mismatch '+label);
    function near(a,b,i){
      if(!(Math.abs(a-b)<2e-5))throw Error(label+' row '+i+': '+a+' vs '+b);
    }
    for(let i=0;i<299;i++){
      const j=i*2,k=i*4,x=expected[j],y=expected[j+1];
      const a=Math.atan2(y,x),r=Math.sqrt(Math.max(Math.abs(x),Math.abs(y)));
      for(const row of [polar,levels]){
        near(row[k],x,i);near(row[k+1],y,i);
      }
      near(polar[k+2],a,i);near(polar[k+3],Math.sin(a),i);
      near(color[k],a,i);near(color[k+1],Math.sin(a),i);
      near(color[k+2],Math.atan2(x,y),i);near(color[k+3],Math.sin(polar[k+2]),i);
      near(levels[k+2],r,i);near(levels[k+3],Math.cos(Math.sin(y)),i);
      near(output[j],r,i);near(output[j+1],Math.cos(Math.sin(y)),i);
    }
    trace.push({label,calls,values:data.map(row=>[...words(row)])});
  }
  const initial=batch(0);
  // Both the matched root and the reversed-argument counterexample
  // encounter a negative zero as the second operand.
  initial.set([1,0,1,-0,0,1,-0,1]);
  write(0,initial);await frame('initial');
  const saved=await g.snapshot();
  await frame('held');
  write(144,[.75,-.25]);await frame('middle');
  write(63,[1,-0,1,0]);await frame('boundary');
  write(298,[-2.25,-1.375]);await frame('tail');
  for(let i=1;i<=3;i++){write(0,batch(i));await frame('refresh '+i);}
  expected.set(initial);g.restore(saved);await frame('restore');
  if(wl.trap||wl.lost||wl.renderer?.errors.length)throw Error('WebGPU failure');
  return trace;
}

test('ordered and nested scalar projections agree bitwise with independent jobs',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-frame-tree-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:320,height:180,developer:false});
  t.after(()=>browser.close());
  const runs=[];
  for(const frameShare of [false,true]){
    const c=build(source,{portable:true,release:true,frameShare});
    for(const i of [0,2])assert.equal(!!c.meta.frameRanges?.[i]?.joined,frameShare);
    const path=join(dir,'tree-'+frameShare+'.html');
    writeFileSync(path,webPage(c));
    const page=await browser.page('about:blank');
    try{
      await page.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&size=320x180'});
      await page.ready();
      const trace=await page.ev('('+exercise+')()',60000);
      assert.deepEqual(page.errors(),[]);
      assert.equal(trace.length,9);
      for(const {label,calls} of trace)assert.equal(calls,label==='held'?0:frameShare?2:4,label);
      assert.deepEqual(trace.at(-1).values,trace[0].values);
      runs.push(trace.map(({label,values})=>({label,values})));
    }finally{await page.close();}
  }
  assert.deepEqual(runs[1],runs[0]);
});

test('scalar and vector vertical-axis angles follow the WorldLang zero convention',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-angle-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const code=build(`
storage axes:[vec4;4]
storage angles:[vec4;4]
compute polar(i) frame -> angles {
  let v=axes[i]
  let a=atan2(v.xy,v.zw)
  return vec4(a,atan2(v.x,v.z),atan2(v.y,v.w))
}`,{portable:true,release:true});
  const path=join(dir,'angles.html');
  writeFileSync(path,webPage(code));
  const b=await launch({width:320,height:180,developer:false});
  t.after(()=>b.close());
  const p=await b.page(pathToFileURL(path).href+'?manual=1&size=320x180');
  await p.ready();
  const values=await p.ev(`(async()=>{
    const g=wl.world.compute;
    g.write('axes',new Float32Array([1,-1,-0,-0,1,-1,0,0,0,0,-0,0,-2,3,-0,0]));
    g.frame(.125);
    return [...await g.read('angles')];
  })()`);
  const half=Math.fround(Math.PI/2);
  assert.deepEqual(values.map(x=>x===0?0:x),[half,-half,half,-half,half,-half,half,-half,0,0,0,0,-half,half,-half,half]);
  assert.deepEqual(p.errors(),[]);
});
