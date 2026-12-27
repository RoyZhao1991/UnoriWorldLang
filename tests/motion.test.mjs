import test from 'node:test';
import assert from 'node:assert/strict';
import {run,diagnose} from './util.mjs';
import {traceMask,distribute,outlineModule} from '../src/outline.mjs';

const setup=`use m from "std/motion"
use a from "std/basin" with {NX:81,NZ:57,DX:0.09,SPRAY:100}
const water:a.Liquid=a.Liquid{}
state t:f32=0.0
`;
const near=(x,y,epsilon=1e-5)=>assert.ok(Math.abs(x-y)<epsilon, x+' versus '+y);
test('body impulse uses the impact arm, torque and mass independently of the medium',()=>{
  const p=run(`use m from "std/motion"
    state b:m.Body=m.REST
    on start{
      let force=m.apply(m.Impulse{},vec3(1.0,0.0,0.0),vec3(0.0,2.0,0.0))
      b=m.integrate(m.box(vec3(0.0),vec3(2.0,1.0,1.0),1.0),force,vec3(0.0),0.1)
    }`,0);
  const b=p.state('main.b');
  near(b[4],1);near(b[1],0.1);near(b[12],2.4);near(Math.hypot(...b.slice(6,10)),1);
});
test('swept entry and exit displace opposite volumes, including a full traversal in one tick',()=>{
  const p=run(setup+`
    state entry:a.Contact=a.Contact{}
    state exit:a.Contact=a.Contact{}
    state slow:a.Contact=a.Contact{}
    state dry:a.Contact=a.Contact{}
    state submerged:a.Contact=a.Contact{}
    on start{
      let top=vec3(0.0,0.25,0.0)
      slow=a.sweep(vec3(0.0),vec3(0.0,0.001,0.0),0.2,1.0,0.1,0.02,water)
      dry=a.sweep(top,top*2.0,0.2,1.0,0.1,0.02,water)
      submerged=a.sweep(-top,-top*2.0,0.2,1.0,0.1,0.02,water)
      entry=a.sweep(top,-top,0.2,1.0,0.1,0.02,water)
      exit=a.sweep(-top,top,0.2,1.0,0.1,0.02,water)
    }`,0);
  const e=p.state('main.entry'),x=p.state('main.exit');
  near(e[1],4*Math.PI/3*0.2**3);near(x[1],-e[1]);
  assert.ok(e[3]>0 && x[3]<0);
  for(const k of ['entry','exit','slow','dry','submerged']){
    const n=p.i32[(p.meta.state['main.'+k].addr>>2)+5];
    assert.equal(n>0,['entry','exit'].includes(k));
  }
});
test('buoyancy, rotation, spray retirement and equilibrium for different geometries',()=>{
  const p=run(setup+`
    const extent:vec3=vec3(1.25,0.35,0.6)
    state b:m.Body=m.REST
    state c:m.Body=m.REST
    on start{
      b=m.box(vec3(1.3,1.62,0.0),extent,520.0)
      b.rot=axis_angle(vec3(0.0,0.0,1.0),0.42)
      c=m.sphere(vec3(-1.3,1.32,0.0),0.32,500.0)
    }
    on tick(dt){
      t+=dt
      b=a.floatBox(b,extent,t,dt,water)
      c=a.floatSphere(c,0.32,t,dt,water)
      a.simulate(t,dt,water)
    }`,0);
  let peak=0,spin=0;
  for(let i=0;i<900;i++){
    p.tick();peak=Math.max(peak,p.state('main.a.mist.live'));
    spin=Math.max(spin,Math.abs(p.state('main.b')[12]));
  }
  assert.ok(spin>0.2 && peak>0 && peak<=100);
  assert.equal(p.state('main.a.mist.live'),0);
  near(p.state('main.c')[1],0,0.008);
  near(p.state('main.c')[4],0,0.009);
  near(p.state('main.b')[8],0,0.03);
  near(p.state('main.a.cells').reduce((s,x,i)=>i%4===0?s+x:s,0),0,0.001);
});
test('splash capacity forwarded separately, no state leaks, motion with disabled spray',()=>{
  const p=run(setup+`use b from "std/basin" with {SPRAY:3}
    state silent:a.Contact=a.Contact{}
    on start{
      let top=vec3(0.0,0.39,0.0)
      silent=a.sweep(top,-top,0.35,1.0,1.0,0.05,a.Liquid{splash:0.0})
      b.sweep(top,-top,0.35,1.0,1.0,0.05,b.Liquid{})
    }`,0);
  assert.equal(p.state('main.a.mist.live'),0);
  assert.equal(p.state('main.b.mist.live'),3);
  assert.equal(p.state('main.b.mist.items').length,27);
  assert.ok(p.state('main.a.q').some(x=>x!==0));
  assert.ok(diagnose('use a from "std/basin" with {SPRAY:0}\non view(_a){}').some(d=>d.code==='E0211'));
});
test('the same current advects foam and the carrier waves, and drags a floating body',()=>{
  const p=run(setup+`
    const w:a.Liquid=a.Liquid{current:vec2(0.64,0.0),frequency:0.8}
    state drift:f32=0.0
    state wavelength:f32=0.0
    state error:f32=0.0
    on start{
      wavelength=a.wavelength(w)
      error=a.waterline(w.current,1.0,w)-a.waterline(vec2(0.0),1.0,a.Liquid{frequency:0.8})
      let sphere=m.sphere(vec3(0.0),0.2,500.0)
      let b=a.floatSphere(sphere,0.2,0.016,0.016,w)
      drift=b.velocity.x
      a.push(vec2(0.0),0.23,0.0,vec2(0.0),1.0)
    }
    on tick(dt){t+=dt;a.simulate(t,dt,w)}`,30);
  near(p.state('main.wavelength'),9.81/(2*Math.PI*0.8**2));
  near(p.state('main.error'),0);
  assert.ok(p.state('main.drift')>0);
  const c=p.state('main.a.cells');
  let sum=0,u=0;
  for(let i=3;i<c.length;i+=4){sum+=c[i];u+=c[i]*(((i>>2)%81)-40)*0.09;}
  near(u/sum,0.32,0.02);
});
test('guidance admits natural, damped and strict endpoints, including a moving release',()=>{
  const p=run(`use m from "std/motion"
    state k:m.Point=m.Point{pos:vec3(0.0)}
    state soft:m.Point=m.Point{pos:vec3(0.0)}
    on start{
      let goal=vec3(5.0,7.0,0.0)
      let v=vec3(2.0,0.0,0.0)
      let g=vec3(0.0,-10.0,0.0)
      soft=m.guide(k,goal,v,g,0.7,5.0,0.1)
      k=m.guide(k,goal,v,g,1.0,5.0,0.1)
      k=m.guide(k,vec3(-100.0),vec3(0.0),g,0.0,5.0,0.1)
    }`,0);
  const k=p.state('main.k'),soft=p.state('main.soft');
  near(k[0],5.2);near(k[1],6.9);near(k[3],2);near(k[4],-1);
  assert.ok(soft[1]>0 && soft[1]<7);
});
test('baked contours retain holes, separate diagonal islands and wrap independently in either direction',()=>{
  const loops=traceMask([1,1,1,0,1,0,1,0,1,1,1,0,0,0,0,1],4,4);
  assert.equal(loops.length,3);
  const pts=distribute(loops,96);
  assert.equal(pts.length,96);
  assert.throws(()=>distribute(loops,8));
  const p=run(`use path from "mark.wl"
    state error:f32=0.0
    on start{
      for i in 0..path.COUNT{
        let j=path.next(i)
        error+=length(path.point(i,7.25)-path.point(j,6.25))
        error+=length(path.point(i,-1.0)-path.point(j,-2.0))
      }
    }`,0,{}, {'mark.wl':outlineModule(pts)});
  near(p.state('main.error'),0);
});

