import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {mem,src,build,diagnose,VIEW,run} from './util.mjs';
import {catalog} from '../src/catalog.mjs';

const source=kind=>`use kit from "std/stock"
  material Pane medium ${kind} {surface(f){return Medium{normal:f.normal}}}
  world{place kit.Panel with Pane at translate(vec3(0.0))}`;
test('finite, deep and unused media compile to distinct resource sets',()=>{
  const layer=build(source('')),deep=build(source('deep'));
  const direct=build(`use kit from "std/stock"
    material Screen display {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0)}}}
    material Pane medium {surface(f){return Medium{normal:f.normal}}}
    world{place kit.Panel with Screen at translate(vec3(0.0))}`);
  assert.equal(direct.meta.output,'direct');
  assert.doesNotMatch(direct.wgsl,/fn optical_ray|var backdrop/);
  assert.match(deep.wgsl,/fn infinite_medium/);
  assert.doesNotMatch(deep.wgsl,/var backdrop|fn transmit/);
  assert.match(layer.wgsl,/var backdrop/);
  assert.doesNotMatch(layer.wgsl,/behindDisplay/);
  assert.equal(layer.meta.materials.find(m=>m.name==='Pane').medium,'layer');
});
test('medium catalog, incompatible stages and range diagnostics',()=>{
  const {fields}=catalog('medium')[0];
  assert.ok(Object.values(fields).every(f=>f.help));
  assert.equal(fields.ior.default,'1.333');
  assert.equal(fields.thickness.default,'0.0');
  assert.ok(catalog('waves').some(row=>row.id==='std/waves'));
  const invalid=source('').replace('f.normal','f.normal,phase:1.04,caustics:2.0,thickness:-0.1');
  assert.equal(diagnose(invalid+VIEW).filter(d=>d.code==='W0303').length,3);
  for(const bad of [source('blend'),source('display'),source('').replace('medium','')])
    assert.ok(diagnose(bad+VIEW).some(d=>d.severity==='error'));
});
test('clock-driven noncasters move without invalidating static shadow maps',()=>{
  const p=build(`use waves from "std/waves"
    mesh Field {waves.tile(9,0.09)}
    material Flow medium deep {
      displace(v){return waves.swell(v.world.xz,v.time,vec2(0.0),1.0,0.08)}
      surface(f){return waves.interfaceXZ(f,vec2(0.0),1.0,0.08,0.1)}
    }
    world{place Field with Flow at translate(vec3(0.0))}`);
  assert.equal(p.meta.motion.clock,true);
  assert.deepEqual(p.meta.motion.casters,{slots:[],clock:false});
});

test('the agent guide contains compilable examples of both fixed and animated interfaces',()=>{
  const guide=readFileSync(new URL('../docs/MEDIA.md',import.meta.url),'utf8');
  const blocks=[...guide.matchAll(/\x60{3}wl\n([\s\S]*?)\x60{3}/g)];
  assert.equal(blocks.length,2);
  for(const [,code] of blocks)assert.match(compile(mem,src(code)).wgsl,/fn transmit/);
});

test('wave footprints preserve crosswind detail, rotate with the surface and conserve unresolved power',()=>{
  const p=run(`use wave from "std/waves"
    state near:f32=0.0
    state along:f32=0.0
    state across:f32=0.0
    state far:f32=0.0
    state rotated:f32=0.0
    state legacy:f32=0.0
    state calm:f32=0.0
    on tick(_dt){
      let wind=vec2(1.0,0.0)
      var f=Fragment{world:vec3(0.15,0.0,0.77),local:vec3(0.0),normal:vec3(0.0,1.0,0.0),
        view:vec3(0.0,1.0,0.0),uv:vec2(0.0),tint:vec4(1.0),time:0.48,dist:2.0}
      near=wave.interfaceXZ(f,wind,2.0,0.08,0.12).slope_variance
      f.pixelSpan=0.11
      legacy=wave.interfaceXZ(f,wind,2.0,0.08,0.12).slope_variance-wave.spectrum(f.world.xz,f.time,wind,2.0,0.08,0.11).z
      f.worldDx=vec3(0.11,0.0,0.0)
      f.worldDy=vec3(0.0,0.0,0.002)
      let a=wave.interfaceXZ(f,wind,2.0,0.08,0.12)
      along=a.slope_variance
      f.worldDx=vec3(0.0,0.0,0.11)
      f.worldDy=vec3(-0.002,0.0,0.0)
      across=wave.interfaceXZ(f,wind,2.0,0.08,0.12).slope_variance
      f.world=vec3(-f.world.z,0.0,f.world.x)
      let b=wave.interfaceXZ(f,vec2(0.0,1.0),2.0,0.08,0.12)
      rotated=distance(b.normal,vec3(-a.normal.z,a.normal.y,a.normal.x))+abs(b.slope_variance-along)
      far=wave.spectrum(vec2(0.0),0.0,wind,2.0,0.08,8.0).z
      calm=length(wave.spectrum(vec2(-1.0),1.0,vec2(0.0),1.3,0.0,0.011))
    }`);
  const at=k=>p.state('main.'+k);
  assert.equal(at('near'),0);
  assert.equal(at('calm'),0);
  assert.ok(Math.abs(at('legacy'))<1e-7 && at('rotated')<1e-6);
  assert.ok(0<at('across') && at('across')<at('along') && at('along')<at('far'));
  const energy=1+.74**2+.48**2+(.52**2+.39**2+.43**2+.30**2)*(1+.88**2+.71**2);
  assert.ok(Math.abs(at('far')-.25*.08**2*energy)<1e-7);
});

