// Double-precision oracle for two optically deep hits behind a white mirror.
// The near surface has unit IOR. The far surface has no scattering. Thus
// neither term needs a precomputed Fresnel table, even for rough highlights.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-deep.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const initial={lights:1,bands:true,drift:0,asymmetry:.125,foam:false,thick:false,clear:false};
const digest=b=>createHash('sha256').update(b).digest('hex');
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>a.map(x=>x/Math.hypot(...a));
const clamp=x=>Math.min(1,Math.max(0,x));
function rise(low,high,x){
  const t=clamp((x-low)/(high-low));
  return t*t*(3-2*t);
}
const day={dir:unit([4,0,-1]),color:[1.8,1.65,1.45],angle:.42};
const back={dir:unit([1.25,0,1]),color:[2.1,4.9,8],angle:0};
const pair=[
  {at:[-1.35,.44,3.504],radius:4,color:[1.9,.43,.17],size:.23},
  {at:[1.35,-.44,3.504],radius:4.5,color:[.15,1.18,1.95],size:.18}
];
const spot=[{at:[0,0,3.504],radius:3,color:[1.8,1.25,.62],size:.09,
  axis:unit([.6,0,1]),cutoff:Math.cos(52*Math.PI/180)}];

// Return pi times the BRDF times N.L. Use the two polarizations of
// dielectric power and the correlated Smith visibility in slope space.
function shine(n,eye,light,angularRadius2){
  const nl=clamp(dot(n,light)),nv=clamp(dot(n,eye));
  if(!nl)return 0;
  const h=unit(eye.map((c,i)=>c+light[i]));
  const nh=clamp(dot(n,h)),vh=clamp(dot(eye,h));
  const ct=Math.sqrt(1-(1-vh*vh)/(1.5*1.5));
  const rs=(vh-1.5*ct)/(vh+1.5*ct),rp=(ct-1.5*vh)/(ct+1.5*vh);
  const power=(rs*rs+rp*rp)/2;
  const finish=.45**4,wave=2*.012;
  const width=Math.min(1,finish+wave+.003+angularRadius2/(8*Math.max(.001,vh)));
  const c2=Math.max(.001,nh*nh);
  const gaussian=Math.exp((1-1/c2)/width)/(width*c2*c2);
  const ggx=width/(1-nh*nh+width*nh*nh)**2;
  const distribution=(wave*gaussian+finish*ggx)/(wave+finish);
  const smith=c=>Math.sqrt(c*c+width*(1-c*c));
  return power*distribution*nl/(2*Math.max(1e-5,nl*smith(nv)+nv*smith(nl)));
}

function water(p,eye,front,state){
  const {bands,drift,lights,foam,thick,clear,asymmetry:g}=state;
  const u=3*p[0]+.03*drift;
  const n=bands&&lights!==3?unit([.18*Math.sin(u+Math.cos(5*p[1])),.15*Math.cos(4*p[1]-u),-1]):[0,0,-1];
  const k=Math.max(-.999,Math.min(.999,g*(1.55-.55*g*g)));
  // IOR=1 gives travel = -eye and F = 0. On the IOR=1.5 surface
  // the dark sky and zero albedo leave only the emitter highlights.
  const phase=l=>(1-k*k)/Math.max(.001,1+k*dot(eye,l))**2;
  const albedo=front&&!clear?[.09/.9,.54/.8,.88]:[0,0,0];
  if(lights===2||lights===3){
    const {dir,color,angle}=lights===2?day:back;
    const cosine=dot(n,dir),nl=clamp(cosine);
    if(foam){
      const diffuse=.64*nl+.09+(thick?.46*.64*(clamp(-cosine)-nl):0);
      return color.map(c=>c*.81*diffuse);
    }
    if(!front){
      const spec=shine(n,eye,dir,Math.tan(angle/2)**2);
      return color.map(c=>c*spec);
    }
    const sun=.25*nl*phase(dir)/(1-eye[2]/Math.max(.1,nl));
    const forward=.19*rise(.56,.96,-dot(eye,dir));
    return color.map((c,i)=>{
      const beam=Math.exp(-.72*[.9,.8,1][i]);
      return c*albedo[i]*(sun+forward*beam*(1-beam));
    });
  }
  const rgb=[0,0,0];
  for(const lamp of lights===1?pair:spot){
    const delta=lamp.at.map((x,i)=>x-p[i]),r2=dot(delta,delta),l=unit(delta);
    if(r2>=lamp.radius**2)continue;
    const cone=lamp.axis?rise(lamp.cutoff,.75*lamp.cutoff+.25,-dot(lamp.axis,l)):1;
    const intensity=cone*(1-(r2/lamp.radius**2)**2)**2/(r2+.35);
    // Both emitters lie between the sheets. The near surface therefore
    // sees volume scattering from behind, even without a visible glint.
    const spec=front?0:foam?.81*clamp(dot(n,l)):shine(n,eye,l,lamp.size**2/(r2+lamp.size**2+1e-6));
    for(let i=0;i<3;i++){
      rgb[i]+=lamp.color[i]*intensity*(spec+(foam?0:albedo[i]*phase(l)/8));
    }
  }
  return rgb;
}

