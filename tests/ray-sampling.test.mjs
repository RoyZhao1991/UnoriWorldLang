import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,overlay} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {pngFixture} from './png-fixture.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';

const entry=join(ROOT,'acceptance/07/texture-reflection.wl'),src=readFileSync(entry,'utf8');
const mip=src.replace('nearest','mipmap');
const set='texture Atlas from "base.png" normal_gl "normal.png" orm "mask.png"';
const atlas=src.slice(0,src.indexOf('texture Chart'))+set+'\nmaterial Paint {surface(f){return sample_pbr(Atlas,f,f.uv,1.0)}}\n'+src.slice(src.indexOf('sky(_d)'));
const cases=[
  src,mip,
  mip.replace('chartColor(f.uv)','chartColor(sample2d(Chart,f.uv).xy)'),
  mip.replace('let color=','var q=vec2(0.0);for i in 0..2 {q+=sample2d(Chart,f.uv).xy};let color='),
  atlas,atlas.replace(' orm "mask.png"',' orm "mask.png" linear nearest'),
  mip.replace('material Paint {',set+'\nmaterial Paint {').replace('glow:color','glow:color+sample_pbr(Atlas,f,f.uv,1.0).albedo')
];
const image=()=>pngFixture(1,1,3,8,[0,122,143,255]);
const build=(text,release=false)=>compile(entry,{portable:true,release,readImage:image,readFile:overlay({[entry]:text})});

test('07.03 the checked call graph assigns unique reflected mip sites to sets, loops and nested expressions',()=>{
  for(const [i,code] of cases.entries()){
    const c=build(code),ray=c.meta.rayShader;
    const ids=[...ray.matchAll(/rayFiltered\((\d+)u,/g)].map(x=>Number(x[1]));
    assert.deepEqual(ids,Array.from({length:[0,1,2,2,2,2,3][i]},(_,j)=>j+1));
    assert.doesNotMatch(ray,/\btextureSample\(/);
    assert.equal(ray.includes('fn sample_set_2('),i>=4);
    assert.equal(ray.includes('fn map_normal('),i>=4);
    assert.equal(!!c.meta.rayGradients,i!==0);
    assert.equal(c.wgsl.includes('rayFiltered('),false);
    if(i===3)assert.ok(ray.includes('for (var v_i: i32'));
  }
});

test('07.03 an alpha-bearing material set keeps all three source maps and their footprint sites',()=>{
  const readImage=path=>path.endsWith('base.png')?pngFixture(1,1,4,8,[0,122,143,255,70]):image();
  const c=compile(entry,{portable:true,readImage,readFile:overlay({[entry]:atlas})});
  const ray=c.meta.rayShader;
  assert.match(ray,/fn sample_set_3\(/);
  assert.deepEqual([...ray.matchAll(/rayFiltered\((\d+)u,/g)].map(x=>+x[1]),[1,2,3]);
  assert.doesNotMatch(ray,/fn sample_set_2\(/);
});

test('07.03 a user helper named sample_set_2 cannot import PBR sampling',()=>{
  const c=build(mip.replace('material Paint {','fn sample_set_2(v:vec3)->vec3{return v}\nmaterial Paint {')
    .replace('glow:color','glow:sample_set_2(color)'));
  assert.doesNotMatch(c.meta.rayShader,/fn sample_set_2\(|fn map_normal\(/);
  assert.match(c.meta.rayShader,/rayFiltered\(1u,/);
});

if(process.argv.includes('--audit')){
  const previous=JSON.parse(readFileSync(join(ROOT,'evidence/sunpath/sampling.json')));
  for(const [i,code] of cases.entries())for(const release of [false,true]){
    const c=build(code,release),row=previous[2*i+Number(release)];
    assert.deepEqual({i,release,page:digest(webPage(c)),shader:digest(c.meta.rayShader)},row);
  }
}
