import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {blockTangent} from '../src/network-block.mjs';

function experiment(defs,params,relations,queries,opt=true){
  const inputs=Object.entries(params);
  const source=`${defs}
network equilibrium(${inputs.map(([k,t])=>k+':'+t).join(',')}) -> vec2 {
  ${relations}
  solve ${queries.join(',')}
}
${inputs.map(([k,t])=>'input in_'+k+':'+t+'='+(t==='f32'?'0.0':'vec2(0.0)')).join('\n')}
${queries.map(k=>'output '+k+':vec2=vec2(0.0)').join('\n')}
output code:i32=0
output error:f32=0.0
on tick(t){
  let solved=equilibrium(${inputs.map(([k])=>'in_'+k).join(',')})
  code=solved.status
  error=solved.residual
  ${queries.map(k=>k+'=solved.'+k).join('\n  ')}
}`;
  const c=build(source,{portable:true,opt});
  assert.deepEqual(c.diags.json(),[]);
  const world=instantiate(c);world.init();
  const {api}=ports(world);
  const evaluate=values=>{
    api.write(Object.fromEntries(inputs.map(([k])=>['in_'+k,values[k]])));
    world.tick();
    return api.read();
  };
  return Object.assign(evaluate,{plan:c.report.networks[0]});
}

function accepted(r){
  assert.equal(r.code,0,JSON.stringify(r));
  assert.ok(r.error>=0&&r.error<2e-5,JSON.stringify(r));
}
function distance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1]);}
function compare(actual,expected){
  const error=distance(actual,expected);
  assert.ok(error<2e-5*(1+Math.hypot(...expected)),JSON.stringify({actual,expected,error}));
  return error;
}
const plus=([x,y],[a,b])=>[x+a,y+b];
const minus=([x,y],[a,b])=>[x-a,y-b];
const scale=([x,y],k)=>[x*k,y*k];

// Refraction reference from Snell's law in the incidence plane. Bisect
// only the angle in air in binary64 and rotate each advance into the XY
// plane. No network solver, derivative or interface coordinate is reused.
function snell(start,end,media){
  const span=distance(start,end);
  const axis=span?scale(minus(end,start),1/span):[0,0];
  const advance=(angle,n,h)=>h*Math.tan(Math.asin(Math.sin(angle)/n));
  let lo=0,hi=Math.PI/2;
  for(let i=0;i<68;i++){
    const a=(lo+hi)*.5;
    const reach=media.reduce((s,[n,h])=>s+advance(a,n,h),0);
    if(reach<span)lo=a;else hi=a;
  }
  const angle=(lo+hi)*.5,flux=scale(axis,Math.sin(angle));
  let p=start;
  return {angle,flux,joints:media.map(([n,h])=>p=plus(p,scale(axis,advance(angle,n,h))))};
}

test('3D rays across two, three and five layers conserve both transverse components',t=>{
  let cases=0,maxPosition=0,maxMomentum=0,maxResidual=0,maxAngle=0;
  const layers=[[1,.5],[null,.75],[1.25,1.25],[1.75,.625],[1.375,.875]];
  for(const count of [2,3,5]){
    const media=layers.slice(0,count);
    const seams=media.slice(1).map((_,i)=>'joint'+i);
    const endpoints=['source',...seams,'target'],edges=media.map((_,i)=>'ray'+i);
    const links=media.map(([n,d],i)=>{
      const ends=[endpoints[i],endpoints[i+1]];
      if(i%2)ends.reverse();
      return `potential ray${i}(${ends.join(',')})=light.path2(${n?n.toFixed(3):'ior'},thickness*${d.toFixed(3)})`;
    });
    const trace=experiment('use light from "std/fermat"',
      {startPoint:'vec2',endPoint:'vec2',ior:'f32',thickness:'f32'},
      ['fixed source=startPoint','fixed target=endPoint','node '+seams.join(','),...links].join('\n  '),
      [...seams,...edges]);
    for(const [startPoint,endPoint,ior,thickness] of [
      [[-.75,.125],[2.25,4.125],1.625,1],
      [[3.5,-1.25],[-1.5,1.75],1.5,.875],
      [[0,1.5],[0,-.5],1.25,1.25],
      [[.25,-1],[.25,-1],1.875,.625],
      [[2,2.5],[.5,-.125],1.75,1.5],
      [[1.5,1],[3.625,-1.5],1.5,1.125]
    ]){
      const r=trace({startPoint,endPoint,ior,thickness});
      accepted(r);
      const ref=snell(startPoint,endPoint,media.map(([n,h])=>[n??ior,h*thickness]));
      for(const [i,key] of seams.entries())maxPosition=Math.max(maxPosition,compare(r[key],ref.joints[i]));
      for(const [i,key] of edges.entries())maxMomentum=Math.max(maxMomentum,compare(r[key],scale(ref.flux,i%2?1:-1)));
      maxAngle=Math.max(maxAngle,ref.angle*180/Math.PI);
      maxResidual=Math.max(maxResidual,r.error);
      cases++;
    }
    for(const [ior,thickness] of [[1.5,-1],[1.5,0],[0,1],[-1,1]]){
      const r=trace({startPoint:[1,2],endPoint:[-2,1],ior,thickness});
      assert.equal(r.code,2);
      for(const k of [...seams,...edges])assert.deepEqual(r[k],[0,0]);
    }
  }
  assert.equal(cases,18);assert.ok(maxAngle>75);
  t.diagnostic(JSON.stringify({cases,maxAngle,maxPosition,maxMomentum,maxResidual}));
});

