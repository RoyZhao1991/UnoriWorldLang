import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {build,diagnose,VIEW,run} from './util.mjs';

test('Surface catalog and physical diagnostics use the declared defaults and bounds',()=>{
  const {fields}=catalog('Surface')[0];
  assert.equal(fields.albedo.required,true);
  assert.equal(fields.height.default,'0.0');
  assert.equal(fields.ior.default,'1.5');
  assert.equal(fields.coat_rough.default,'0.145');
  assert.ok(Object.values(fields).every(f=>f.help));
  const code=`const HALF:f32=0.5
    material Layer {surface(f){
      var s=Surface{albedo:#112233,normal:f.normal,rough:3.0*HALF,ior:HALF,clearcoat:1.0,metal:0.0}
      s.ao=-0.1
      s.height=f.world.x*0.01
      return s
    }}`;
  const diagnostics=diagnose(code+VIEW);
  assert.equal(diagnostics.length,3);
  for(const key of ['rough','ior','ao']){
    const d=diagnostics.find(d=>d.message.includes('Surface.'+key));
    assert.equal(d.severity,'warning');
    assert.equal(d.code,'W0303');
    assert.equal(d.help,fields[key].help);
    assert.ok(d.line>1 && d.col>1);
  }
  assert.doesNotThrow(()=>build(code));
  assert.deepEqual(diagnose(`struct Own {rough:f32}
    on tick(_dt){let _a=Own{rough:5.0}}
    material Good {surface(f){return Surface{normal:f.normal,albedo:#112233,rough:f.uv.x,metal:1.0,ior:1.0,height:-0.2}}}`+VIEW),[]);
});

test('only shaders using a height expression or mutation need surface derivatives',()=>{
  const a=build(`
    fn detail(p:vec3)->Surface{return Surface{normal:vec3(0.0,1.0,0.0),albedo:#555555,height:p.x}}
    material A {surface(f){return detail(f.local)}}
    material B {surface(f){return Surface{normal:f.normal,albedo:#888888,height:0.0}}}
    material C {surface(f){var s=Surface{normal:f.normal,albedo:#333333}; s.height+=f.uv.x;return s}}
    material D display {surface(f){return detail(f.local)}}
  `);
  assert.deepEqual(a.meta.materials.map(m=>!!m.bump),[true,false,true,false]);
  assert.equal(a.wgsl.split('relief(o.world,').length-1,2);
});

test('bilinear shadow weights give the interpolated tent for every sub-texel position',()=>{
  for(let j=0;j<=256;j++){
    const f=j/256,lo=3-2*f,hi=1+2*f;
    const a=1+(f-1)/lo,b=f/hi;
    const actual=[lo*(1-a),lo*a,hi*(1-b),hi*b];
    const expected=[1-f,2-f,1+f,f];
    assert.ok(actual.every((v,i)=>Math.abs(v-expected[i])<1e-12));
  }
});

test('rebuilding a layered material warns about lost channels, preserving its value is silent',()=>{
  const source=`fn layer(n:vec3)->Surface{return Surface{normal:n,albedo:#777777,height:n.x,rough:0.5,grain:n.y,anisotropy:0.5}}
    material A {surface(f){let src=layer(f.normal);`;
  const [warning]=diagnose(source+'return Surface{normal:f.normal,albedo:src.albedo,rough:src.rough}}}'+VIEW);
  assert.equal(warning.code,'W0304');
  for(const key of ['height','grain','anisotropy'])assert.ok(warning.message.includes(key));
  assert.deepEqual(diagnose(source+'var s=src; s.albedo=#777777; return s}}'+VIEW),[]);
});