// Each aperture covers a nested subset of the same four MSAA samples.
// Use integer conic bands and IEEE round-to-even at the half steps.
function coverage(dx,dy,side,level,{bands,drift}){
  if(bands){
    const x=2*dx-side*(72+2*drift),y=400+side*2*dy;
    const stripe=Math.floor((Math.floor(x*x/5)+128*y)/1440)%10;
    level+=.25*(3-Math.abs(stripe-5));
  }
  const t=4*clamp(level),lo=Math.floor(t);
  return [0,1,9,13,15][t-lo===.5?lo+(lo&1):Math.round(t)];
}
function expected(x,y,state){
  // At z=0 the white reflector offsets the origin by .004. Unfolding
  // the path gives a virtual eye at z=-1.996, facing positive Z.
  const dx=x-159.5,dy=89.5-y,u=dx/180,v=dy/180;
  const eye=unit([-u,-v,-1]);
  const front=state.lights===3?15:coverage(dx,dy,1,state.first,state);
  const rear=coverage(dx,dy,-1,state.second,state);
  const first=front&&water([5*u,5*v,3.004],eye,true,state);
  if(front===15)return first;
  const second=(rear&~front)&&water([6*u,6*v,4.004],eye,false,state);
  const a=Math.exp(-.12*((8*u+2.3)**2+(8*v-.8)**2));
  const b=Math.exp(-.10*((8*u-2.8)**2+(8*v+1.5)**2));
  const plate=[.012+.83*a+.04*b,.025+.27*a+.34*b,.09+.08*a+.78*b];
  const result=[0,0,0];
  for(const bit of [1,2,4,8]){
    const sample=bit&front?first:bit&rear?second:plate;
    for(let i=0;i<3;i++)result[i]+=.25*sample[i];
  }
  return result;
}
async function measure(t,p,kind,state,action=null){
  const {first,second}=state;
  if(action){await p.key(action,true);await p.key(action,false);}
  await p.ev('wl.io.write('+JSON.stringify({first,second})+');wl.step(1)');
  const frame=await linearFrame(p,[0,0,320,180]);
  const hash=digest(frame.rgba),hdr=digest(new Float32Array(frame.hdr));
  checkLinear(t,frame,(x,y)=>expected(x,y,state),{kind,action,...state,hash,hdr},320*180*3);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return {hash,hdr};
}

test('07.03 deep hits resolve scattering, highlights and independent holes without leaking the plate',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const state={...initial};
    function view(kind,action=null,patch={},first=.5,second=.5){
      Object.assign(state,patch);
      return measure(t,p,kind,{...state,first,second},action);
    }
    const opening=await view('opening');
    assert.notDeepEqual(await view('shift','ArrowRight',{drift:8}),opening);
    assert.deepEqual(await view('return','ArrowLeft',{drift:0}),opening);
    const half=await view('flat','Space',{bands:false});
    assert.deepEqual(await view('nested',null,{},.5,0),half);
    const plate=await view('plate',null,{},0,0);
    const spec=await view('glint',null,{},0,1);
    const scatter=await view('back-lamps',null,{},1,0);
    assert.notDeepEqual(plate,spec);
    assert.notDeepEqual(scatter,spec);
    assert.deepEqual(await view('ties-even',null,{},.125,.875),spec);
    assert.deepEqual(await view('ties-half',null,{},.375,.625),half);
    await view('overlap',null,{},.25,.75);
    await view('spot','Digit4',{lights:4},0,1);
    const sun=await view('sun','Digit2',{lights:2},1,0);
    await view('sun-glint',null,{},0,1);
    assert.notDeepEqual(await view('phase','ArrowDown',{asymmetry:0},1,0),sun);
    await view('negative','ArrowDown',{asymmetry:-.125},1,0);
    const foam=await view('foam','KeyF',{foam:true},1,0);
    assert.notDeepEqual(await view('membrane','KeyT',{thick:true},1,0),foam);
    await view('no-foam','KeyF',{foam:false},1,0);
    const black=await view('zero-loss','KeyD',{clear:true},1,0);
    assert.equal(black.hdr,digest(new Float32Array(320*180*3)));
    await view('zero-loss-holes',null,{},.5,0);
    assert.deepEqual(await view('dark-crest','Digit3',{lights:3}),black);
    assert.notDeepEqual(await view('crest','KeyD',{clear:false}),black);
    assert.deepEqual(await view('reset','KeyR',initial),opening);
  });
});

test('07.03 unmasked deep water in a sampled traversal still obeys the single-scattering limit',async t=>{
  const run=await harness(t);
  const unmasked=source.replace(',coverage:aperture','').replace('rayMedia:true','rayMedia:true,rayRoughSamples:2');
  await run({source:unmasked},async p=>{
    const state={...initial,bands:false,first:1,second:1};
    await measure(t,p,'sampled',state,'Space');
    await measure(t,p,'sampled-sun',{...state,lights:2},'Digit2');
  });
});