const fiber=`@potential fn fiber(d:vec2,xx:f32,xy:f32,yy:f32)->f32{
  return 0.5*xx*d.x*d.x+xy*d.x*d.y+0.5*yy*d.y*d.y
}`;

test('anisotropic loop preserves nonsymmetric fill blocks, offsets and imposed transfers',()=>{
  // Use exact dyadic inputs. Derive loads from chosen motions by matrix
  // multiplication. At u the pivot block is diag(5,6.5). Coupling v
  // and z introduces a block whose two off-diagonals differ in sign:
  // -(−1.5/5 + 1.25/6.5) and -(1/5 − .75/6.5).
  const edges=[
    ['u','v',2,.5,1],['v','w',1,-.25,1.5],['w','z',3,.75,2],
    ['z','u',2,-.75,2.5],['u','origin',1,.25,3],['w','origin',1,-.5,1],
    ['z','w',.5,.125,.75],['v','origin',3,.125,1.5],['z','origin',1.5,.125,1]
  ];
  const links=edges.map(([a,b,...m],i)=>`potential beam${i}(${a},${b})=fiber(${m.map(x=>x.toFixed(3)).join(',')})`+(i?'':' offset rest'));
  const defs=['fixed origin=vec2(0.0)','node u,v,w,z',...links,'flow pump(w,z)=rate',
    ...['u','v','w','z'].map(n=>'inject '+n+'=load'+n)];
  const directions={loadu:'vec2',loadv:'vec2',loadw:'vec2',loadz:'vec2',rate:'vec2',rest:'vec2'};
  const names=['u','v','w','z','pump',...edges.map((_,i)=>'beam'+i)];
  for(const opt of [true,false]){
    const settle=experiment(fiber,directions,defs.join('\n  '),names,opt);
    assert.equal(settle.plan.systems[0].steps[0].pivot,'u');
    for(const m of [1,-.5,0,2]){
      const actual={origin:[0,0],u:[m,.25],v:[.5,-m],w:[.125,.5*m],z:[-.75*m,.5]};
      const args={loadu:[0,0],loadv:[0,0],loadw:[0,0],loadz:[0,0],rate:[-.25,.125*m],rest:[.25*m,-.125]};
      for(const [i,[a,b,xx,xy,yy]] of edges.entries()){
        const [dx,dy]=minus(minus(actual[a],actual[b]),i?[0,0]:args.rest);
        const force=[xx*dx+xy*dy,xy*dx+yy*dy];
        actual['beam'+i]=force;
        args['load'+a]=plus(args['load'+a],force);
        if(b!=='origin')args['load'+b]=minus(args['load'+b],force);
      }
      actual.pump=args.rate;
      args.loadw=plus(args.loadw,args.rate);
      args.loadz=minus(args.loadz,args.rate);
      const result=settle(args);
      accepted(result);
      for(const k of names)compare(result[k],actual[k]);
    }
  }
});

test('one large axis must not mask an entirely lost force on the other',()=>{
  const sample=experiment('',{base:'vec2',load:'vec2'},
    'fixed origin=base;node point;link spring(point,origin)=1.0;inject point=load',['point','spring']);
  for(const sign of [-1,1])for(const swap of [false,true]){
    const pair=(a,b)=>swap?[b,a]:[a,b];
    const load=pair(sign,2**20);
    const lost=sample({load,base:pair(sign*2**24,0)});
    assert.notEqual(lost.code,0,JSON.stringify(lost));
    assert.deepEqual(lost.spring,[0,0]);
    const ok=sample({load,base:pair(sign*2**20,0)});
    accepted(ok);assert.deepEqual(ok.spring,load);
  }
});

test('a collapsed pivot from two individually valid links is explicitly unresolved',()=>{
  const sample=experiment('',{gain:'f32'},
    'fixed origin=vec2(0.0);node a,b;link seam(a,b)=gain;link support(a,origin)=1.0;inject b=vec2(1.0)',
    ['a','b','seam']);
  // b would be 1 + 2^-24, which cannot be distinguished from 1 in f32.
  const lost=sample({gain:2**24});
  assert.equal(lost.code,5);assert.deepEqual(lost.a,[0,0]);assert.deepEqual(lost.b,[0,0]);
  const good=sample({gain:8});
  accepted(good);compare(good.a,[1,1]);compare(good.b,[1.125,1.125]);
});

test('a definite diagonal cannot hide mixed negative curvature or a nonconservative response',()=>{
  const sample=experiment(fiber,{crossTerm:'f32'},
    'fixed wall=vec2(0.0);node p;potential beam(p,wall)=fiber(1.0,crossTerm,1.0)',['p']);
  for(const crossTerm of [-2,-1,1,2])assert.equal(sample({crossTerm}).code,6);
  accepted(sample({crossTerm:.75}));
  const asymmetric=experiment('@equation fn torque(d:vec2)->vec2{return vec2(d.x+d.y,d.y)}',{},
    'fixed wall=vec2(0.0);node p;response wire(p,wall)=torque()',['p']);
  assert.equal(asymmetric({}).code,6);
});

test('network tangent generation bounds its argument count and triangular work before expansion',()=>{
  const bad=(_,msg)=>{throw Error(msg);};
  const ctx={bad,sp:[0,0,0],name:'probe',number:0,helpers:[]};
  const unknown=Array.from({length:32},(_,i)=>'p'+i);
  const steps=unknown.map((pivot,i)=>({pivot,neighbors:unknown.slice(i+1)}));
  const group={unknown,steps};
  assert.throws(()=>blockTangent({...ctx,group,edges:Array(235)}),/1000 scalar arguments/);
  assert.throws(()=>blockTangent({...ctx,group,edges:[]}),/expansion budget/);
  assert.equal(ctx.helpers.length,0);
});