test('catalog exposes field types and defaults directly from the motion and medium modules',async()=>{
  const {catalog}=await import('../src/catalog.mjs');
  const liquid=catalog('basin.Liquid')[0].exports.find(x=>x.name==='Liquid').fields;
  assert.equal(liquid.density.default,'1000.0');
  assert.equal(liquid.current.type,'vec2');
  assert.equal(liquid.frequency.default,'0.0');
  const body=catalog('motion.Body')[0].exports.find(x=>x.name==='Body').fields;
  assert.equal(body.mass.required,true);
  assert.equal(body.rot.default,'NO_ROTATION');
});

test('the offline sample gathers, locks, releases and replays the very same splash', async()=>{
  const {compile}=await import('../src/compile.mjs');
  const {instantiate}=await import('../wl.mjs');
  const {ROOT}=await import('./util.mjs');
  const p=instantiate(compile(ROOT+'/examples/confluence/main.wl'));p.init();
  const tick=n=>{for(let i=0;i<n;i++)p.tick();};
  const press=k=>{p.key(k,1);p.key(k,0);};
  tick(306);assert.equal(p.state('main.weight'),1);
  const points=p.state('main.cloud');
  assert.ok(points.every(Number.isFinite) && points.some((x,i)=>i%6===1 && x>2.5));
  tick(166);
  assert.equal(p.state('main.weight'),0);
  assert.ok(p.state('main.cloud').every((x,i)=>i%6!==1 || x<0.2));
  press('Digit2');tick(51);
  const a=p.state('main.pool.mist.items');
  assert.ok(p.state('main.pool.mist.live')>0);
  const grid=Array.from(p.state('main.pool.cells'));
  press('Space');
  for(let layer=0;layer<4;layer++){
    press('KeyF');press('KeyL');tick(2);
    assert.equal(p.state('main.effects'),layer);
    assert.deepEqual(Array.from(p.state('main.pool.cells')),grid);
    assert.deepEqual(p.state('main.pool.mist.items'),a);
  }
  press('KeyF');press('KeyL');
  press('KeyR');tick(51);assert.deepEqual(p.state('main.pool.mist.items'),a);
  assert.deepEqual(Array.from(p.state('main.pool.cells')),grid);
  press('Digit3');tick(306);
  assert.equal(p.state('main.weight'),1);
  assert.deepEqual(p.state('main.cloud'),points);
});

