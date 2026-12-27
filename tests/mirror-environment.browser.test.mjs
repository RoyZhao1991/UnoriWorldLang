import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-environment.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const rect=[104,58,216,122];
const total=112*64*3;
async function image(p,opts={}){
  const input={animate:false,direct:false,chart:true,gain:1,flat:false,ambient:1,finish:0,azimuth:0,occlusion:1,...opts};
  await p.ev('wl.io.write('+JSON.stringify(input)+');wl.step(1)');
  const frame=await linearFrame(p,rect);
  assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),input.direct?2:4);
  return frame;
}
// The glass-free mirror unfolds to a direct camera facing +Z. The image
// coordinate along X reverses, all physical world-space vectors stay fixed.
function compare(t,a,b,options){
  let max=0,codes=0,mean=0,n=0,where;
  for(let y=58;y<122;y++)for(let x=104;x<216;x++)for(let k=0;k<3;k++){
    const left=((y-58)*112+x-104)*3+k,right=((y-58)*112+215-x)*3+k;
    const h=a.hdr[left],j=b.hdr[right];
    const error=Math.abs(h-j);
    if(error>max){max=error;where={x,y,k,h,j};}
    mean+=error;n++;
    codes=Math.max(codes,Math.abs(a.rgba[(y*320+x)*4+k]-b.rgba[(y*320+319-x)*4+k]));
  }
  mean/=n;
  t.diagnostic(JSON.stringify({options,max,mean,n,codes,where,first:a.hdr.slice(0,3)}));
  assert.ok(n===total&&max<.002&&mean<.00055&&codes<=2);
}
test('07.03 a mirrored WL surface matches a direct camera under the same dynamic environment',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const colors=[];
    for(let finish=0;finish<6;finish++){
      for(const patch of [{},{gain:.41,azimuth:.89,occlusion:.69},{flat:true}]){
        const options={finish,...patch};
        const a=await image(p,options),b=await image(p,{...options,direct:true});
        compare(t,a,b,options);
        if(patch.flat)colors.push(a.hdr.slice(0,3).join('/'));
        assert.ok(a.hdr.some(c=>c>.01));
      }
    }
    assert.equal(new Set(colors).size,6);
    for(const off of [{ambient:0},{gain:0}]){
      const a=await image(p,off);
      assert.ok(a.hdr.every(c=>c===0));
    }
  });
  await run({source:source.replace('rayEnvironment:true','rayEnvironment:false')},async p=>{
    const a=await image(p);assert.ok(a.hdr.every(c=>c===0));
  });
});

test('07.03 static irradiance and dynamic reflector grids reach secondary surfaces',async t=>{
  const run=await harness(t);
  for(const dynamic of [false,true]){
    const grid=dynamic?'field.reflector(vec3(0.0,0.0,6.0),vec3(0.0,0.0,1.0),1.2,vec3(0.85))':
      'field.source(vec3(0.0,0.0,6.0),vec3(0.67,0.51,0.24),vec3(19.0,7.2,1.9))';
    const code='use field from "std/light"\n'+source
      .replace('on view(_a){',`world{
        field.volume(vec3(-3.0,-3.0,5.0),vec3(3.0,3.0,11.0),0.25)
        ${grid}
      }
      on view(_a){`)
      .replace('  grade{',dynamic?`  light{at:vec3(0.0,0.0,8.12),color:if flat {vec3(0.0,0.0,12.0)} else {vec3(12.0,0.0,0.0)},radius:5.0}
  grade{`:'  grade{');
    await run({source:code},async p=>{
      for(const flat of dynamic?[false,true,false]:[false]){
        const opt={gain:0,ambient:0,flat};
        const a=await image(p,opt),b=await image(p,{...opt,direct:true});
        compare(t,a,b,{dynamic,flat});
        const center=a.hdr.slice(3*(112*32+56),3*(112*32+57));
        assert.ok(Math.max(...center)>.002,JSON.stringify(center));
        if(dynamic)assert.ok(flat?center[2]>center[0]*4:center[0]>center[2]*4);
      }
    });
  }
});

test('07.03 empty space behind and beside a glass pane samples the appropriate hemisphere of the lighting probe',async t=>{
  const run=await harness(t);
  const src=readFileSync(new URL('../acceptance/07/mirror-medium.wl',import.meta.url),'utf8')
    .replace(/  draw s.Panel with Chart at .+\n/,'')
    .replace('ambient:0.0','ambient:1.0')
    .replace('sky(_d){return vec3(0.0)}',`sky(d,lighting){
      if !lighting{return vec3(0.0)}
      return mix(vec3(0.5,0.25,0.125),vec3(0.0625,0.25,0.75),smoothstep(0.3,0.8,d.x))
    }`);
  const r=[142,74,178,106];
  for(const branches of [null,1,4]){
    const code=src.replace('rayMedia:true','rayMedia:true,rayEnvironment:true,reflectionBounces:3'+(branches?',reflectionBranches:'+branches:''));
    await run({source:code},async p=>{
      for(const [thickness,ior,loss] of [[.6,1.54,[.7,.31,.12]],[1.3,2.1,[.22,.9,.32]],[0,1.83,[.66,0,.28]],[.7,1,[0,0,0]]]){
        const settings={animate:false,tilt:-Math.PI/4,ior,thickness,absorption:loss};
        await p.ev('wl.io.write('+JSON.stringify(settings)+');wl.step(1)');
        const frame=await linearFrame(p,r);
        checkLinear(t,frame,(x,y)=>{
          const u=(x-159.5)/180,v=(89.5-y)/180;
          const ci=(1-u)/Math.SQRT2/Math.hypot(1,u,v);
          const ct=Math.sqrt(1-(1-ci*ci)/(ior*ior));
          const f=.5*(((ci-ior*ct)/(ci+ior*ct))**2+((ior*ci-ct)/(ior*ci+ct))**2);
          return [.5,.25,.125].map((c,k)=>{
            const atten=thickness?Math.exp(-loss[k]*thickness/ct):Number(loss[k]===0);
            return (1-f)*atten*c+f*[.0625,.25,.75][k];
          });
        },{branches,thickness,ior,loss},36*32*3);
      }
    });
  }
});
