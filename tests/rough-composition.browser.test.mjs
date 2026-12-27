import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';
import {linearFrame} from './ray-linear.mjs';

const scene=name=>readFileSync(new URL('../acceptance/07/mirror-'+name+'.wl',import.meta.url),'utf8');
const inputs=[
  scene('volumes').replace('reflectionBounces:1','reflectionBounces:4,reflectionBranches:6')
    .replace('material Chart {',`texture Ruler[32,32] mipmap repeat {
  for i in 0..16 {rect(vec2(f32(i)*2.0,0.0),vec2(1.0,32.0),vec4(1.0),0.0)}
}
material Chart {`).replace('let bands=0.5+0.36*cos(TAU*(4.0*u+1.5*v))',
      'let bands=0.2+0.33*sample2d(Ruler,f.uv*9.0).w+2.0*f.pixelSpan')
    .replace('boundary:true,rough:0.0','boundary:true,rough:0.23'),
  scene('prism').replace('reflectionBounces:2','reflectionBounces:3,reflectionBranches:4')
    .replace('boundary:true,rough:0.0','boundary:true,rough:0.24')
];
const area=[120,70,200,110];
const sha=b=>createHash('sha256').update(b).digest('hex');

test('07.03 combining rough lanes preserves nested branches, texture footprints and TIR independently',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-lanes-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:180,developer:false});
  t.after(()=>b.close());
  for(const [i,source] of inputs.entries()){
    const c=compile(mem,{...src(source.replace('cinema {','cinema {rayRoughSamples:6,')),portable:true});
    assert.equal(!!c.meta.rayGradients,i===0);
    // For the comparison, execute one lane per draw. Focus carries its
    // ordinal in a test build with aperture=0. Fresh draws reset all
    // fragment-private state. Keep the full six-stratum direction table.
    const changes=[['lane<6u;','lane<1u;'],['rayLane=lane;','rayLane=u32(Q.lens.y)-1u;'],['total/6.','total/1.']];
    let isolated=c.meta.rayShader;
    for(const [from,to] of changes){
      assert.equal(isolated.split(from).length,2);
      isolated=isolated.replace(from,to);
    }
    const anchor='cinemaShader(meta.rayShader,';
    const html=webPage(c);
    assert.equal(html.split(anchor).length,2);
    const frames=[];
    for(const split of [false,true]){
      const path=join(dir,i+'-'+split+'.html');
      writeFileSync(path,split?html.replace(anchor,()=>'cinemaShader('+JSON.stringify(isolated)+','):html);
      const p=await b.page(pathToFileURL(path).href+'?manual=1&quality=native&size=320x180');
      try{
        await p.ready();await p.settle();
        for(let k=1;k<=(split?6:1);k++){
          await p.ev('wl.world.cinema.set({focus:'+k+'});true');
          frames.push(await linearFrame(p,area));
        }
        assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
        assert.deepEqual(p.errors(),[]);
      }finally{await p.close();}
    }
    const [all,...single]=frames;
    const hashes=single.map(f=>sha(f.rgba));
    assert.equal(new Set(hashes).size,6);
    let max=0,sum=0,different=0;
    for(const [k,v] of all.hdr.entries()){
      const mean=single.reduce((s,r)=>s+r.hdr[k],0)/6;
      const e=Math.abs(mean-v);
      max=Math.max(max,e);sum+=e;
      if(Math.abs(v-single[0].hdr[k])>.003)different++;
    }
    const n=all.hdr.length;
    t.diagnostic(JSON.stringify({scene:i?'prism':'volumes',hashes,combined:sha(all.rgba),n,max,mean:sum/n,different}));
    assert.ok(different>n/10&&max<.001&&sum/n<.0002);
  }
});
