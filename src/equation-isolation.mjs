// Count and isolate roots of F(u,v)=p for an arbitrary C1 map with interval
// enclosures. No assumed degree, sign, number of branches, or proposal quality.
import {add,sub,scale,mul,mid,mag,pad} from './equation-bounds.mjs';
const {min,max,abs}=Math;
const box=(u,v)=>[u,u,v,v],x=b=>b.slice(0,2),y=b=>b.slice(2);
const inside=(a,b)=>a[0]>=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]<=b[3];
const strict=(a,b)=>a[0]>b[0]&&a[1]<b[1]&&a[2]>b[2]&&a[3]<b[3];
const empty=a=>a[0]>a[1]||a[2]>a[3];
const meet=(a,b)=>[max(a[0],b[0]),min(a[1],b[1]),max(a[2],b[2]),min(a[3],b[3])];
const hull=(a,b)=>[min(a[0],b[0]),max(a[1],b[1]),min(a[2],b[2]),max(a[3],b[3])];
const width=b=>max(b[1]-b[0],b[3]-b[2]);
function halo(T,r,D){
  // A decoupled affine coordinate can shrink to the rounding guard
  // while the other coordinate still needs subdivision. Give both axes
  // room for a strict inclusion test, always clipped to the real domain.
  const margin=(a,b)=>max((b-a)*r,256*Number.EPSILON*(1+max(abs(a),abs(b))));
  const u=margin(T[0],T[1]),v=margin(T[2],T[3]);
  return meet([T[0]-u,T[1]+u,T[2]-v,T[3]+v],D);
}
const sign=([a,b,c,d])=>{const [l,h]=sub(mul(a,d),mul(b,c));return l>0?1:h<0?-1:0;};
function inverse([a,b,c,d]){
  const det=a*d-b*c;
  if(!Number.isFinite(det)||abs(det)<1e-18)return;
  const C=[d/det,-b/det,-c/det,a/det];
  if(sign(C.map(v=>[v,v])))return C;
}
function product([a,b,c,d],u,v){
  return [add(scale(a,u),scale(b,v)),add(scale(c,u),scale(d,v))];
}
function localInverse(point,C,center,p){
  const [r,s]=product(C,sub(center.X,pad(p[0])),sub(center.Y,pad(p[1])));
  return [sub(x(point),r),sub(y(point),s)];
}
function operator(C,[a,b,c,d]){
  const [u,v]=product(C,a,c),[w,z]=product(C,b,d);
  return [sub([1,1],u),sub([0,0],w),sub([0,0],v),sub([1,1],z)];
}
function apply(E,base,point,T){
  const u=sub(x(T),x(point)),v=sub(y(T),y(point));
  const row=(i)=>add(base[i],add(mul(E[2*i],u),mul(E[2*i+1],v)));
  return [...row(0),...row(1)];
}
function tile(T,D,read,r,needOuter=true){
  const H=halo(T,r,D),z=box(mid(x(T)),mid(y(T)));
  const bounds=read(H),J=bounds.J,center=read(z);
  const C=inverse(center.J.map(mid));
  const view=meet([...bounds.X,...bounds.Y],apply(J,[center.X,center.Y],z,T));
  const E=C?operator(C,J):null;
  const orientation=sign(J);
  // Both remainder boxes are independent of the receiver. Per pixel
  // only C*(target-F(center)) and axis bounds are needed.
  const delta=B=>apply(E,[[0,0],[0,0]],z,B);
  return {T,H,z,J,view,C,center,orientation,inner:E&&delta(T),outer:needOuter&&E&&orientation&&delta(H)};
}
function project(t,p){
  if(!t.C)return {pending:t.T};
  const base=localInverse(t.z,t.C,t.center,p);
  const shifted=b=>[...add(base[0],x(b)),...add(base[1],y(b))];
  const pending=meet(t.T,shifted(t.inner));
  if(empty(pending))return {pending};
  if(t.orientation){
    const root=shifted(t.outer);
    if(strict(root,t.H))return {pending,root,base};
  }
  return {pending,base};
}