test('submerged motion couples velocity and depth to conservative surface flux without spray',()=>{
  const p=run(setup+`
    state peaks:[f32;6]=[0.0;6]
    state volume:f32=0.0
    state spray:i32=0
    on start{
      for i in 0..6{
        a.reset()
        let y=if i==2{-1.3}else{-0.15}
        let dx=if i==3{0.0}else{if i==1{0.02}else{0.01}}
        let w=a.Liquid{current:vec2(if i==4{0.5}else{0.0},0.0),drag:if i==5{0.0}else{1.0}}
        let hit=a.sweep(vec3(0.0,y,0.0),vec3(dx,y,0.0),0.1,1.0,0.02,0.02,w)
        spray+=hit.emitted
        a.advance(0.02)
        for j in 0..21{for k in 0..21{
          let q=a.height(vec2(f32(j-10),f32(k-10))*0.09)
          peaks[i]=max(peaks[i],abs(q))
          volume+=q
        }}
      }
    }`,0);
  const [slow,fast,deep,still,carried,dragless]=p.state('main.peaks');
  assert.ok(fast>slow && slow>0 && deep<slow*0.05);
  near(still,0);near(carried,0);near(dragless,0);near(p.state('main.volume'),0);
  assert.equal(p.state('main.spray'),0);
});
test('point contact broad phase matches displaced waterline and extinction follows the same liquid',()=>{
  const p=run(setup+`
    state misses:i32=0
    state outside:f32=0.0
    state depth:f32=0.0
    state loss:vec3=vec3(0.0)
    on start{
      let w=a.Liquid{level:0.25,frequency:0.65,steepness:0.14,turbidity:2.0,current:vec2(-0.3,0.4)}
      a.push(vec2(0.4),0.42,0.42,vec2(0.0),0.0)
      a.advance(0.02)
      for k in 0..512{
        let u=f32(k)*0.074
        let p=vec3(sin(u)*1.7,sin(u*0.35)+0.25,cos(u)*1.8)
        let y=a.waterline(p.xz,u,w)
        if a.submerged(p,u,w)!=(p.y<=y){misses+=1}
        if !a.submerged(vec3(p.x,y,p.z),u,w){misses+=1}
      }
      outside=a.immersion(vec3(0.0,1.0,0.0),0.0,w).depth
      let m=a.immersion(vec3(0.0,-1.0,0.0),0.0,w)
      loss=m.scattering
      depth=m.depth-a.waterline(vec2(0.0),0.0,w)
    }`,0);
  assert.equal(p.state('main.misses'),0);near(p.state('main.outside'),0);near(p.state('main.depth'),1);
  near(p.state('main.loss')[1],0.284);
});

