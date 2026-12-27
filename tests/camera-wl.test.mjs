// Real .wl programs. The harness drives only time, reads results, and
// compares the compiler's camera matrices against double-precision geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,build} from './util.mjs';

function program(id){
  const c=compile(resolve(ROOT,'acceptance',id.slice(0,2),id+'.wl'),{verify:validate});
  assert.equal(c.proof.ok,true);
  const p=instantiate(c);p.init();
  const key=k=>id+'.'+k;
  const at=k=>p.meta.layout[k].addr>>2;
  function addressed(){
    const a=p.meta.state[key('eye')].addr>>2;
    const cell=Array.from(p.i32.subarray(a,a+3));
    const local=p.f32.subarray(a+3,a+6);
    assert.ok(local.every(x=>x>=-.5&&x<.5));
    return {cell,local};
  }
  function project(point){
    const f=p.f32,base=at('frame');
    const dot=j=>point.reduce((s,x,i)=>s+x*f[base+j+i],f[base+j+3]);
    const z=dot(12);
    return [1920*(1+dot(0)/z),1080*(1-dot(4)/z),z,dot(8)/z];
  }
  return {p,read:k=>p.state(key(k)),project,addressed,at};
}
const smooth=u=>u*u*u*(10+u*(6*u-15));
const refScale=(k,u)=>1e4*10**(k*(smooth(u)-1));
const focal=1080*Math.sqrt(3);
const {sin,cos,PI,hypot}=Math;
function check(mx,bounds){
  console.log(JSON.stringify(mx));
  for(const [k,v]of Object.entries(bounds))assert.ok(mx[k]<v,k+' '+mx[k]+' >= '+v);
}
function observer(){
  const m={rebases:0};let last;
  function max(k,x){m[k]=Math.max(m[k]??0,Math.abs(x));}
  function sample({cell,local},origin,expect,unit){
    if(last&&last.some((v,i)=>v!==cell[i]))m.rebases++;
    last=cell;
    cell.forEach((v,i)=>max('eyeError',(v-origin[i]+local[i])/unit-expect[i]));
  }
  return {m,max,sample};
}

test('03.03 micro to city and back, continuous LOD, projected depth and 4K camera coordinates',()=>{
  const {p,read,addressed,project,at}=program('03.03');
  const {m,max,sample}=observer();
  let prev=Math.fround(1e-6),layers;
  const seen=new Set(),forward=[];
  for(let i=0;i<=2880;i++){
    p.view(0,3840,2160);
    const j=Math.min(i,2880-i),scale=read('metres'),oct=read('stop'),fade=read('fade');
    assert.equal(read('n'),i%2880);
    assert.ok(fade>=0&&fade<=1);
    if(i<=1440)forward.push(scale);else assert.equal(scale,forward[j]);
    seen.add(oct);
    max('scaleError',scale/refScale(10,j/1440)-1);
    max('reverse',Math.max(0,(i<=1440?prev/scale:scale/prev)-1));
    prev=scale;
    sample(addressed(),[240000000,-120000000,95000000],[0,0,4],scale);
    const v=read('image');
    max('unitError',v[7]*scale-1);
    const center=project(v.slice(0,3)),probe=project(read('witness'));
    max('depth',center[2]-4);max('depth',probe[2]-3.25);
    max('pixels',probe[0]-(1920+focal*1.25/3.25));
    max('pixels',probe[1]-1080);max('pixels',center[0]-1920);max('pixels',center[1]-1080);
    assert.ok(probe[3]>center[3]&&center[3]>0&&probe[3]<1);
    assert.ok(p.i32[at('n_visible')]>=5);
    const weights=new Map([[oct,1-fade],[oct+1,fade]]);
    if(layers)for(const k of new Set([...weights.keys(),...layers.keys()]))
      max('contrastStep',(weights.get(k)??0)-(layers.get(k)??0));
    layers=weights;
    p.tick();
  }
  assert.ok(m.rebases>500);assert.equal(seen.size,34);
  check(m,{depth:1e-5,pixels:.005,scaleError:.000005,reverse:1e-10,eyeError:1e-5,unitError:1e-6,contrastStep:.07});
});

