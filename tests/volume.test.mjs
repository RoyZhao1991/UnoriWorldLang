import test from 'node:test';
import assert from 'node:assert/strict';
import {mem,src,run,VIEW} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';

const use='use mist from "std/volume"\n';
const air='mist.Region{center:vec3(0.0),size:vec3(8.0,2.0,4.0),density:0.65,edge:0.25,seed:12}';
test('density, support, falloff, wind and seed are independent in the particle sampler',()=>{
  const p=run(use+`
    state v:[f32;10]=[0.0;10]
    on start{
      var a=${air}
      a.variation=0.0
      v[0]=mist.density(a,vec3(0.0),0.0)
      v[1]=mist.mask(a,vec3(3.875,0.0,0.0),0.0)
      v[2]=mist.mask(a,vec3(4.2,0.0,0.0),0.0)
      a.ellipsoid=true
      v[3]=mist.mask(a,vec3(3.0,0.0,1.5),0.0)
      a.ellipsoid=false
      a.falloff=1.0
      v[4]=mist.mask(a,vec3(0.0),0.0)
      a.falloff=0.0
      a.variation=1.0
      a.wind=vec3(0.5,0.0,0.0)
      for i in 0..320{
        let pt=mist.candidate(a,i,0.0)
        if length(pt-mist.candidate(a,i,16.0))>0.00001{v[5]+=1.0}
        a.coverage=0.0
        v[5]+=mist.mask(a,pt,0.0)
        a.coverage=0.32
        v[6]+=mist.mask(a,pt,0.0)
        a.coverage=0.62
        v[7]+=mist.mask(a,pt,0.0)
        let q=pt*0.44
        let now=mist.mask(a,q,0.0)
        v[8]=max(v[8],abs(now-mist.mask(a,q+a.wind,1.0)))
        v[9]+=abs(now-mist.mask(a,q,1.0))
      }
    }`);
  const a=p.state('main.v');
  assert.ok(Math.abs(a[0]-.65)<1e-5);
  assert.deepEqual(Array.from(a.slice(1,4)),[.5,0,0]);
  assert.ok(Math.abs(a[4]-Math.exp(-1))<1e-5);
  assert.equal(a[5],0);
  assert.ok(a[6]>0 && a[7]>2*a[6] && a[7]<320);
  assert.ok(a[8]<.0001 && a[9]>1);
});
test('sampling alone does not include the volume pass, active records restart every view',()=>{
  const c=compile(mem,src(use+'state x:f32=0.0\non tick(dt){x=mist.density('+air+',vec3(0.0),dt)}'+VIEW));
  assert.equal(c.meta.layout.fog_regions,undefined);
  assert.doesNotMatch(webPage(c),/fn mist_fs|64\*\*3/);
  const v=compile(mem,src(use+'on view(a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)};if a>0.0{for i in 0..3{mist.render('+air+',f32(i))}}}'));
  assert.match(webPage(v),/fn mist_fs/);
  const p=instantiate(v);p.init();
  const off=v.meta.layout.fog_regions.addr>>2;
  for(const a of [.1,.2,0,.3]){p.view(a);assert.equal(p.f32[off],a?3:0);}
});
