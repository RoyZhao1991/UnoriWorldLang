import assert from 'node:assert/strict';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {lightSpace} from '../runtime/cinema.js';
import {mem,src,VIEW,rng} from './util.mjs';

const head='use s from "std/stock"\ncinema {reflection:1.0,rayMaterials:true,reflectionLayers:2}\n';
const main='material Grain blend {surface(f){return puff(f)}}\n';
const placement='world{place s.Panel with Grain at Transform{}}'+VIEW;
const call=body=>head+'fn puff(f:Fragment)->Surface{'+body+'}\n'+main+placement;
const testBuild=(s,release=false)=>compile(mem,{...src(s),portable:true,release,verify:validate});
const fragment='Surface{albedo:vec3(0.8),normal:f.normal';

test('07.03 transitive, conditional and overwritten particle channels share a lighting contract',()=>{
  for(const body of [
    'return '+fragment+',particle:true}',
    'return '+fragment+',particle:f.tint.w>0.5}',
    'var m='+fragment+'}\n m.particle=true\n return m',
    'var m='+fragment+'}\n if f.tint.w>0.0{m.particle=false}else{m.particle=true}\n return m'
  ])for(const release of [true,false]){
    const c=testBuild(call(body),release);
    assert.ok(c.proof.ok&&c.meta.rayParticle);
    assert.match(c.meta.rayShader,/fn rayParticle/);
    assert.equal(c.meta.rayShader.split('fn phase_gain').length,2);
  }
  const a=testBuild(call('return '+fragment+',particle:false}'));
  const b=testBuild(call('return '+fragment+',particle:true}').replace('at Transform{}','at Transform{} radiance vec3(0.0)'));
  for(const c of [a,b]){
    assert.equal(c.meta.rayParticle,undefined);
    assert.ok(!c.meta.rayShader?.includes('fn rayParticle'));
    assert.ok(!webPage(c).includes('rayParticle(x,d,s)'));
  }
});

test('07.03 light words cover complete candidate sets, including the top bit and compacted tables',()=>{
  const random=rng(10847);
  const cells=new Float32Array(8+96*(128+4)),u=new Uint32Array(cells.buffer);
  for(const count of [4096,33,256,257,511,1023,1024,1025,2049,4051,4095]){
    const values=new Float32Array(8*count);
    for(let i=0;i<count;i++){
      for(let k=0;k<3;k++)values[8*i+k]=random()*100-50;
      values[8*i+3]=.1+random()*2;
    }
    const words=Math.ceil(count/32),groups=Math.ceil(words/32);
    const bytes=lightSpace(cells,values),end=8+96*words;
    assert.equal(bytes,4*(end+(words>8?96*groups:0)));
    for(let i=0;i<count;i+=7){
      const c=[0,1,2].map(k=>32*k+Math.max(0,Math.min(31,
        Math.floor((values[8*i+k]-cells[k])*cells[k+4]))));
      const intersect=(base,n,j)=>c.reduce((a,b)=>a&u[base+n*b+j],-1);
      const expected=[],actual=[];
      for(let w=0;w<words;w++)if(intersect(8,words,w))expected.push(w);
      if(words>8){
        for(let j=0;j<groups;j++){
          let bits=intersect(end,groups,j);
          while(bits){
            const w=32*j+31-Math.clz32(bits&-bits);
            assert.ok(w<words);
            if(intersect(8,words,w))actual.push(w);
            bits&=bits-1;
          }
        }
        assert.deepEqual(actual,expected);
      }
      assert.ok(intersect(8,words,i>>5)&(1<<(i&31)));
    }
  }
});