test('wind detail stays continuous and unresolved slope energy survives filtering',()=>{
  const p=run(`use waves from "std/waves"
    state fine:f32=0.0
    state filtered:f32=0.0
    state maxJump:f32=0.0
    state motion:f32=0.0
    on tick(_dt){
      let wind=vec2(0.6,0.8)
      for j in 0..64 {for i in 0..64 {
        let q=(vec2(f32(i),f32(j))-vec2(32.0))*0.113
        let a=waves.spectrum(q,0.61,wind,2.0,0.05,0.0)
        let b=waves.spectrum(q,0.61,wind,2.0,0.05,0.015)
        let c=waves.spectrum(q+vec2(0.00001,-0.00001),0.61001,wind,2.0,0.05,0.0)
        let d=waves.spectrum(q,0.63,wind,2.0,0.05,0.0)
        maxJump=max(maxJump,distance(a,c))
        motion=motion+distance(a,d)
        fine=fine+dot(a.xy,a.xy)
        filtered=filtered+dot(b.xy,b.xy)+2.0*b.z
      }}
    }`);
  const at=k=>p.state('main.'+k);
  assert.ok(at('maxJump')<0.005);
  assert.ok(at('motion')/4096>0.005);
  // The unfiltered slope is two-dimensional, while variance is per axis.
  assert.ok(at('fine')>0 && Math.abs(at('filtered')/at('fine')-1)<0.06);
});

test('coverage is an opt-in sample mask, including writes inside a helper',()=>{
  const opaque=source(''),porous=opaque.replace('return Medium{normal:f.normal}', 'return holes(f.normal)');
  const assign='fn holes(n:vec3)->Medium{var s=Medium{normal:n};s.coverage=0.5;return s}\n';
  assert.doesNotMatch(build(opaque).wgsl,/@builtin\(sample_mask\)/);
  assert.match(build(assign+porous).wgsl,/@builtin\(sample_mask\)/);
  assert.equal(catalog('medium')[0].fields.coverage.default,'1.0');
  assert.ok(diagnose(opaque.replace('normal:f.normal','normal:f.normal,coverage:-0.1')+VIEW)
    .some(d=>d.code==='W0303'));
});

test('sheet retracts before detachment across radii, speeds and degenerate contacts',()=>{
  const p=run(`use spray from "std/spray"
    state peak:f32=0.0
    state late:f32=0.0
    state final:f32=0.0
    on start{
      for i in 1..28{
        let r=f32(i)*0.001
        let hold=spray.breakTime(r)
        for j in 0..64{
          let speed=f32(j)*0.25
          for k in 0..48{
            let age=f32(k)*hold/48.0
            let l=spray.sheet(r,speed*age,0.005+2.0*age,age)
            peak=max(peak,l.y/l.x)
          }
          late=max(late,length(spray.sheet(r,speed*hold,0.28,hold*0.9999)))
          final+=length(spray.sheet(r,speed,0.5,hold))
          final+=length(spray.sheet(r,speed,0.0,0.01))
        }
      }
    }`,0);
  assert.ok(p.state('main.peak')>1 && p.state('main.peak')<1.47001);
  assert.ok(p.state('main.late')<0.00001);
  assert.equal(p.state('main.final'),0);
  const dry=run(`use spray from "std/spray" with {COHESION:0.0}
    state q:vec2=vec2(1.0)
    on start{q=spray.sheet(0.1,0.0,1.0,0.0)}`,0);
  assert.equal(Math.hypot(...dry.state('main.q')),0);
});

