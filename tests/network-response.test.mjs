import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

// Only authored quantities go into the program. The references below have
// no access to its graph, equations, derivative functions or solver.
function experiment(defs,params,body,solve,opt=true){
  const source=`${defs}
network sample(${params.map(k=>k+':f32').join(',')}){
  ${body}
  solve ${solve.join(',')}
}
${params.map(k=>'input in_'+k+':f32=0.0').join('\n')}
${solve.map(k=>'output out_'+k+':f32=0.0').join('\n')}
output code:i32=0
output error:f32=0.0
on tick(t){
  let r=sample(${params.map(k=>'in_'+k).join(',')})
  code=r.status
  error=r.residual
  ${solve.map(k=>'out_'+k+'=r.'+k).join('\n  ')}
}`;
  const c=build(source,{portable:true,opt});
  assert.deepEqual(c.diags.json(),[]);
  const world=instantiate(c);world.init();
  const {api}=ports(world);
  return values=>{
    api.write(Object.fromEntries(params.map(k=>['in_'+k,values[k]])));
    world.tick();
    const result=api.read();
    return {status:result.code,residual:result.error,
      ...Object.fromEntries(solve.map(k=>[k,result['out_'+k]]))};
  };
}
const close=(x,y,tol=2e-5)=>assert.ok(Math.abs(x-y)<=tol*(1+Math.abs(y)),x+' vs '+y);
function accepted(r){
  assert.equal(r.status,0,JSON.stringify(r));
  assert.ok(r.residual>=0&&r.residual<2e-5,JSON.stringify(r));
}
const fermat='use phys from "std/fermat"';

// Parallel interfaces conserve signed n*sin(theta). Invert the total
// horizontal displacement in binary64 by bisection of this ONE invariant,
// never by iterating the individual interface coordinates.
function snell(start,end,layers){
  let hi=Math.min(...layers.map(([n])=>n)),lo=-hi;
  const advance=(p,n,d)=>d*Math.tan(Math.asin(p/n));
  for(let i=0;i<80;i++){
    const p=(hi+lo)/2;
    const span=layers.reduce((x,[n,d])=>x+advance(p,n,d),0);
    if(span<end-start)lo=p;else hi=p;
  }
  const p=(hi+lo)/2;
  let x=start;
  return {p,points:layers.map(([n,d])=>x+=advance(p,n,d))};
}

test('large-angle Fermat paths agree with independent Snell inversion across media and orientation',()=>{
  const media=[[1.5,.75],[null,1],[1.75,.5],[1.25,.75],[1.625,.25],[1.75,1]];
  for(const count of [2,4,6]){
    const layers=media.slice(0,count);
    const seams=layers.slice(1).map((_,i)=>'seam'+i);
    const vertices=['source',...seams,'target'];
    const rays=layers.map((_,i)=>'ray'+i);
    const edges=layers.map(([n,d],i)=>
      `potential ray${i}(${vertices[i]},${vertices[i+1]})=phys.path(${n??'ior'},scale*${d.toFixed(2)})`);
    const sample=experiment(fermat,['u','v','ior','scale'],
      ['fixed source=u','fixed target=v','node '+seams.join(','),...edges].join('\n  '),[...seams,...rays]);
    for(const [u,v,ior,scale] of [[-.5,3.5,1.125,1],[3,-1.5,1.375,1.25],[-1.25,-1.25,1.25,.5],[0,1,1.875,.75]]){
      const r=sample({u,v,ior,scale});
      accepted(r);
      const stack=layers.map(([n,d])=>[n??ior,d*scale]);
      const {p,points}=snell(u,v,stack);
      const xs=[u,...seams.map(k=>r[k]),v];
      close(points.at(-1),v,1e-12);
      if(count===2&&v===3.5)assert.ok(Math.abs(p)/ior>Math.sin(70*Math.PI/180));
      let worst=0;
      for(const [i,[n,d]] of stack.entries()){
        close(xs[i+1],points[i]);
        // The network reports oriented potential drops, the negative
        // of the invariant along the increasing layer coordinate.
        close(r[rays[i]],-p);
        close(r[rays[i]],n*Math.sin(Math.atan2(xs[i]-xs[i+1],d)),1e-6);
        if(i)worst=Math.max(worst,Math.abs(r[rays[i]]-r[rays[i-1]]));
      }
      close(r.residual,worst,1e-6);
    }
  }
});

const stiff='@equation fn stiff(x:f32,k:f32,trim:f32)->f32{return x*(k+x*x)+trim}';

