// Independent forward checks at the three physical apertures in Triptych.
import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,reference,samples} from './fold-flux-reference.mjs';
import {target} from './triptych-reference.mjs';

const {sin,cos,hypot,sqrt,abs}=Math;
const panes={
  Amber:[3,-.6,1.2,1,[.025,.15,.65]],
  Jade:[2.5,0,.9,-.75,[.45,.03,.18]],
  Cobalt:[3.6,.6,1.6,1.4,[.62,.23,.035]]
};
const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2];
const unit=v=>v.map(t=>t/hypot(...v));
function bend(d,n,eta){
  const a=dot(d,n),t=d.map((v,i)=>eta*(v-a*n[i])),b=sqrt(1-dot(t,t));
  const pass=1-.5*(((eta*a-b)/(eta*a+b))**2+((a-eta*b)/(a+eta*b))**2);
  return {dir:t.map((v,i)=>v+b*n[i]),pass};
}
function check(q,p){
  const [px,py]=target(q.x,q.y,q.width),angle=.033*sin(.52*q.seconds);
  const [ox,oy,gain,speed,loss]=panes[p.name],t=speed*q.seconds;
  const sun=[-.6*cos(angle),-.6*sin(angle),.8],side=p.zExit!==undefined;
  // Start at z=6 and trace to z=12 with vector Snell. Differentiate
  // the receiver position relative to that incident plane in both cases.
  function through(u,v){
    const n=side?[0,-1,0]:[0,0,1],a=bend(sun,n,1/1.5);
    const depth=side?(oy+.29-v)/sun[1]:0;
    const distance=side?-.58/a.dir[1]:2/a.dir[2];
    const entry=[u,v,6].map((w,i)=>w+depth*sun[i]);
    const exit=entry.map((w,i)=>w+distance*a.dir[i]);
    const x=exit[0]-ox,y=exit[1]-oy;
    const h=16*x+2*y+1.25*sin(6.2*y+2.1*x+.41*t)+.72*sin(5.7*y-3.4*x-.64*t)+.81*t;
    const k=23*y-2.8*x+1.2*cos(7.8*x-1.5*y-.25*t)+.59*sin(7.9*x+3.25*y+.37*t)-.79*t;
    const b=bend(a.dir,side?n:unit([gain*.0074*sin(h),gain*.0082*sin(k),1]),1.5);
    const hit=exit.map((w,i)=>w+(12-exit[2])*b.dir[i]/b.dir[2]);
    return {entry,exit,hit,dir:b.dir,distance,pass:a.pass*b.pass};
  }
  const [u,v]=side?[px-6*sun[0]/.8,oy+.29-(p.zEnter-6)*sun[1]/.8]:p.entry;
  const {entry,exit,hit,dir,distance,pass}=through(u,v);
  assert.ok(hypot(hit[0]-px,hit[1]-py)<1e-9);
  if(side)assert.ok(abs(entry[2]-p.zEnter)<1e-9&&abs(exit[2]-p.zExit)<1e-9);
  else assert.ok(hypot(exit[0]-p.exit[0],exit[1]-p.exit[1])<1e-9);
  function column(dx,dy){
    const a=through(u-dx,v-dy).hit,b=through(u+dx,v+dy).hit;
    return b.map((z,i)=>(z-a[i])/(2*(dx+dy)));
  }
  const du=column(1e-6,0),dv=column(0,1e-6),area=du[0]*dv[1]-du[1]*dv[0];
  assert.ok(abs(area-(side?1:p.jacobian))<1e-7);
  const view=unit([px,py,13.996]),edge=.8*(1+dot(view,dir))-.5;
  const diffuse=(1+edge*(1-view[2])**5)*(1+edge*(1-dir[2])**5);
  const rgb=loss.map(k=>1.65*.82*.8*pass*diffuse*Math.exp(-k*distance)/abs(area));
  assert.ok(rgb.every((c,i)=>c>0&&abs(c/p.rgb[i]-1)<1e-7));
}

test('07.03 gaps, shadows and overlapping projections are distinct',()=>{
  assert.ok(classify(10,140).shadow&&classify(500,393).shadow);
  for(const y of [149,150,157,158,381,382,389,390]){
    assert.equal(classify(100,y).direct,[150,157,382,389].includes(y));
  }
  const q=classify(860,386);
  assert.ok(q.direct&&!q.unknown&&!q.shadow);
  assert.deepEqual(q.front.map(p=>p.name),['Jade','Amber']);
  for(const p of q.front)check(q,p);
  const blue=classify(490,147);
  assert.equal(blue.front.length,1);
  assert.ok(blue.front[0].rgb[2]>.43&&!blue.direct);
  check(blue,blue.front[0]);
});

test('07.03 side rays transmit at grazing incidence only if both air segments are clear',()=>{
  const q=classify(464,170,960,.9999997019767761);
  assert.ok(!q.direct&&!q.shadow&&!q.unknown);
  assert.equal(q.front.length,1);
  assert.equal(q.side.length,1);
  for(const p of [...q.front,...q.side])check(q,p);
  const grazing=classify(13,169,960,1);
  assert.ok(!grazing.direct&&!grazing.front.length&&grazing.side[0].rgb[2]<.0033);
  check(grazing,grazing.side[0]);
  // All four routes through Jade fit geometrically. Cobalt intercepts
  // row 419 upstream and Amber intercepts row 422 downstream.
  const rows=[419,420,421,422].map(y=>classify(13,y,960,2));
  assert.deepEqual(rows.map(r=>r.side.length),[0,1,1,0]);
  for(const r of rows)for(const p of r.side)check(r,p);
});

test('07.03 exact aperture corners are uncertain and the accumulated clock stays in range',()=>{
  const pitch=2*13.996*Math.tan(.05)/540;
  for(const py of [-.31,-.29,.29,.31]){
    const q=classify(100,269.5-py/pitch);
    assert.ok(q.unknown&&!q.shadow&&!q.direct);
  }
  for(const [x,y] of [[0,0],[959,539]]){
    const q=classify(x,y,960,6.001);
    assert.ok(!q.unknown&&q.front.length);
    for(const p of q.front)check(q,p);
  }
  for(const t of [-1e-5,6.002])assert.throws(()=>classify(0,0,960,t));
});

test('07.03 aperture clipping preserves the original Cobalt isolations and linear energy',()=>{
  for(const {x,y,w,seconds} of samples()){
    const q=classify(x,y,w,seconds),r=reference(x,y,w,seconds);
    assert.ok(!q.unknown&&!q.direct&&!q.side.length&&r.complete);
    assert.equal(q.front.length,r.roots.length);
    for(const [i,p] of q.front.entries()){
      assert.equal(p.name,'Cobalt');
      assert.ok(p.rgbRange.every(([a,b],j)=>a<=r.roots[i].rgb[j]&&r.roots[i].rgb[j]<=b));
    }
  }
});