test('the spray recipe compiles without adding an optical layer to simulation-only modules',()=>{
  const guide=readFileSync(new URL('../docs/FLOW.md',import.meta.url),'utf8');
  const blocks=[...guide.matchAll(/`{3}wl\n([\s\S]*?)`{3}/g)].map(m=>m[1]);
  const recipe=blocks.find(code=>code.includes('use spray from'));
  const view=blocks.find(code=>code.includes('mount spray.Splash'));
  const a=compile(mem,src(recipe+'\non view(a){'+view+'}\n'));
  assert.match(a.wgsl,/coverage_mask\(s.coverage_\)/);
  assert.equal(build('use pond from "std/basin"').meta.meshes.length,0);
  const opts=catalog('spray')[0].exports.filter(e=>e.minimum!==undefined);
  assert.deepEqual(opts.map(e=>e.name).sort(),['AERATION','BREAKUP','COHESION','MIST','REBOUND']);
  assert.ok(opts.every(e=>e.help && e.minimum===0));
});

test('bubble coverage integrates optical path and vanishes with zero entrainment',()=>{
  const p=run(`use s from "std/spray"
    state c:vec4=vec4(0.0)
    on start{c=vec4(s.bubbleCover(0.001,0.0,0.02),s.bubbleCover(0.001,0.1,0.01),s.bubbleCover(0.001,0.1,0.02),s.bubbleCover(0.0,1.0,0.1))}`,0);
  const [empty,x,y,full]=p.state('main.c');
  assert.equal(empty,0);assert.equal(full,1);
  assert.ok(y>x && x>0 && y<=1 && Math.abs(1-y-(1-x)**2)<1e-6);
});

test('the underwater recipe compiles and the static-caster proof distinguishes displaced placed geometry',()=>{
  const guide=readFileSync(new URL('../docs/FLOW.md',import.meta.url),'utf8');
  const example=[...guide.matchAll(/`{3}wl\n([\s\S]*?)`{3}/g)].find(m=>m[1].includes('immersion:'))[1];
  const c=compile(mem,src(example));
  assert.equal(c.meta.motion.fixedCasters,true);
  assert.ok(c.meta.materials.some(m=>m.twoSided&&m.medium==='layer'));
  const solid=build(`use waves from "std/waves"
    mesh Field{waves.tile(9,0.09)}
    material Skin{
      displace(v){return vec3(0.0,0.05*sin(v.time),0.0)}
      surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}}
    }
    world{place Field with Skin at translate(vec3(0.0))}`);
  assert.equal(Object.hasOwn(solid.meta.motion,'fixedCasters'),false);
});

test('pinch-off preserves parcel volume from onset to full separation',()=>{
  const p=run(`use spray from "std/spray"
    state err:f32=0.0
    on start{
      for i in 0..81{
        let a=spray.divide(0.002,f32(i)/80.0)*500.0
        err=max(err,abs(dot(a*a,a)-1.0))
      }
    }`,0);
  assert.ok(p.state('main.err')<0.000002);
});

test('resolved crest, trough and impact modulate short waves without changing the carrier',()=>{
  const p=run(`use w from "std/waves"
    state power:vec4=vec4(0.0)
    state error:f32=0.0
    fn sample(f:Fragment,control:vec2)->Medium{
      return w.layeredXZ(f,vec2(0.8,0.6),1.76,0.048,0.08,vec2(0.0),control)
    }
    on start{
      var f=Fragment{world:vec3(0.0),local:vec3(0.0),view:vec3(0.0,1.0,0.0),normal:vec3(0.0,1.0,0.0),
        tint:vec4(1.0),uv:vec2(0.0),time:0.7,dist:1.0,pixelSpan:0.019}
      for i in 0..120{
        f.world=vec3(f32(i)*0.31,0.0,1.0)
        let a=sample(f,vec2(1.0,0.0))
        let b=sample(f,vec2(0.0))
        let c=sample(f,vec2(-1.0,0.0))
        let d=sample(f,vec2(0.0,1.0))
        power+=vec4(a.slope_variance,b.slope_variance,c.slope_variance,d.slope_variance)
        let flat=w.interfaceXZ(f,vec2(0.8,0.6),1.76,0.048,0.08)
        error=max(error,distance(flat.normal,b.normal)+abs(flat.slope_variance-b.slope_variance))
      }
    }`,0);
  const [crest,mean,trough,hit]=p.state('main.power');
  assert.ok(0<crest && crest<mean && mean<trough && mean<hit);
  assert.ok(p.state('main.error')<1e-6);
});

test('scattering is opt-in and cannot accidentally add a refractive capture',()=>{
  const code=`use kit from "std/stock"
    material Cloud blend {surface(f){return Surface{normal:f.normal,albedo:vec3(0.9),particle:true,phase:0.4,opacity:0.5}}}
    world{place kit.Panel with Cloud at translate(vec3(0.0))}`;
  const p=build(code);
  assert.match(p.wgsl,/fn suspended\(/);
  assert.doesNotMatch(p.wgsl,/var backdrop|fn transmit\(/);
  assert.doesNotMatch(build(code.replace('particle:true,','')).wgsl,/fn suspended\(/);
  assert.ok(diagnose(code.replace('phase:0.4','phase:1.1')).length>0);
});