test('a silent impact sends a pressure wave outward, bounded by available momentum',()=>{
  const p=run(setup+`
    state trough:[f32;2]=[0.0;2]
    state crest:[f32;2]=[0.0;2]
    state late:[f32;2]=[0.0;2]
    on start{
      let w=a.Liquid{splash:0.0}
      for i in 0..2{
        a.reset()
        let mass=if i==0{0.052}else{26.0}
        a.contact(vec3(0.0,0.12,0.0),vec3(0.0,0.06,0.0),0.24,1.0,mass,0.02,0.02,w)
        a.advance(0.02)
        trough[i]=a.height(vec2(0.0))
        for j in 0..7{crest[i]=max(crest[i],a.height(vec2(0.09*f32(j),0.0)))}
        for j in 0..17{
          a.advance(0.02)
          late[i]=max(late[i],a.height(vec2(0.9,0.0)))
        }
      }
    }`,0);
  const [light,heavy]=p.state('main.trough');
  assert.ok(heavy<light && light<0);
  for(const key of ['crest','late']){
    const [a,b]=p.state('main.'+key);
    assert.ok(b>a && a>0);
  }
  assert.equal(p.state('main.a.mist.live'),0);
  near(p.state('main.a.cells').reduce((sum,x,i)=>i%4===0?sum+x:sum,0),0);
});

test('a tilted cube keeps a roll lever even when the axes have equal length',()=>{
  const p=run(setup+`
    state b:m.Body=m.REST
    on start{
      b=m.box(vec3(0.0,0.22,0.0),vec3(0.6),620.0)
      b.rot=axis_angle(vec3(0.0,0.0,1.0),0.27)
      b=a.floatBox(b,vec3(0.6),0.02,0.02,water)
    }`,0);
  const v=p.state('main.b');
  assert.ok(Math.abs(v[12])>0.001);
  near(v[10],0);near(v[11],0);
});

test('sparse film conserves momentum across cell boundaries, exchanges only local compression and cannot add kinetic energy',()=>{
  const p=run(`use f from "std/film" with {CAPACITY:3}
    state worst:f32=0.0
    state gain:f32=0.0
    state exchange:f32=0.0
    state isolated:f32=0.0
    state off:f32=0.0
    on start{
      let a=vec3(1.25,0.3,-0.1)
      let b=vec3(-0.7,0.3,-0.1)
      for i in 0..65{
        let x=f32(i)/64.0
        let p=vec3(x-0.25,x-1.0,x-0.5)
        let q=p+vec3(0.38,0.0,0.0)
        let far=p+vec3(0.0,4.0,0.0)
        f.clear()
        off+=length(f.delta(p,a))
        f.scatter(p,a,1.0)
        f.scatter(q,b,3.0)
        f.scatter(far,-a,1.0)
        f.project(0.016,12.0)
        let da=f.delta(p,a)
        let db=f.delta(q,b)
        worst=max(worst,length(da+db*3.0))
        gain=max(gain,dot(a+da,a+da)+3.0*dot(b+db,b+db)-dot(a,a)-3.0*dot(b,b))
        exchange-=da.x
        isolated+=length(f.delta(far,-a))
        f.clear()
        f.scatter(p,a,1.0)
        f.scatter(q,b,3.0)
        f.project(0.0,12.0)
        off+=length(f.delta(p,a))
      }
    }`,0);
  for(const name of ['worst','gain','isolated','off'])near(p.state('main.'+name),0,0.0001);
  assert.ok(p.state('main.exchange')>5);
});
test('a uniform jet translates without drag from the film grid and only compression is projected',()=>{
  const p=run(`use f from "std/film" with {CAPACITY:2}
    state drift:f32=0.0
    state closing:f32=0.0
    state opening:f32=0.0
    on start{
      let a=vec3(-0.35,0.0,0.0)
      let v=vec3(1.0,0.0,0.0)
      for i in 0..3{
        f.clear()
        let u=if i==2{-v}else{v}
        let w=if i==0{v}else{-u}
        f.scatter(a,u,1.0)
        f.scatter(-a,w,1.0)
        f.project(0.01,6.0)
        let d=length(f.delta(a,u))
        if i==0{drift=d}else if i==1{closing=d}else{opening=d}
      }
    }`,0);
  near(p.state('main.drift'),0);
  assert.ok(p.state('main.closing')>p.state('main.opening')*2);
});