// Owner rectangles partition D. Their overlapping halos H may be larger.
// A strict interval det DF(H) proves injectivity on the convex H, because
// the integral of DF along any chord belongs to the same interval matrix.
// K(H) strictly inside H then proves existence by the fixed point theorem.
// K(T) disjoint from T excludes a root in the owner, even for singular H.
function eachTile({domain:D,image},{nx,ny,overlap=.22,bins=128},visit,needOuter,first=0,end=nx*ny){
  if(!Array.isArray(D)||D.length!==4||!D.every(Number.isFinite)||D[0]>=D[1]||D[2]>=D[3]||
     ![nx,ny,bins].every(n=>Number.isInteger(n)&&n>=1&&n<=1024)||nx*ny>262144||
     !Number.isInteger(first)||!Number.isInteger(end)||first<0||first>=end||end>nx*ny||
     !Number.isFinite(overlap)||overlap<0||overlap>1)throw RangeError('Invalid isolation domain or partition');
  const stats={boxes:0,points:0,regular:0,links:0,nx,ny};
  const read=b=>{stats[width(b)?'boxes':'points']++;return image(b);};
  const u=i=>i===nx?D[1]:D[0]+(D[1]-D[0])*i/nx;
  const v=i=>i===ny?D[3]:D[2]+(D[3]-D[2])*i/ny;
  // Partition by the global owner ID. In particular, a worker must never
  // clip a halo to its assigned rows or interpolate against a smaller domain.
  for(let index=first;index<end;index++){
    const i=index%nx,j=Math.floor(index/nx);
    const t=tile([u(i),u(i+1),v(j),v(j+1)],D,read,overlap,needOuter);
    visit(t);stats.regular+=+!!t.orientation;
  }
  return stats;
}