test('user law in a mixed feedback bridge with signed offsets, parallel paths and prescribed transport',()=>{
  const sample=experiment(stiff,['ref','v','k','rest','trim','rate','qx','qy','qz'],`
  fixed ground=ref
  fixed rail=v
  node x,y,z
  response spring(x,y)=stiff(k,trim) offset rest
  response clamp(z,ground)=stiff(0.5,-trim)
  link returnArm(y,x)=0.75 offset -rest
  resistance inputArm(rail,x)=0.5
  link shunt(y,ground)=1.5
  link feedback(x,z)=0.25
  resistance cross(y,z)=1.0
  flow pump(y,x)=rate
  inject x=qx
  inject y=qy
  inject z=qz`,['x','y','z','spring','clamp','returnArm','inputArm','shunt','feedback','cross','pump']);
  for(const [ref,v,k,rest,trim,rate,x,y,z] of [
    [0,1,.25,.125,-.25,.125,.75,-.25,.5],
    [-1,-.5,2,-.25,.5,-.125,-1.25,-.25,-.75],
    [2,2,1.5,0,-.5,.5,2,2,2],
    [.5,0,.125,.25,0,0,-.75,.5,-.25]
  ]){
    // Manufacture *exact* dyadic loads from chosen displacements. Positive
    // tangents and fixed supports give a unique equilibrium for these loads.
    const dx=x-y-rest,dz=z-ref;
    const spring=dx**3+k*dx+trim,clamp=dz**3+.5*dz-trim;
    const returnArm=-.75*dx,inputArm=2*(v-x),shunt=1.5*(y-ref),feedback=.25*(x-z),cross=y-z;
    const qx=spring-returnArm-inputArm+feedback-rate,qy=-spring+returnArm+shunt+cross+rate,qz=clamp-feedback-cross;
    const r=sample({ref,v,k,rest,trim,rate,qx,qy,qz});
    accepted(r);
    for(const [field,value] of Object.entries({x,y,z,spring,clamp,returnArm,inputArm,shunt,feedback,cross,pump:rate}))
      close(r[field],value);
    const rx=r.spring-r.returnArm-r.inputArm+r.feedback-r.pump-qx;
    const ry=-r.spring+r.returnArm+r.shunt+r.cross+r.pump-qy;
    const rz=r.clamp-r.feedback-r.cross-qz;
    close(r.residual,Math.max(Math.abs(rx),Math.abs(ry),Math.abs(rz)),2e-6);
  }
});

test('bounded law rejects unreachable loads and invalid dynamic geometry, then recovers',()=>{
  for(const opt of [true,false]){
    const sample=experiment(fermat,['ior','depth','q'],`
    fixed origin=0.0
    node x
    potential path(x,origin)=phys.path(ior,depth)
    inject x=q`,['x','path'],opt);
    for(const [ior,depth,q] of [[1.5,2,.75],[1.5,1,2],[1.5,.5,-2],[0,1,0],[-1,1,0],[1,0,0],[1,-1,0],[1.5,.75,-1.25]]){
      const r=sample({ior,depth,q});
      if(!(ior>0&&depth>0&&Math.abs(q)<ior)){
        if(ior<=0||depth<=0)assert.equal(r.status,2,JSON.stringify({ior,depth,q,r}));
        else assert.ok(r.status>0,JSON.stringify({ior,depth,q,r}));
        assert.equal(r.x,0);assert.equal(r.path,0);
      }else{
        accepted(r);
        close(r.x,depth*Math.tan(Math.asin(q/ior)));
        close(r.path,q);
      }
    }
  }
});

test('a nonpositive tangent cannot certify a monotone solution even at zero residual',()=>{
  const sample=experiment('@equation fn gain(x:f32,k:f32)->f32{return k*x}',['k'],`
    fixed ref=0.0
    node free
    response leg(free,ref)=gain(k)`,['free','leg']);
  for(const k of [1,0,-1,2]){
    const r=sample({k});
    if(k>0)accepted(r);
    else assert.notEqual(r.status,0,JSON.stringify(r));
  }
});

test('response requires a scalar equation with the drop parameter supplied by the compiler',()=>{
  const body='\nnetwork n(){fixed a=0.0;node b;response spring(a,b)=stiff(1.0,0.0);solve b}'+VIEW;
  assert.deepEqual(diagnose(stiff+body),[]);
  for(const source of [stiff.slice('@equation '.length)+body,stiff+body.replace('1.0,0.0','1.0'),
    stiff+body.replace('1.0,0.0','0.0,1.0,0.0'),
    '@equation fn stiff(x:vec2,k:f32,trim:f32)->vec2{return x*k+vec2(trim)}'+body]){
    const ds=diagnose(source);
    assert.ok(ds.some(d=>/equation|response|argument|parameter|f32/i.test(d.message)),JSON.stringify(ds));
  }
});

