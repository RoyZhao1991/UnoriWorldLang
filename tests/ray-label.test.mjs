import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';

const scene=(count,explicit=false)=>`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,reflectionLayers:2}
${Array.from({length:count},(_,i)=>'texture T'+i+'[1,1]').join('\n')}
storage word:[i32;1]
fn mark(f:Fragment)->f32{return label_mask("A|B",word[0],f.uv,1.5)}
material Front {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(label_mask("H|E|L",0,f.uv,0.0))}
  }
}
material Plain {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}}}
material Back two_sided {
  surface(f){
    let paint=${Array.from({length:count},(_,i)=>'sample2d(T'+i+',f.uv).xyz').join('+')||'vec3(1.0)'}
    return Surface{normal:f.normal,albedo:paint,opacity:mark(f)}
  }
}
world{
  place s.Panel with Front at Transform{} radiance vec3(0.0)
  place s.Panel with Plain at Transform{}
  place s.Panel with Back at Transform{}${explicit?' radiance vec3(0.1)':''}
}`;

test('07.03 label layers retain primary offsets, including when only the second run is reflected',()=>{
  for(const release of [false,true]){
    const c=build(scene(0),{portable:true,release,verify:validate});
    assert.ok(c.proof.ok);
    const m=c.meta;
    assert.deepEqual(m.labels,['H','E','L','A','B']);
    assert.deepEqual(m.rayImages,{ids:[],filters:[],labels:true});
    assert.deepEqual(m.rayCells,[0]);
    assert.match(m.rayShader,/@group\(2\) @binding\(0\) var<storage,read>/);
    assert.match(m.rayShader,/@group\(1\) @binding\(0\) var labels: texture_2d_array<f32>/);
    assert.match(m.rayShader,/@group\(1\) @binding\(1\) var labelSampler/);
    assert.match(m.rayShader,/3i \+ clamp\(.*0i, 1i\)/);
    assert.ok(webPage(c).includes('common.slice(6,8)'));
    const bypass=build(scene(0,true),{portable:true,release});
    assert.ok(bypass.meta.labels.length);
    assert.equal(bypass.meta.rayImages,undefined);
    assert.equal(bypass.meta.rayCells,undefined);
    assert.doesNotMatch(bypass.meta.rayShader,/label_mask/);
    assert.ok(!webPage(bypass).includes('common.slice(6,8)'));
  }
});

test('07.03 label atlas adds one sampled texture to the reflected image set',()=>{
  for(const n of [7,8]){
    const c=build(scene(n),{portable:true,release:true});
    const {rayImages,rayShader,requiredLimits}=c.meta;
    assert.equal(rayImages.ids.length,n);
    assert.equal(rayImages.filters.length,1);
    assert.ok(rayShader.includes('@group(1) @binding('+(n+1)+') var labels'));
    assert.ok(rayShader.includes('@group(1) @binding('+(n+2)+') var labelSampler'));
    assert.equal(requiredLimits?.maxSampledTexturesPerShaderStage,n===8?17:undefined);
    assert.equal(c.diags.json().filter(d=>d.code==='W0305').length,Number(n===8));
  }
});
