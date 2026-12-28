import test from 'node:test';
import assert from 'node:assert/strict';
import {courtyardScene,coverageAt,coveragePoints} from './patch-coverage-reference.mjs';
const minus=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const dot=([a,b,c],[x,y,z])=>a*x+b*y+c*z;
function independent(view,xx,yy){
 const xs=(x,y)=>[x/640-1,1-y/360,1];
 const uv=({x,y,z})=>xs(x,y).map(t=>t/z);
 const points=[[3,1],[7,3],[1,5],[5,7]].map(([x,y])=>xs(xx+x/8,yy+y/8));
 const winners=points.map(d=>{
  let best=Infinity,chosen=null;
  for(const t of view.triangles){
   const a=uv(t.a),ab=minus(uv(t.b),a),ac=minus(uv(t.c),a);
   const p=cross(d,ac),den=dot(p,ab);
   if(!den)continue;
   const o=a.map(x=>-x);
   const u=dot(p,o)/den;
   if(u<0||u>1)continue;
   const q=cross(o,ab),v=dot(q,d)/den;
   if(v<0||u+v>1)continue;
   const f=dot(q,ac)/den;
   if(f>0&&f<best){chosen=t;best=f;}
  }
  return chosen&&[chosen.batch,chosen.face];
 });
 const answer=coverageAt(view,xx,yy);
 const got=points.map((_,n)=>{const q=answer.groups.filter(x=>x.mask&(1<<n));assert.ok(q.length<=1);return q.length?[q[0].batch,q[0].face]:null});
 assert.deepEqual(got,winners);
}
for(const moved of [false,true])test('projected coverage agrees with ray intersections, moved='+moved,()=>{
 const view=courtyardScene(moved);
 const rounded={...view,triangles:view.triangles.map(t=>{
  const pt=({x,y,z})=>({x:Math.round(x*256)/256,y:Math.round(y*256)/256,z});
  const a=pt(t.a),b=pt(t.b),c=pt(t.c);
  return {...t,a,b,c,area:(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)};
 }).filter(t=>t.area<0)};
 let different=0;
 for(const [x,y] of coveragePoints(moved)){
  independent(view,x,y);
  const a=coverageAt(view,x,y),b=coverageAt(rounded,x,y);
  if(JSON.stringify(a.groups)!==JSON.stringify(b.groups)){different++;assert.ok(a.uncertain);}
 }
 for(const [x,y] of [[1280,48],[0,720],[-1,0],[NaN,0],[0,0.5]]) assert.throws(()=>coverageAt(view,x,y));
 assert.equal(different,0);
});
test('coverage rejects ties and flags uncertain edges',()=>{
  const v=(x,y,z=.5)=>({x,y,z});
  const tri=(z,face)=>({batch:0,face,a:v(0,0,z),b:v(0,4,z),c:v(4,0,z),area:-16});
  const check=triangles=>coverageAt({width:1280,height:720,triangles},0,0);
  assert.deepEqual(check([tri(.3,0),tri(.6,1)]).faces,[1,1,1,1]);
  assert.deepEqual(check([tri(.6,1),tri(.3,0)]).faces,[1,1,1,1]);
  assert.ok(check([tri(.3,0),tri(.3,1)]).uncertain);
  assert.ok(check([{batch:0,face:0,a:v(0,0),b:v(0,.5),c:v(.5,0),area:-.25}]).uncertain);
});
