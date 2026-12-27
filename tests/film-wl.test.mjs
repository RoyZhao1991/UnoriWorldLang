// Establish the geometry in the emitted program, independently of the GPU
// measurements. Distances below refer to the visible front of each card.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {shutterSupport,apertureReference,neutralCode} from './film-wl-reference.mjs';

function near(a,b,eps=1e-4){assert.ok(Math.abs(a-b)<eps,a+' vs '+b);}
function stage(id){
  const c=compile(join(ROOT,'acceptance/08',id+'.wl'),{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  assert.ok(webPage(c).includes('createCinema('));
  const p=instantiate(c);p.init();
  const at=key=>c.meta.layout[key].addr/4;
  function frame(){
    p.X.view(0,384,216);
    const f=p.f32.slice(at('frame'),at('frame')+19);
    const slots=p.f32.slice(at('insts'),at('insts')+16*24);
    const card=id=>{
      const v=slots.slice(16*id,16*id+16);
      const z=v[2]+v[10];
      const row=i=>f[i]*v[0]+f[i+1]*v[1]+f[i+2]*z+f[i+3];
      const depth=row(12);
      return {x:192*(1+row(0)/depth),y:108*(1-row(4)/depth),depth,v};
    };
    return {card,eye:f.slice(16,19)};
  }
  return {frame,advance:()=>{p.tick();return frame();},settings:c.meta.cinema};
}

test('08.01 exactly one moving camera, stationary geometry and no temporal AA',()=>{
  const s=stage('08.01'),a=s.frame(),b=s.advance();
  assert.equal(s.settings.taa,0);near(b.eye[0]-a.eye[0],.8);
  assert.deepEqual(b.card(0).v,a.card(0).v);near(b.card(0).x-a.card(0).x,-16);
});
test('08.02 the three rigid slots move +16, 0 and -16 pixels independently',()=>{
  const s=stage('08.02'),a=s.frame(),b=s.advance();
  assert.equal(s.settings.taa,0);assert.deepEqual(a.eye,b.eye);
  for(let i=0;i<3;i++){
    near(b.card(i).x-a.card(i).x,16*(1-i));near(b.card(i).y,54*(i+1));
    assert.deepEqual(b.card(i).v.slice(1),a.card(i).v.slice(1));
  }
});
test('08.03 signed optical radii and foreground depth from compiled geometry',()=>{
  const s=stage('08.03'),a=s.frame(),{focus,aperture}=s.settings;
  for(let i=0;i<3;i++){
    near(a.card(i).x,64+128*i);
    near(aperture*(1-focus/a.card(i).depth),12*(i-1));
  }
  near(a.card(3).depth,focus);near(a.card(3).x,320);near(a.card(3).y,161);
});
test('08.04 highlight and dim reference share a column',()=>{
  const s=stage('08.04'),a=s.frame();
  near(a.card(0).x,a.card(1).x);assert.ok(a.card(0).v[12]>1&&a.card(1).v[12]<1);
});
test('08.05 prescribed subpixel motion has 32 equal displacements with zero shutter',()=>{
  const s=stage('08.05');near(s.settings.shutter,0);
  for(let k=0;k<=32;k++){
    const a=k===0?s.frame():s.advance();
    near(a.card(0).x,92+k*6.25);near(a.card(0).y,108);
  }
});
test('08.06 twelve stops of linear range survive in the compiled instance values',()=>{
  const a=stage('08.06').frame();
  for(let i=0;i<12;i++){
    const v=a.card(i*2);near(v.x,27+30*i);near(v.v[12],2**(i-7));
  }
});


test('08.01–02 dense temporal integration preserves area and locates each shutter edge',()=>{
  for(const dx of [-16,0,16])for(const duration of [.5,1,2]){
    const r=shutterSupport(dx,duration);
    near(r.total,40);near(r.centroid,0);
    assert.equal(r.support,40+Math.abs(dx)*duration);
    assert.ok(r.support-r.aboveTwoPercent<=2);
  }
});

test('08.03 hexagonal aperture integral matches analytic area and second moment',()=>{
  const r=apertureReference(12);
  near(r.area,3*Math.sqrt(3)*12**2/2,1.5);
  near(r.rms,Math.sqrt(5*12**2/12+2.5**2/2),.03);
  near(r.outer,14.5,.1);
});

test('08.06 display mapping conserves the one-stop offset on the neutral ladder',()=>{
  const codes=Array.from({length:12},(_,i)=>neutralCode(2**(i-7),-1));
  for(let i=1;i<codes.length;i++){
    assert.ok(codes[i]>codes[i-1]);
    assert.equal(codes[i],neutralCode(2**(i-8),0));
  }
});