test('06.08 high-speed dive, rolling through both poles, rebasing and near/far parallax',()=>{
  const {p,read,addressed,project}=program('06.08');
  const {m,max,sample}=observer();
  let last,old,highSpeed=0;
  for(let i=0;i<=1440;i++){
    p.view(0,3840,2160);
    const a=i*2*PI/480,b=i*2*PI/180;
    const scale=read('metres'),where=addressed(),direction=[0,-sin(a),-cos(a)];
    const eye=where.cell.map((v,k)=>v+where.local[k]);
    if(old)highSpeed=Math.max(highSpeed,120*hypot(...eye.map((v,k)=>v-old[k])));
    old=eye;
    max('scaleError',scale/refScale(7,Math.min(i,1440-i)/720)-1);
    sample(where,[240000000,-37000000,8000000],direction.map(v=>-4*v),scale);
    const q=read('attitude');
    max('norm',hypot(...q)-1);
    // A meridian has no twist. Its exact frame is Rx(-pitch) Rz(-roll).
    const ideal=[-sin(a/2)*cos(b/2),-sin(a/2)*sin(b/2),-cos(a/2)*sin(b/2),cos(a/2)*cos(b/2)];
    max('rotation',hypot(...q.map((v,k)=>v-ideal[k])));
    if(last)max('stepRadians',4*Math.asin(hypot(...q.map((v,k)=>v-last[k]))/2));
    last=q;
    for(const [name,[x,y,z]] of [['left',[-1.1,.3,.68]],['right',[1.1,-.35,-.68]]]){
      const point=read(name),screen=project(point);
      const h=y*cos(a)-z*sin(a),d=4-y*sin(a)-z*cos(a);
      max('pixels',screen[0]-(1920+focal*(x*cos(b)-h*sin(b))/d));
      max('pixels',screen[1]-(1080-focal*(x*sin(b)+h*cos(b))/d));
      max('depth',screen[2]-d);
      assert.ok(screen[3]>0&&screen[3]<1);
    }
    p.tick();
  }
  m.highSpeed=highSpeed;
  assert.ok(highSpeed>1e4&&m.rebases>500);
  check(m,{norm:1e-6,rotation:.00005,stepRadians:.039,pixels:.1,depth:.00005,eyeError:.00001,scaleError:.00005});
});

const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
test('06.01 measured distance along the 3D path tracks its normalized parameter',()=>{
  const {p,read}=program('06.01');
  let previous=read('eye'),length=0;
  const samples=[0];
  assert.deepEqual(previous,[-3,-1,5]);
  for(let i=0;i<480;i++){
    p.tick();p.view(0);
    const current=read('eye');
    length+=hypot(...current.map((x,k)=>x-previous[k]));
    samples.push(length);previous=current;
  }
  assert.deepEqual(previous,[4,2,3]);
  near(length,read('railLength'),.007);
  assert.ok(Math.max(...samples.map((s,i)=>Math.abs(s/length-i/480)))<.001);
});

test('06.02 acceleration prediction improves on linear extrapolation and tracking follows with inertia',()=>{
  const {p,read}=program('06.02');
  let linear=0,predicted=0,lag=0;
  for(let i=0;i<720;i++){
    p.tick();p.view(0);
    const correct=4*sin(read('t')+.125),target=read('target'),lead=read('ahead')[0];
    linear+=Math.abs(correct-(target[0]+target[3]*.125));
    predicted+=Math.abs(correct-lead);
    if(i>120)lag=Math.max(lag,Math.abs(read('eye')[0]-lead));
  }
  assert.ok(predicted/linear<.05);
  assert.ok(lag<.04&&lag>0);
});

test('06.03 screen position and apparent height at three aspect ratios',()=>{
  const {p,read,project}=program('06.03');
  for(let i=0;i<240;i++){
    p.tick();
    for(const [w,h] of [[3840,2160],[1080,1920],[720,720]]){
      p.view(0,w,h);
      // project() uses a 3840 by 2160 readout of normalized coordinates.
      const [x,y]=project([0,0,0]);
      near(x/3840,read('uv')[0]);near(y/2160,read('uv')[1]);
      near((project([0,-.5,0])[1]-project([0,.5,0])[1])/2160,read('coverage'));
    }
  }
});

test('06.04 inertial handoff accelerates and brakes without a velocity discontinuity',()=>{
  const {p,read}=program('06.04');
  let prev=0,peak=0;
  for(let i=1;i<=960;i++){
    p.tick();p.view(0);
    const [x,,,vx]=read('eye');
    assert.ok(Math.abs(vx-prev)<.06);
    if(i===120)assert.ok(x<0&&vx>3);
    if(i===240||i===720)near(read('target')[3],0);
    if(i===470||i===950){near(vx,0,.0001);near(x,i===470?2:-2,.0001);}
    peak=Math.max(peak,Math.abs(vx));prev=vx;
  }
  assert.ok(peak>3.7&&peak<4.1);
});

