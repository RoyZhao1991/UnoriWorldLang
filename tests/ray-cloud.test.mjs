import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {cloudTree} from '../runtime/ray-cloud.js';
import {mem,src,VIEW,diagnose} from './util.mjs';

const probe=readFileSync(new URL('../acceptance/07/mirror-cloud.wl',import.meta.url),'utf8');
const build=(code,release=false)=>compile(mem,{...src(code),portable:true,release,verify:validate});
test('07.03 rayCloud is discoverable from source spelling and Chinese search',()=>{
  for(const q of ['rayCloud','cinema.rayCloud','镜中点云','点云反射']){
    const [row]=catalog(q);
    assert.equal(row.id,'cinema.rayCloud');
    assert.equal(row.fields.rayCloud.default,false);
    assert.equal(row.example,'acceptance/07/mirror-cloud.wl');
  }
});

const mirror=`use s from "std/stock"
cinema {rayMaterials:true,rayCloud:true,reflection:1.0}
cloud {count:1}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0}}}
world {place s.Panel with Mirror at Transform{}}`+VIEW;

test('07.03 rayCloud is a typed opt-in with a reachable automatic reflection surface',()=>{
  for(const [code,pattern] of [
    [mirror.replace('rayCloud:true','rayCloud:1'),/boolean/],
    [mirror.replace('rayMaterials:true,',''),/rayMaterials:true/],
    [mirror.replace('cloud {count:1}',''),/needs a cloud declaration/],
    [mirror.replace('count:1','count:524289,mesh:[0,0,0,1,0,0,0,1,0,0,1,0,1,0,0,1,1,0]'),/1048576/]
  ]){
    assert.ok(diagnose(code).some(d=>d.code==='E0260'&&pattern.test(d.message)),code);
  }
  assert.throws(()=>build(mirror.replace('at Transform{}','at Transform{} radiance vec3(0.0)')),/reachable indexed surface/);
  for(const release of [true,false]){
    const c=build(probe,release),page=webPage(c);
    assert.ok(c.proof.ok&&c.meta.cinema.rayCloud);
    assert.match(c.meta.rayShader,/@binding\(24\).*cloudTree/);
    assert.match(c.meta.rayShader,/let fogHit=cloudSegment/);
    assert.ok(page.includes('buildCloud')&&page.includes('refitCloud'));
    const old=build(probe.replace('rayCloud:true,',''),release);
    assert.doesNotMatch(webPage(old),/buildCloud|cloudTree|reflectCloud|rayCloudBuilds/);
    assert.doesNotMatch(old.meta.rayShader,/cloudSegment|cloudFirst/);
  }
});

test('07.03 gap bounds require plain reflected points and leave ordinary programs unchanged',()=>{
  const base=mirror.replace('rayCloud:true','rayCloud:true,rayCloudGaps:true');
  for(const [code,pattern] of [
    [base.replace('rayCloud:true,',''),/requires rayCloud/],
    [base.replace('rayCloudGaps:true','rayCloudGaps:1'),/boolean/],
    [base.replace('count:1','count:1,trail:0.15'),/without mesh or trails/],
    [base.replace('count:1','count:1,mesh:[0,0,0,1,0,0,0,1,0]'),/without mesh or trails/]
  ])assert.ok(diagnose(code).some(d=>d.code==='E0260'&&pattern.test(d.message)),code);
  for(const release of [false,true]){
    const a=build(base,release),b=build(mirror,release);
    assert.match(a.meta.rayShader,/extent\+margin/);
    assert.match(webPage(a),/cloudBound/);
    assert.doesNotMatch(webPage(b),/cloudBound|cloudNorm|extent\+margin/);
    assert.deepEqual(a.meta.requiredLimits,b.meta.requiredLimits);
  }
  for(const q of ['rayCloudGaps','cinema.rayCloudGaps','空区剔除']){
    const [row]=catalog(q);
    assert.equal(row.fields.rayCloudGaps.default,false);
    assert.equal(row.example,'acceptance/07/order.wl');
  }
});

test('07.03 cloud tree capacity preserves padding, trail generations and mesh face multiplicity',()=>{
  for(const n of [1,8,9,129,257,4095,4096,65537,1048576]){
    for(const segments of [0,1,4]){
      const a=cloudTree({count:n,trail:segments?1:0,segments:segments||1});
      assert.equal(a.stride,2+segments);
      assert.equal(a.count,n);
      assert.equal(a.leaf&(a.leaf-1),0);
      assert.ok(a.leaf*8>=n&&a.leaf*4<n+4);
      assert.equal(a.bytes,32*2*a.leaf+16*n*a.stride);
      assert.ok(a.bytes<=128*1024*1024);
      // The shader ascends through the run of trailing one bits.
      let k=1,next=0;
      for(;;){
        if(k<a.leaf){k*=2;continue;}
        assert.equal(k-a.leaf,next++);
        const jump=31-Math.clz32((~k)&(k+1));
        k=(k>>>jump)+1;
        if(k===1)break;
      }
      assert.equal(next,a.leaf);
    }
  }
  const m=cloudTree({count:3,mesh:Array(36).fill(0)});
  assert.deepEqual([m.faces,m.stride,m.count,m.segments],[4,5,12,0]);
});

test('07.03 secondary storage limit includes the cloud tree beside fields and material buffers',()=>{
  for(const n of [4,5,6]){
    const arrays=Array.from({length:n},(_,i)=>'storage dye'+i+':[vec4;2]').join('\n');
    const value=Array.from({length:n},(_,i)=>'dye'+i+'[0].xyz').join('+');
    const text=mirror.replace('material Mirror',arrays+'\nmaterial Mirror').replace('albedo:vec3(1.0)','albedo:'+value);
    for(const field of [false,true]){
      const code=field?text.replace('material Mirror','state grid:[vec4;4]=[vec4(0.5);4]\nmaterial Mirror')
        .replace('albedo:','albedo:sample_field(grid,2,f.uv).xyz+'):text;
      const p=build(code),expected=4+n+Number(field);
      assert.equal(p.meta.rayCells.length,n);
      assert.equal(p.meta.requiredLimits?.maxStorageBuffersPerShaderStage,expected>8?expected:undefined);
      assert.equal(p.diags.json().filter(d=>d.code==='W0308').length,Number(expected>8));
    }
  }
});
