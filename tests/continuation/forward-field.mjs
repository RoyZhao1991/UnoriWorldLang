// CPU diagnostic for smooth two-parameter maps. Evaluate returns
// {receiver:[x,y,...], dx:[x_u,y_u], dy:[x_v,y_v], ...payload}.
// The mesh supplies proposals only. Always verify on the original map.
// Corner variation can miss an interior fold. Linearized folds can shift
// across a query and distinct roots closer than merge may coalesce.
// Neither an empty query nor a conserved signed degree proves coverage.
import assert from 'node:assert/strict';

const {ceil,floor,min,max,abs,hypot}=Math;
const cross=(a,b,c,d)=>a*d-b*c;
const area=({dx,dy})=>cross(dx[0],dx[1],dy[0],dy[1]);
const settings={step:.025,depth:4,scale:.2,bucket:.012,quadratic:true,steps:7,tol:2e-14,merge:1e-8};

// Refine crowded receiver bins using bounding boxes. A point can visit
// both children. Never discard overlapping opposite orientations.
function partition(items,stats){
  if(items.length<=12)return {items,size:items.length};
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const t of items){
    x0=min(x0,t.x0);x1=max(x1,t.x1);y0=min(y0,t.y0);y1=max(y1,t.y1);
  }
  const alongX=x1-x0>=y1-y0;
  items.sort(alongX?(a,b)=>(a.x0+a.x1)-(b.x0+b.x1):(a,b)=>(a.y0+a.y1)-(b.y0+b.y1));
  const i=items.length>>1;
  stats.splits++;
  return {x0,x1,y0,y1,size:items.length,left:partition(items.slice(0,i),stats),right:partition(items.slice(i),stats)};
}

// Quadratic predictor from interpolated derivatives. If F is quadratic,
// F(sum w_i q_i) - sum w_i F(q_i) = .5 sum w_i DF(q_i)(q - q_i).
// One provisional inverse update costs no calls to evaluate.
function predict(a,b,c,l,k,u,v,det){
  let A=0,B=0,C=0,D=0,X=0,Y=0;
  for(const [q,r] of [[a,1-l-k],[b,l],[c,k]]){
    const [xx,yx]=q.dx,[xy,yy]=q.dy;
    A+=r*xx;B+=r*yx;C+=r*xy;D+=r*yy;
    X+=r*(xx*(u-q.u)+xy*(v-q.v));
    Y+=r*(yx*(u-q.u)+yy*(v-q.v));
  }
  const J=A*D-B*C;
  if(J*det>0)return [u-.5*(D*X-C*Y)/J,v-.5*(A*Y-B*X)/J];
}