// Device maps build their own outward-rounded index. Emit one owner at
// a time and discard it, without also building the host query grid.
export function streamTiles(model,partition,visit,first,end){
  const stats=eachTile(model,partition,({T,view,orientation,C,inner,center})=>
    visit(T,view,orientation,C,inner,center),false,first,end);
  return {stats};
}
export function compileMap({domain:D,image},{nx,ny,overlap=.22,bins=128}){
  const tiles=[];
  const stats=eachTile({domain:D,image},{nx,ny,overlap,bins},t=>tiles.push(t),true);
  const R=tiles.map(t=>t.view).reduce(hull);
  const idx=(x,i)=>min(bins-1,max(0,Math.floor((x-R[i])*bins/(R[i+1]-R[i]))));
  const grid=Array.from({length:bins*bins},()=>[]);
  for(const t of tiles){
    const [l,h,a,b]=t.view;
    for(let i=idx(l,0);i<=idx(h,0);i++)for(let j=idx(a,2);j<=idx(b,2);j++){
      if(++stats.links>4194304)throw RangeError('Interval index too large');
      grid[i+bins*j].push(t);
    }
  }
  function query(p,seeds=[],{limit=4000,depth=60,cold=false,tolerance=1e-6}={}){
    if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||
       !Number.isSafeInteger(limit)||limit<0||!Number.isSafeInteger(depth)||depth<0||depth>128||
       !Number.isFinite(tolerance)||tolerance<=0)throw RangeError('Invalid isolation target or budget');
    const cost={boxes:0,points:0,lookups:0,active:0,proofs:0,cover:0,cheap:0,duplicates:0,rejected:0};
    const roots=[],uncertain=[],hit=box(...p),stop=Symbol();
    const read=b=>{
      if(cost.points+cost.boxes>=limit)throw stop;
      cost[width(b)?'boxes':'points']++;
      return image(b);
    };
    const candidates=cold?[]:grid[idx(p[0],0)+bins*idx(p[1],2)];
    cost.lookups=candidates.length;
    const active=candidates.filter(t=>inside(hit,t.view));cost.active=active.length;
    function accept(box,H,orientation,proposed){
      for(const r of roots){
        const common=meet(box,r.box);
        if(empty(common))continue;
        if(!(inside(r.box,H)||inside(box,r.H)||sign(read(hull(box,r.box)).J))){
          uncertain.push('overlap');return;
        }
        // Both enclosures contain the same unique solution. Retain the
        // intersection for later coverage tests. Do not merge by distance.
        if(proposed&&r.proposed)cost.duplicates++;
        r.box=common;r.proposed||=proposed;
        return;
      }
      roots.push({box,H,orientation,proposed});
    }
    function candidate(q){
      const z=box(...q);
      if(!q.every(Number.isFinite)||!inside(z,D))return false;
      const value=read(z),C=inverse(value.J.map(mid));
      if(!C)return false;
      const base=localInverse(z,C,value,p);
      const radius=4*max(1e-13,mag(sub(base[0],x(z))),mag(sub(base[1],y(z))));
      const B=[q[0]-radius,q[0]+radius,q[1]-radius,q[1]+radius];
      if(!inside(B,D))return false;
      function prove(J,orientation,H){
        if(!orientation)return false;
        const k=apply(operator(C,J),base,z,B);
        if(!strict(k,B)||mag(sub(x(k),x(z)))>tolerance||mag(sub(y(k),y(z)))>tolerance)return false;
        accept(k,H,orientation,true);return true;
      }
      for(const t of active)if(inside(B,t.H)&&prove(t.J,t.orientation,t.H)){
        cost.cheap++;return true;
      }
      const {J}=read(B);return prove(J,sign(J),B);
    }
    function isolate(t,d){
      if(!inside(hit,t.view))return;
      if(t.orientation&&roots.some(r=>inside(r.box,t.H))){cost.cover++;return;}
      const {pending,root}=project(t,p);
      if(empty(pending))return;
      if(root){cost.proofs++;accept(root,t.H,t.orientation,false);return;}
      if(roots.some(r=>inside(pending,r.H))){cost.cover++;return;}
      if(d>=depth||width(pending)<1e-12){uncertain.push('boundary-or-critical');return;}
      const step=b=>isolate(tile(b,D,read,.22),d+1);
      if(width(pending)<.68*width(t.T)){step(pending);return;}
      const i=pending[1]-pending[0]>=pending[3]-pending[2]?0:2;
      const lo=pending.slice(),hi=pending.slice();
      hi[i]=lo[i+1]=(pending[i]+pending[i+1])/2;
      step(lo);step(hi);
    }
    try{
      for(const q of seeds)if(!candidate(q))cost.rejected++;
      if(cold)isolate(tile(D,D,read,0),0);
      else for(const t of active)isolate(t,0);
    }catch(e){if(e!==stop)throw e;uncertain.push('budget');}
    const missing=roots.filter(r=>!r.proposed);
    const state=uncertain.length?'unresolved':missing.length?'missing':'complete';
    return {state,roots,missing,uncertain,cost};
  }
  // Analytical predictors for bench use. May be absent, duplicated or wrong.
  // Never used in the completeness proof.
  function guesses(p){
    const out=[];
    for(const t of grid[idx(p[0],0)+bins*idx(p[1],2)]){
      if(!inside(box(...p),t.view))continue;
      const {pending,base}=project(t,p);
      if(!empty(pending)&&base)out.push(base.map(mid));
    }
    return out;
  }
  // The GPU backend consumes these same domain owners and image bounds.
  // Do not export point solutions or the per-target search state.
  function visitTiles(fn){
    for(const {T,view,orientation,C,inner,center} of tiles)fn(T,view,orientation,C,inner,center);
  }
  return {query,stats,guesses,visitTiles};
}
