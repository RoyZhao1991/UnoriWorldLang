import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {pngFixture} from './png-fixture.mjs';

const file=new URL('../acceptance/07/texture-reflection.wl',import.meta.url);
const original=readFileSync(file,'utf8');
const decode=x=>x<11?x/3294.6:((x/255+.055)/1.055)**2.4;
const frame=async(p,patch={})=>{
  await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
  return p.pixels();
};
const rgb=(a,x=160,y=90)=>[0,1,2].map(i=>decode(a[(y*320+x)*4+i]));
test('07.03 off-camera WL paint stays live, follows the reflected UVs and skips hidden or unchanged uploads',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const check=async(patch,swap,gain=1,shift=0)=>{
      const a=await frame(p,patch);
      let max=0,n=0;
      for(let y=69;y<111;y++)for(let x=124;x<196;x++){
        const left=shift<6.996*(x-159.5)/180;
        const color=patch.hide?[0,0,0]:left&&y<90?[0,1,0]:left===swap?[0,0,.72]:[1,0,0];
        const actual=rgb(a,x,y);
        for(let k=0;k<3;k++){max=Math.max(max,Math.abs(actual[k]-gain*color[k]));n++;}
      }
      const stats=await p.ev('({...wl.textures.stats.Chart,draws:wl.stats().views[0].instances,builds:wl.world.cinema.stats.rayBuilds})');
      t.diagnostic(JSON.stringify({patch,max,n,uploads:stats.uploads,builds:stats.builds}));
      assert.equal(stats.draws,1);assert.equal(stats.secondary,!patch.hide);
      assert.ok(max<.012);return stats;
    };
    const a=await check({},false);assert.equal(a.uploads,1);
    assert.equal((await check({gain:.4},false,.4)).uploads,1);
    const b=await check({swap:true,gain:1},true);
    assert.equal(b.uploads,2);assert.equal(a.builds,b.builds);
    assert.equal((await check({shift:.12},true,1,.12)).uploads,2);
    assert.equal((await check({hide:true,swap:false},false)).uploads,2);
    assert.equal((await check({hide:false,shift:0},false)).uploads,3);
  });
});
test('07.03 a transformed UV spanning multiple texels uses the mip chain in a reflected surface',async t=>{
  const run=await harness(t);
  for(const filter of ['nearest','mipmap']){
    const source=original.replace(/texture Chart[^]*?fn chartColor/, `texture Chart[32,32] ${filter} repeat {
      rect(vec2(0.0),vec2(32.0),vec4(0.0,0.0,0.0,1.0),0.0)
      for i in 0..16 {rect(vec2(f32(i)*2.0,0.0),vec2(1.0,32.0),vec4(1.0),0.0)}
    }
    fn chartColor`).replace('Chart,uv','Chart,uv*12.0');
    await run({source},async p=>{
      const a=await frame(p),v=[];
      for(let x=124;x<196;x++)v.push(rgb(a,x)[0]);
      const min=Math.min(...v),max=Math.max(...v);
      t.diagnostic(JSON.stringify({filter,min,max}));
      if(filter==='nearest')assert.ok(min<.01&&max>.99);
      else assert.ok(min>.47&&max<.53);
    });
  }
});
test('07.03 offline reflection works with a renamed texture helper',async t=>{
  const run=await harness(t);
  await run(file,async p=>assert.ok(await p.ev('!wl.prog && document.getElementById("trap").hidden')),true);
});
test('07.03 an off-camera PBR set preserves color space, packed channels and UV-dependent tangent handedness',async t=>{
  const run=await harness(t);
  const dir=mkdtempSync(join(tmpdir(),'wl-hit-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const [name,rgb] of Object.entries({base:[115,41,170],normal:[192,192,217],mask:[11,153,222]}))
    writeFileSync(join(dir,name+'.png'),pngFixture(1,1,3,8,[0,...rgb]));
  const source=original.replace(/texture Chart[^]*?material Paint/, `texture Atlas from "base.png" normal_gl "normal.png" orm "mask.png"
    input mode:i32=0
    uniform choice:i32=0
    material Paint`).replace('exposure=gain','exposure=gain\n  choice=mode').replace('1.0,0.72,1.0','1.0,1.0,1.0')
    .replace(/let color=chartColor[^\n]*/,`var uv=f.uv
    if choice==3 {uv=vec2(-f.uv.x,f.uv.y)}
    let m=sample_pbr(Atlas,f,uv,1.0)
    var color=vec3(0.5)+0.5*m.normal
    if choice==1 {color=m.albedo}
    if choice==2 {color=vec3(m.ao,m.rough,m.metal)}`);
  const path=join(dir,'main.wl');writeFileSync(path,source);
  await run(pathToFileURL(path),async p=>{
    const samples=[];
    for(const mode of [0,1,2,3])samples.push(rgb(await frame(p,{mode})));
    t.diagnostic(JSON.stringify(samples));
    const [n,base,mask,rev]=samples;
    base.forEach((v,i)=>assert.ok(Math.abs(v-decode([115,41,170][i]))<.012));
    mask.forEach((v,i)=>assert.ok(Math.abs(v-[11,153,222][i]/255)<.012));
    assert.ok(n[0]<.28&&rev[0]>.72&&Math.abs(n[0]+rev[0]-1)<.012);
    assert.ok(Math.abs(n[1]-rev[1])<.012&&Math.abs(n[2]-rev[2])<.012);
    assert.ok(n[2]<.18);
  });
});

test('07.03 the reflected WL footprint has the correct world scale, orientation and span',async t=>{
  const run=await harness(t);
  const source=original.replace(/let color=chartColor[^\n]*/,'let color=vec3(f.worldDx.x,-f.worldDy.y,f.pixelSpan)*12.0');
  await run({source},async p=>{
    const a=await frame(p);let worst=0;
    const expected=12*6.996/180;
    for(let y=69;y<111;y++)for(let x=124;x<196;x++)
      for(const v of rgb(a,x,y))worst=Math.max(worst,Math.abs(v-expected));
    t.diagnostic(JSON.stringify({expected,worst}));
    assert.ok(worst<.01);
  });
});

test('07.03 height and coat slopes produce the same normal response as a rasterized chart',async t=>{
  const run=await harness(t);
  const file=new URL('../acceptance/07/lighting-reflection.wl',import.meta.url);
  const source=readFileSync(file,'utf8').replace('return Surface{normal:f.normal,albedo:tone',
    'return Surface{height:0.18*f.world.x,coat_height:0.16*f.world.y,normal:f.normal,albedo:tone');
  await run({source},async p=>{
    const hit=await frame(p,{strength:.25,intensity:.5,top:.55}),raster=await frame(p,{direct:true});
    let max=0,total=0,n=0;
    for(let y=69;y<111;y++)for(let x=124;x<196;x++)for(let c=0;c<3;c++){
      const a=hit[(320*y+x)*4+c],b=raster[(320*y+319-x)*4+c];
      max=Math.max(max,Math.abs(a-b));total+=Math.abs(decode(a)-decode(b));n++;
    }
    t.diagnostic(JSON.stringify({max,mean:total/n,n}));
    assert.ok(max<=2&&total/n<.0015);
  });
});