test('re-entry deposits once, interpolates the crossing, then leaves optical mist only',()=>{
  const sample=(rate,r=0.005,vy=-3)=>run(setup+`
    const w:a.Liquid=a.Liquid{atomization:${rate.toFixed(1)},wind:vec2(0.0)}
    state hit:bool=false
    state anchor:vec3=vec3(0.0)
    state fraction:f32=0.0
    on start{
      hit=a.land(vec3(0.01,${(vy*.01).toFixed(6)},0.0),vec3(1.0,${vy.toFixed(3)},0.0),${r},0.02,0.02,w)
      if a.mistCount()>0{
        let p=a.mistAt(0,0.02,w)
        anchor=p.anchor
        fraction=p.age
      }
    }`,0);
  const p=sample(1),off=sample(0);
  assert.equal(p.state('main.hit'),1);
  assert.equal(p.state('main.a.active'),1);
  assert.equal(p.state('main.a.mist.live'),0);
  near(p.state('main.anchor')[0],0.0015);
  assert.ok(p.state('main.fraction')>0 && p.state('main.fraction')<1);
  assert.equal(off.state('main.a.active'),0);
  assert.deepEqual(off.state('main.a.q'),p.state('main.a.q'));
  assert.ok(p.state('main.a.q').some(x=>x!==0));
  assert.equal(sample(1,0.001,-0.12).state('main.a.active'),0);
  assert.equal(sample(1,0.005,3).state('main.hit'),0);
});

test('a full mist pool cannot cancel the next ripple or create a second impact',()=>{
  const p=run(`use water from "std/basin" with {NX:21,NZ:23,SPRAY:1}
    state t:f32=0.02
    state accepted:i32=0
    state peak:i32=0
    const w:water.Liquid=water.Liquid{}
    on start{
      for i in 0..2{
        if water.land(vec3(f32(i)-0.5,-0.015,0.0),vec3(0.0,-2.5,0.0),0.005,t,t,w){accepted+=1}
      }
      peak=water.mistCount()
    }
    on tick(dt){t+=dt;water.simulate(t,dt,w)}`,0);
  assert.equal(p.state('main.peak'),1);assert.equal(p.state('main.accepted'),2);
  const q=p.state('main.water.q');
  assert.ok(q[(11*21+5)*2]!==0 && q[(11*21+13)*2]!==0);
  for(let i=0;i<36;i++)p.tick();
  assert.equal(p.state('main.water.active'),0);
  assert.equal(p.state('main.water.mist.live'),0);
  near(p.state('main.water.cells').reduce((s,x,i)=>i%4===0?s+x:s,0),0);
});

test('rebound follows in-step impact time, rises, settles and never starts a second simulation',()=>{
  const p=run(setup+`
    use f from "std/flow"
    state data:vec4=vec4(0.0)
    state flight:vec4=vec4(0.0)
    on start{
      a.land(vec3(0.0,-0.03,0.0),vec3(0.0,-3.0,0.0),0.005,0.02,0.02,water)
      let m=a.mistAt(0,0.02,water)
      let u=m.lift
      let t=u/9.81
      data=vec4(m.elapsed,u,m.seed,m.strength)
      flight=vec4(f.reboundHeight(u,0.0),f.reboundHeight(u,t),f.reboundHeight(u,t*2.0),f.reboundHeight(u,t*3.0))
    }`,0);
  const [time,v,seed,strength]=p.state('main.data');
  near(time,.01);near(v,.93);assert.ok(seed>=0&&seed<1&&strength>0);
  const [start,peak,end,after]=p.state('main.flight');
  near(start,0);near(peak,v*v/19.62);near(end,0);near(after,0);
  assert.equal(p.state('main.a.mist.live'),0);
});