test('06.05 swept movement cannot tunnel through an occluder or leave a blocked target',()=>{
  const {p,read}=program('06.05');
  near(read('contact')[2],4.1,.001);
  const distance=(a,b)=>{
    const d=a.map((x,k)=>b[k]-x),o=[a[0],a[1],a[2]-3];
    const u=Math.min(1,Math.max(0,-d.reduce((s,x,i)=>s+x*o[i],0)/Math.max(1e-12,hypot(...d)**2)));
    return hypot(...d.map((x,i)=>o[i]+u*x));
  };
  let prev=read('eye'),shortened=0;
  for(let i=1;i<=720;i++){
    p.tick();p.view(0);
    const eye=read('eye');
    assert.ok(distance(eye,prev)>1.09999, 'movement '+i);
    assert.ok(distance([0,0,0],eye)>1.09999, 'line of sight '+i);
    if(eye[2]<read('wish')[2]-.001)shortened++;
    if(i===180||i===540)near(eye[2],1.9,.001);
    if(i===360||i===720)near(eye[0],i===360?2.8:-2.8);
    prev=eye;
  }
  assert.ok(shortened>200&&shortened<620);
});

test('06.06 axial subject depth and focal length drive real grade and projection',()=>{
  const {p,read,at}=program('06.06');
  let focus=6,focalLength=35;
  const blend=1-Math.exp(-.1);
  for(let i=0;i<720;i++){
    p.tick();p.view(0);
    focus+=(-read('subject')[2]-focus)*blend;
    focalLength+=(35+8*sin(.5*read('t'))-focalLength)*blend;
    const [actual,mm]=read('lens');
    near(focus,actual,.00002);near(mm,focalLength,.0001);
    near(p.f32[at('frame')+101],actual);
    near(p.f32[at('frame')+5],mm/12,.0002);
  }
});

test('06.07 both objects remain in the frame through portrait and landscape handoffs',()=>{
  const {p,read,project}=program('06.07');
  let prev=-2;
  for(let i=1;i<=960;i++){
    p.tick();
    const [x]=read('mixPoint');
    assert.ok(Math.abs(x-prev)<.012);
    if(i===480||i===960)near(x,i===480?1.8:-2);
    prev=x;
    for(const [w,h] of [[1920,1080],[1080,1920]]){
      p.view(0,w,h);
      for(const [cx,cy,cz,r] of [[-2,-.4,0,.65],[1.8,.3,-.4,.86]]){
        for(const s of [-1,1])for(const t of [-1,1]){
          const [u,v]=project([cx+s*r,cy+t*r,cz+r]);
          assert.ok(u>=0&&u<=3840&&v>=0&&v<=2160);
        }
      }
    }
  }
});

test('06.05 open, stationary and unreachable boom cases preserve the original sweep contract',()=>{
  const c=build(`use r from "std/rigcam"
    state still:vec3=vec3(0.0)
    state open:vec3=vec3(0.0)
    state blocked:vec3=vec3(0.0)
    state nearest:vec3=vec3(0.0)
    on start{
      let a=vec3(3.0,0.0,4.0)
      let b=vec3(3.0,0.0,6.0)
      let obstacle=r.Ball{center:vec3(0.0),radius:1.0}
      still=r.avoid(a,a,b,obstacle,0.1)
      open=r.avoid(a,b,vec3(3.0,0.0,-8.0),obstacle,0.1)
      let far=vec3(0.0,0.0,-8.0)
      let origin=vec3(0.0,0.0,8.0)
      blocked=r.avoid(origin,far,far,obstacle,0.1)
      nearest=r.sweep(origin,far,obstacle,0.1)
    }`,{verify:validate});
  assert.equal(c.proof.ok,true);
  const p=instantiate(c);p.init();
  assert.deepEqual(p.state('main.still'),[3,0,4]);
  assert.deepEqual(p.state('main.open'),[3,0,6]);
  assert.deepEqual(p.state('main.blocked'),p.state('main.nearest'));
  near(p.state('main.blocked')[2],1.1,.001);
});

test('03.03 a long zoom is monotone in both directions and preserves the exact endpoints',()=>{
  const c=build(`use p from "std/planet"
    state n:i32=0
    state up:f32=0.000001
    state down:f32=10000.0
    on tick(_dt){
      n+=1
      let u=f32(n)/1440.0
      up=p.units(0.000001,10000.0,u)
      down=p.units(10000.0,0.000001,u)
    }`);
  const p=instantiate(c);p.init();
  let up=p.state('main.up'),down=p.state('main.down');
  for(let i=0;i<1440;i++){
    p.tick();
    const u=p.state('main.up'),d=p.state('main.down');
    assert.ok(u>=up&&d<=down,'reversal on frame '+(i+1));up=u;down=d;
  }
  assert.equal(up,10000);assert.equal(down,Math.fround(.000001));
});