test('cancelling large branch currents cannot silently erase a unit load or fabricate a residual',()=>{
  const magnitude=2**24;
  const pair=experiment('@equation fn gain(x:f32,k:f32)->f32{return k*x}',['mag','q'],`
    fixed hi=mag
    fixed lo=-mag
    node x
    response plus(x,hi)=gain(1.0)
    link minus(x,lo)=1.0
    inject x=q`,['x','plus','minus']);
  for(const mag of [2**20,magnitude])for(const q of [1,-1]){
    const r=pair({mag,q});
    // (x-mag)+(x+mag)=q. At 2^24, the exact potential is representable
    // but the individual half-unit increments on the two branches are not.
    if(mag===magnitude&&r.status!==0){
      assert.ok([4,5].includes(r.status),JSON.stringify(r));
      continue;
    }
    accepted(r);
    assert.equal(r.x,q/2);
  }
  const triple=experiment('@equation fn bias(x:f32,t:f32)->f32{return x+t}',['mag'],`
    fixed ref=0.0
    fixed hi=mag
    fixed lo=-mag
    node x
    link plus(x,hi)=1.0
    link minus(x,lo)=1.0
    response last(x,ref)=bias(1.0)
    inject x=1.0`,['x','plus','minus','last']);
  // All exact branch currents are representable, in this ordering the
  // subtotal 1+mag is not. No error is due to display quantization.
  const r=triple({mag:magnitude});
  accepted(r);
  assert.equal(r.x,0);assert.equal(r.plus,-magnitude);assert.equal(r.minus,magnitude);
  assert.equal(r.last,1);assert.equal(r.residual,0);
});

test('a rounded zero imbalance near grazing incidence must not certify a wrong coordinate',()=>{
  const sample=experiment(fermat,['n','q'],`
    fixed origin=0.0
    node x
    potential path(x,origin)=phys.path(n,1.0)
    inject x=q`,['x','path']);
  // One representable f32 step below saturation. Resolving q with a
  // tiny residual can still give a large forward error in position.
  const n=1.125;
  for(const q of [n-2**-23,-n+2**-23,n,-n]){
    const r=sample({n,q});
    if(r.status!==0){
      assert.ok([5,6].includes(r.status),JSON.stringify(r));
      continue;
    }
    assert.ok(Math.abs(q)<n,'no finite point can reach the asymptote');
    accepted(r);
    close(r.x,q/Math.sqrt((n-q)*(n+q)));
    assert.equal(r.path,q);
  }
});

test('coexisting potential, response and linear systems retain offsets, source signs and query isolation',()=>{
  const defs=fermat+`
@potential fn energy(x:f32,k:f32)->f32{return 0.5*k*x*x+0.25*x*x*x*x}
`+stiff;
  const params=['origin','rest','trim','rate','q','load','h'];
  const body=`
    fixed ground=origin
    fixed target=origin+1.75
    node seam,x,y
    potential first(ground,seam)=phys.path(1.5,1.0)
    potential second(seam,target)=phys.path(1.125,h)
    potential spring(x,ground)=energy(2.0) offset rest
    response trimArm(x,ground)=stiff(0.5,trim)
    resistance lead(y,ground)=2.0
    flow pump(x,y)=rate
    inject x=q
    inject y=load`;
  const all=experiment(defs,params,body,['seam','first','second','x','y','spring','trimArm','lead','pump']);
  const probe=experiment(defs,params,body,['x','spring','lead']);
  for(const [origin,rest,trim,rate,dx,load] of [[0,.125,.25,.5,.75,-.25],[-2,-.5,-.5,-.125,-.25,.375],[1,.5,.25,0,.5,0]]){
    const z=dx-rest;
    const spring=2*z+z**3,trimArm=.5*dx+dx**3+trim;
    const args={origin,rest,trim,rate,q:spring+trimArm+rate,load,h:.75};
    const r=all(args);
    accepted(r);
    // Unit transverse spans of 3/4 and 1 over normal spans 1 and 3/4.
    close(r.seam,origin+.75);close(r.first,-.9);close(r.second,-.9);
    close(r.x,origin+dx);close(r.spring,spring);close(r.trimArm,trimArm);
    close(r.y,origin+2*(load+rate));close(r.lead,load+rate);close(r.pump,rate);
    const invalid={...args,h:0};
    assert.equal(all(invalid).status,2);
    const p=probe(invalid);
    accepted(p);
    close(p.x,r.x);close(p.spring,r.spring);close(p.lead,r.lead);
  }
});

test('opposite rest offsets retain the correct potential or reject the ill-conditioned readout',()=>{
  const sample=experiment('@equation fn gain(x:f32,k:f32)->f32{return x*k}',['origin','mag','q'],`
    fixed ref=origin
    node x
    response pos(x,ref)=gain(1.0) offset mag
    response neg(x,ref)=gain(1.0) offset -mag
    inject x=q`,['x','pos','neg']);
  // The rest offsets cancel analytically. This specifically exercises the
  // second subtraction in (x-ref)-offset, with an exactly represented x-ref.
  for(const origin of [0,1024,2**20])for(const mag of [1,2**10,2**16,2**20,2**24,2**25])
    for(const q of [.25,.5,.75,1,1.5,2,3,4,5,-1.5,-3]){
      const r=sample({origin,mag,q});
      if(mag>=2**24&&r.status!==0){
        assert.ok([4,5].includes(r.status),JSON.stringify({origin,mag,q,r}));
        continue;
      }
      accepted(r);
      assert.equal(r.x,origin+q/2,JSON.stringify({origin,mag,q,r}));
    }
});
