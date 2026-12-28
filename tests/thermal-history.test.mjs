import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

// Independent 2D polygon intersection, in millimetres. Clip the upper
// rectangle to the four stationary half-planes, then use the shoelace sum.
// No separating-axis tests, quaternion library or WL contact code.
function patch(degrees){
  const t=degrees*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
  let polygon=[[-35,-18],[35,-18],[35,18],[-35,18]].map(([x,z])=>[5+c*x+s*z,-s*x+c*z]);
  for(const side of [p=>p[0]+38,p=>26-p[0],p=>p[1]+15,p=>15-p[1]]){
    const next=[];
    for(const [i,a] of polygon.entries()){
      const b=polygon[(i+1)%polygon.length];
      const d=side(a),e=side(b);
      if(d>=0)next.push(a);
      if((d>=0)!==(e>=0)){
        const u=d/(d-e);
        next.push([a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u]);
      }
    }
    polygon=next;
  }
  return Math.abs(polygon.reduce((acc,[x,z],i)=>{
    const [a,b]=polygon[(i+1)%polygon.length];
    return acc+x*b-z*a;
  },0))*.5e-6;
}

const ambient=24,dt=1/60,capacity=[2.8,8];
function reference(prior,angle,{raised,closed,off}){
  const area=raised?0:patch(angle);
  const passive=area/(.010/6+.007/180+.0009);
  const g=closed?0:passive;
  const power=off?0:18;
  const toRoom=(x,y,z)=>22*(2*(x*y+x*z+y*z)-area);
  const ha=toRoom(.064,.020,.030),hb=toRoom(.070,.014,.036);
  // Solve a two-state backward step by Cramer's rule in double precision.
  const [ca,cb]=capacity.map(k=>k/dt);
  const a=ca+g+ha,b=cb+g+hb,det=a*b-g*g;
  const p=power+prior[0]*ca+ambient*ha,q=prior[1]*cb+ambient*hb;
  const hot=(p*b+q*g)/det,cold=(a*q+p*g)/det;
  return {area:area*1e4,passive,g,power,hot,cold,flow:g*(hot-cold),ha,hb};
}

function player(opt){
  const c=compile(join(ROOT,'examples/thermal-history/main.wl'),{portable:true,opt,verify:validate});
  if(opt)assert.equal(c.proof.ok,true);
  const [net]=c.report.networks;
  assert.equal(net.spatial.advance.method,'backward Euler');
  assert.equal(net.spatial.candidates.length,3);
  assert.deepEqual(net.balances.map(b=>b.node),['heater','sink']);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return v=>{
    api.write(v);p.tick();
    const o=api.read();
    return {o,full:[o.hot+p.state('main.heaterCarry'),o.cold+p.state('main.sinkCarry')]};
  };
}
const defaults={spin:true,offset:18,off:false,closed:false,raised:false,paused:false};

for(const opt of [true,false])test('two rotating solids retain measured thermal history, opt='+opt,t=>{
  const advance=player(opt);
  const seen=[[ambient,ambient]],m={area:0,temperature:0,flow:0,gain:0,energy:0,solver:0};
  const track=(name,x)=>{m[name]=Math.max(m[name],Math.abs(x));};
  let step=0,spinStep=0,prior=[ambient,ambient],lastFull=prior;
  let first,off,answer;
  const controls={...defaults};
  function run(values){
    Object.assign(controls,values);
    const {o,full}=advance(controls);
    assert.equal(o.status,0,JSON.stringify({step,controls,o}));
    assert.equal(o.fault,false);
    if(controls.paused){
      assert.equal(o.ticks,step);
      assert.deepEqual(full,lastFull);
      return o;
    }
    if(controls.spin)spinStep=(spinStep+1)%900;
    const angle=(controls.offset+spinStep*.4)%360;
    const r=reference(prior,angle,controls);
    assert.ok(Math.abs(o.angle-angle)<.00005);
    assert.equal(o.ticks,++step);
    assert.equal(o.priority,controls.closed?3:1);
    assert.equal(o.power,r.power);
    if(controls.raised||controls.closed)assert.equal(Math.abs(o.flow),0);
    if(controls.raised)assert.equal(o.area,0);
    track('area',r.area-o.area);
    track('gain',r.passive-o.automatic);track('gain',r.g-o.conductance);
    track('flow',r.flow-o.flow);
    track('temperature',r.hot-o.hot);track('temperature',r.cold-o.cold);
    track('solver',o.residual);
    const stored=capacity.reduce((v,k,i)=>v+k*(full[i]-lastFull[i])/dt,0);
    const removed=(full[0]-ambient)*r.ha+(full[1]-ambient)*r.hb;
    track('energy',stored+removed-r.power);
    prior=[r.hot,r.cold];lastFull=full;
    seen.push([o.hot,o.cold]);
    for(let i=1;i<=8;i++)assert.deepEqual(o['lag'+i],seen[Math.max(0,step-60*i)]);
    return o;
  }
  for(let i=1;i<=300;i++){
    const row=run({});
    if(i===1)first=[row.area,row.hot,row.cold];
    if(i===300)off=[row.hot,row.cold];
  }
  for(let i=0;i<120;i++){
    const row=run({off:true});
    if(i===119)answer=[row.hot,row.cold];
  }
  assert.ok(answer[0]<off[0]&&answer[1]>off[1]);
  for(let i=0;i<50;i++)run({paused:true});
  for(let i=0;i<900;i++)run({...defaults,offset:0});
  for(let i=0;i<=180;i++)run({spin:false,offset:i});
  for(let i=0;i<300;i++)run({spin:true,raised:true,offset:0});
  for(let i=0;i<310;i++)run({raised:false,closed:true});
  for(let i=0;i<340;i++)run({off:true,closed:false});
  for(let i=0;i<3600;i++)run({...defaults,offset:i%181});
  // Fixed contact for more than 4 minutes. Low-word compensation matters
  // as per-step changes become smaller than the displayed f32 resolution.
  if(opt)for(let i=0;i<15000;i++)run({spin:false,offset:12});
  t.diagnostic(JSON.stringify({opt,step,first,off,answer,max:m}));
  assert.ok(m.area<.0001&&m.gain<5e-6&&m.flow<.0002&&m.temperature<.0002);
  assert.ok(m.energy<.0003&&m.solver<.0001);
});