export function mapField({u0,u1,v0,v1,evaluate},options={}){
  const config={...settings,...options};
  const {step,depth,scale,bucket,quadratic,steps,tol,merge}=config;
  assert.ok([u0,u1,v0,v1,step,bucket,tol,merge,scale].every(Number.isFinite));
  assert.ok(u0<u1&&v0<v1&&step>0&&bucket>0&&tol>0&&merge>=0&&scale>=0);
  assert.ok(Number.isInteger(depth)&&depth>=0&&Number.isInteger(steps)&&steps>=0);
  const nx=ceil((u1-u0)/step),ny=ceil((v1-v0)/step),m=2**(depth+1);
  const stride=nx*m+1,hx=(u1-u0)/(nx*m),hy=(v1-v0)/(ny*m);
  assert.ok(Number.isSafeInteger(stride*(ny*m+1)));
  const key=(i,j)=>j*stride+i;
  const inside=(u,v)=>u>=u0&&u<=u1&&v>=v0&&v<=v1;
  const vertices=new Map(),leaves=[],columns=new Map();
  const stats={vertices:0,leaves:0,triangles:0,collapsed:0,refs:0,buckets:0,maxBucket:0,splits:0};
  function vertex(i,j){
    const k=key(i,j);
    if(vertices.has(k))return vertices.get(k);
    const u=i===nx*m?u1:u0+i*hx,v=j===ny*m?v1:v0+j*hy;
    const p=evaluate(u,v),{receiver:[x,y],dx,dy}=p,d=area(p);
    assert.ok(Number.isFinite(d)&&Number.isFinite(x)&&Number.isFinite(y));
    const q={x,y,u,v,d,dx,dy};
    vertices.set(k,q);
    stats.vertices++;
    return q;
  }
  function refine(i,j,h){
    const a=vertex(i,j),b=vertex(i+h,j),c=vertex(i+h,j+h),d=vertex(i,j+h);
    const lo=min(a.d,b.d,c.d,d.d),hi=max(a.d,b.d,c.d,d.d);
    if(h>2&&max(lo,-hi)<scale*(hi-lo)){
      const r=h/2;
      refine(i,j,r);refine(i+r,j,r);refine(i,j+r,r);refine(i+r,j+r,r);
    }else leaves.push({i,j,h,a,b,c,d});
  }
  function emit(a,b,c){
    const det=cross(b.x-a.x,b.y-a.y,c.x-a.x,c.y-a.y);
    if(!det){stats.collapsed++;return;}
    const x0=min(a.x,b.x,c.x),x1=max(a.x,b.x,c.x),y0=min(a.y,b.y,c.y),y1=max(a.y,b.y,c.y);
    const tri={a,b,c,det,x0,x1,y0,y1};
    assert.ok([x0,x1,y0,y1].every(v=>Number.isSafeInteger(floor(v/bucket))));
    stats.triangles++;
    for(let i=floor(x0/bucket);i<=floor(x1/bucket);i++){
      if(!columns.has(i))columns.set(i,new Map());
      const column=columns.get(i);
      for(let j=floor(y0/bucket);j<=floor(y1/bucket);j++){
        if(!column.has(j))column.set(j,[]);
        column.get(j).push(tri);
        stats.refs++;
      }
    }
  }
  for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)refine(m*i,m*j,m);
  stats.leaves=leaves.length;
  // Connect hanging edge vertices to the leaf center so adjacent leaves
  // use exactly the same polyline along their shared projected boundary.
  for(const {i,j,h,a,b,c,d} of leaves){
    const ring=[];
    function edge(i,j,u,v,p){
      const node=vertices.get(key(i+u/2,j+v/2));
      if(node){
        edge(i,j,u/2,v/2,p);
        edge(i+u/2,j+v/2,u/2,v/2,node);
      }else ring.push(p);
    }
    edge(i,j,h,0,a);edge(i+h,j,0,h,b);edge(i+h,j+h,-h,0,c);edge(i,j+h,0,-h,d);
    if(ring.length===4){emit(a,b,c);emit(a,c,d);}
    else{
      const center=vertex(i+h/2,j+h/2);
      for(let k=0;k<ring.length;k++)emit(center,ring[k],ring[(k+1)%ring.length]);
    }
  }
  for(const column of columns.values())for(const [j,items] of column){
    stats.buckets++;
    stats.maxBucket=max(stats.maxBucket,items.length);
    column.set(j,partition(items,stats));
  }

  function query(x,y){
    const roots=[];
    let boxTests=0,tests=0,seeds=0,predictors=0,corrections=0,evals=0,rejects=0,duplicates=0;
    function solve({a,b,c,det}){
      tests++;
      const l=cross(x-a.x,y-a.y,c.x-a.x,c.y-a.y)/det;
      if(l<0||l>1)return;
      const k=cross(b.x-a.x,b.y-a.y,x-a.x,y-a.y)/det;
      if(k<0||l+k>1)return;
      seeds++;
      let u=a.u+l*(b.u-a.u)+k*(c.u-a.u),v=a.v+l*(b.v-a.v)+k*(c.v-a.v);
      if(quadratic){
        const guess=predict(a,b,c,l,k,u,v,det);
        if(guess&&inside(...guess)){[u,v]=guess;predictors++;}
      }
      for(let i=0;i<=steps&&inside(u,v);i++){
        const p=evaluate(u,v),{receiver:r,dx,dy}=p,J=area(p);
        evals++;
        const f=x-r[0],g=y-r[1],residual=hypot(f,g);
        if(residual<=tol){
          if(!(J*det>0))break;
          if(roots.some(q=>hypot(q.u-u,q.v-v)<=merge))duplicates++;
          else roots.push({...p,u,v,jacobian:J,residual,iterations:i});
          return;
        }
        if(i===steps||!J)break;
        u+=cross(f,g,dy[0],dy[1])/J;
        v+=cross(dx[0],dx[1],f,g)/J;
        corrections++;
      }
      rejects++;
    }
    function contains(a){
      boxTests++;
      return x>=a.x0&&x<=a.x1&&y>=a.y0&&y<=a.y1;
    }
    function walk(node){
      if(node.items){
        for(const tri of node.items)if(contains(tri))solve(tri);
      }else if(contains(node)){walk(node.left);walk(node.right);}
    }
    const bin=columns.get(floor(x/bucket))?.get(floor(y/bucket));
    if(bin)walk(bin);
    return {roots,bucketRefs:bin?.size??0,boxTests,tests,seeds,predictors,corrections,
      verified:roots.length,evals,rejects,duplicates};
  }
  return {query,stats,config};
}
