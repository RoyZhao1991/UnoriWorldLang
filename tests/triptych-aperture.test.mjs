import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,run} from './util.mjs';
import {aperture,reverseCounterexample} from './triptych-frame/aperture.mjs';
import {forward,target} from './triptych-reference.mjs';
import {reference} from './fold-flux-reference.mjs';
import {probeAt} from './continuation/critical.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {parse} from '../src/parser.mjs';
import {Diags} from '../src/diag.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';

const file=join(ROOT,'tests/triptych-frame/solved/main.wl');
const guard=4e-6;
const inside=(v,[a,b])=>v>=a&&v<=b;

test('Triptych: both interfaces, all three panes, side walls and inverse domain',()=>{
  const proof=aperture({guard});
  assert.ok(proof.safe);
  assert.ok(proof.discriminant[0]>.61&&proof.dz[0]>.79);
  const g=proof.gaps;
  assert.ok(g.aperture>.05167&&g.search>.01454&&g.directBlocked>.08149);
  assert.ok(g.totalInternalReflection>.194&&g.xSide>.90&&g.ySide>.089);
  assert.ok(aperture({x:1.28}).gaps.search<0);
  assert.ok(aperture({hi:.76}).gaps.aperture<0);
  assert.ok(aperture({reverse:true,guard}).gaps.aperture<0);
  // A possible narrower negative-azimuth band, geometry only.
  const narrow=aperture({reverse:true,lo:.48,guard});
  assert.ok(narrow.safe&&narrow.gaps.aperture>.003);
});

test('Triptych: receiver grid, two-word coordinates and four strip boundaries',()=>{
  const f=Math.fround;
  for(const [w,a,b] of [[320,5,38],[1920,31,231],[3840,62,462]]){
    const h=w*9/16,first=Math.floor(h*.028),rows=Math.floor((Math.floor(h*.19)+3)/4);
    const step=2*13.996*Math.tan(.05)/h;
    assert.equal(a,Math.ceil(h/2-.5-.66/step));
    assert.equal(b,Math.floor(h/2-.5-.4/step));
    assert.ok(a>=first&&b<first+4*rows);
    const word=(v,c)=>f(v*f(f(1080/h)*f(c)));
    for(let y=first;y<first+4*rows;y++)for(const x of [0,w/2-1,w/2,w-1]){
      const p=target(x,y,w);
      for(const [j,v] of [2*x+1-w,h-1-2*y].entries()){
        const q=word(v,.00064849853515625)+word(v,4.937458602779013e-9);
        assert.ok(Math.abs(q-p[j])<2e-12);
        const scale=f(h/f(1.400767500848082));
        assert.equal(Math.round(f(f(f(p[j])*scale*(j?-1:1))+((j?h:w)-1)/2))|0,j?y:x);
      }
    }
  }
});

test('Triptych: the imported .wl map and Jacobian match physical rays at ordinary and folded pixels',()=>{
  const proof=aperture({guard});
  for(const [x,y,w,t] of [
    [140,29,320,0],[1372,96,1920,.5000001788139343],
    [3283,125,3840,.01666666753590107],[0,31,1920,Math.PI/1.04],[3839,462,3840,6]
  ]){
    const model=equationModel(file,'project',[t]),p=target(x,y,w);
    const r=reference(x,y,w,t);
    const {roots}=r.complete?r:probeAt(x,y,w,t);
    assert.ok(roots.length>0);
    if(w===320)assert.equal(roots.length,3);
    for(const {exit:[u,v]} of roots){
      const z=forward(u,v,t);
      const [a,b,xx,xy,yx,yy]=model.eval(u-3.6,v-.6);
      assert.ok(Math.hypot(a-p[0],b-p[1])<1e-10);
      assert.ok(Math.hypot(a-z.receiver[0],b-z.receiver[1])<1e-10);
      assert.ok(Math.abs(xx*yy-xy*yx-z.jacobian)<1e-11);
      for(let j=0;j<2;j++)for(const face of ['entry','exit'])assert.ok(inside(z[face][j],proof[face][j]));
    }
  }
});

// Exercise the actual first Plaster fallback predicate in a Wasm tick,
// isolated from the rest of the material. No shader or device is used.
function rejectionPredicate(){
  const source=readFileSync(file,'utf8');
  const material=parse(source,0,new Diags()).find(x=>x.name==='Plaster');
  const branch=material.stages.surface.body.body.find(s=>s.k==='if');
  assert.equal(branch.a.body[0].e.name,'base');
  const condition=source.slice(...branch.c.sp.slice(1));
  const p=run('input p:vec2=vec2(0.0)\ninput phase:f32=0.0\noutput reject:bool=false\non tick(_dt){reject='+condition+'}',0);
  return (v,t)=>{
    p.f32.set(v.slice(0,2),p.meta.state['main.p'].addr>>2);
    p.f32[p.meta.state['main.phase'].addr>>2]=t;
    p.tick();
    return !!p.state('main.reject');
  };
}

test('Triptych: reverse tick 181 has a mathematical exit root with no corresponding Cobalt entry',()=>{
  const {P,t,sides,box,entry,jacobian}=reverseCounterexample();
  assert.ok(sides.every(s=>s>5e-6));
  assert.ok(box[1][0]>.31&&entry[1][1]<.31&&entry[1][0]>.29);
  const [u,v]=box.map(([a,b])=>(a+b)/2);
  const [a,b,xx,xy,yx,yy]=equationModel(file,'project',[t]).eval(u-3.6,v-.6);
  assert.ok(Math.hypot(a-P[0],b-P[1])<1e-10);
  assert.ok(jacobian>.6&&Math.abs(xx*yy-xy*yx-jacobian)<1e-11);
  const c=compile(file,{portable:true}),p=instantiate(c);
  p.init();
  p.key('KeyR',1);
  for(let i=0;i<181;i++)p.tick();
  p.view(0,1920,1080);
  assert.equal(p.state('main.seconds'),t);
  assert.equal(p.f32[c.meta.compute.live[0].inputs[0].addr>>2],t);
  const reject=rejectionPredicate();
  assert.ok(reject(P,t)&&reject(P,7));
  assert.ok(!reject(P,0)&&!reject(P,1));
  assert.ok(reject([1.25,.5],0)&&reject([-1.25,.5],0)&&reject([0,.39],0)&&reject([0,.67],0));
});