test('one periodic tube supports independent charts and fibre axes without changing vertices',()=>{
  const make=(angle)=>build(`use f from "std/form"
    use m from "std/finish"
    mesh A {f.loopTube(vec3(0.0),vec3(1.0,0.0,0.0),vec3(0.0,0.6,0.0),0.1,0.004)}
    material Paint {surface(frag){
      let t=m.axes(frag.uv,${angle})
      var s=m.twill(t,frag.normal,frag.pixelSpan,0.004,#111111,0.0)
      s.grain=m.axes(frag.uv,0.73).x
      return m.layer(s,0.65,0.12,vec3(18.0),0.001)
    }}
    world {place A with Paint at translate(vec3(0.0))}`);
  const a=make('0.0'),b=make('1.57');
  const section=(c,n)=>new Uint8Array(WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.'+n)[0]);
  for(const n of ['vertices','indices'])assert.deepEqual(section(a,n),section(b,n));
  assert.notEqual(a.wgsl,b.wgsl);
  assert.ok(a.meta.materials[0].bump);
  assert.ok(a.wgsl.includes('const SCREEN_RAYS=false'));
  const v=new Float32Array(section(a,'vertices').buffer);
  let first=0,last=0;
  for(let i=0;i<v.length;i+=8){
    if(v[i+6]===0)first++;
    if(v[i+6]===1)last++;
    assert.ok(Math.abs(Math.hypot(v[i+3],v[i+4],v[i+5])-1)<1e-5);
  }
  assert.ok(first>=9 && first===last);
  for(const bad of ['vec3(1.0,0.0,0.0)','vec3(0.0,0.0,0.0)']){
    assert.throws(()=>build(`use f from "std/form"
      mesh Ring {f.loopTube(vec3(0.0),vec3(1.0,0.0,0.0),${bad},0.1,0.001)}`),/orthogonal/);
  }
});

test('lighting specialization retains indirect statements and two-sided materials are opt-in',()=>{
  const scene=`use stock from "std/stock"
    material Sheet two_sided {surface(f){return Surface{normal:f.normal,albedo:#aabbcc}}}
    world{place stock.Panel with Sheet at translate(vec3(0.0))}`;
  const c=build(scene);
  assert.match(c.wgsl,/LOCAL_LIGHTS=false; const HEIGHT_FOG=false/);
  assert.equal(c.meta.materials.find(x=>x.name==='Sheet').twoSided,true);
  assert.ok(c.meta.materials.every(x=>x.name==='Sheet'||!x.twoSided));
  const dynamic=build(scene+`
    fn shine(v:f32){
      if v>0.5 {light{at:vec3(0.0),color:vec3(1.0)}}
      set_fog(Fog{color:vec3(0.1),density:v})
    }`);
  assert.match(dynamic.wgsl,/LOCAL_LIGHTS=true; const HEIGHT_FOG=true/);
});

test('measured film transmission obeys Beer-Lambert, leaves the base intact and clamps extremes',()=>{
  const a=run(`use f from "std/finish"
    state depth:vec3=vec3(0.0)
    state fine:vec3=vec3(0.0)
    state limits:vec3=vec3(0.0)
    on tick(_dt){
      let base=Surface{normal:vec3(0.0,1.0,0.0),albedo:#555555,height:0.0003,anisotropy:0.34,grain:0.7}
      let v=f.glaze(base,1.0,0.22,vec3(0.8,0.4,1.0),2.0)
      depth=v.coat_depth
      fine=vec3(v.height,v.anisotropy,v.grain)
      limits=f.glaze(base,1.0,0.2,vec3(-1.0,0.0,2.0),1.0).coat_depth
    }`);
  const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,[x,y]);
  a.state('main.depth').forEach((d,i)=>near(Math.exp(-d),[0.64,0.16,1][i]));
  a.state('main.fine').forEach((x,i)=>near(x,[0.0003,0.34,0.7][i]));
  a.state('main.limits').forEach((d,i)=>near(Math.exp(-d),i===2?1:1e-6));
});

test('the baked environment response matches independent GGX hemispherical integration',()=>{
  const section=c=>WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.dfg');
  assert.equal(section(build('')).length,0);
  const [bytes]=section(build(`use stock from "std/stock"
    material Metal {surface(f){return Surface{normal:f.normal,albedo:vec3(0.9),metal:1.0}}}
    world{place stock.Panel with Metal at translate(vec3(0.0))}`));
  const lut=new Uint8Array(bytes);
  assert.equal(lut.length,2048);
  // Reference sampling uses the *unmasked* normal distribution. Unlike
  // the baker, its weights explicitly include both visibility factors.
  for(const y of [0,7,17,25,31])for(const x of [8,16,24,31]){
    const a2=(0.06+0.94*y/31)**4,v=(x/31)**2,q=Math.sqrt(v*v*(1-a2)+a2);
    let sum=0,bias=0;
    const N=32768;
    for(let i=0;i<N;i++){
      const u=(i+0.5)/N,h=Math.sqrt((1-u)/(1-u+a2*u));
      const k=v*h+Math.sqrt((1-v*v)*(1-h*h))*Math.cos(i*2.399963229728653);
      const l=2*k*h-v;
      if(l<=0)continue;
      const w=2*k*l/(h*(l*q+v*Math.sqrt(l*l*(1-a2)+a2)));
      sum+=w; bias+=w*(1-k)**5;
    }
    const i=2*(32*y+x);
    assert.ok(Math.abs(lut[i]/255-sum/N)<0.004);
    assert.ok(Math.abs((lut[i+1]/255)**2-bias/N)<0.005);
  }
});
