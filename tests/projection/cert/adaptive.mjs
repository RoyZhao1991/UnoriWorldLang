// Local adaptive correction to the signed degree of the certified
// negative subcomplex. Only subdivide the uncertain cells whose
// projected enclosures include the query. Replace every incident
// negative old edge by its two half-edges before counting new faces.
import {mid,add,sub,scale,mul,pad} from './optics.mjs';
import assert from 'node:assert/strict';
const {min,max,abs}=Math;
const guard=1e-10;
function key(x,y){return x+','+y;}
function edges(i,j){
  return [[i,j,1,0],[i+1,j,0,1],[i+1,j+1,-1,0],[i,j+1,0,-1]];
}
function edgeid(i,j,di,dj){return 2*min(i,i+di)+abs(di)+','+min(j,j+dj);}
function intersects({x0,x1,y0,y1,n,l,lo,hi},x,y){
  return x>=x0&&x<=x1&&y>=y0&&y<=y1&&n*x+l*y>=lo&&n*x+l*y<=hi;
}
export function local({image,edges:initial,vertex,u,v,stride},x,y,claims,n,maxDepth=14){
  let calls=0,polygons=0,updates=0,edgesReplaced=0,depth=0;
  let cells=claims,prior=null;
  const stats=()=>({calls,polygons,updates,edgesReplaced,depth,uncertain:cells.length});
  function crossing([a,b],[c,d]){
    if(!(b<=y&&y<d||d<=y&&y<b))return 0;
    const z=a+(c-a)*((y-b)/(d-b));
    return x<z?(d>b?1:-1):0;
  }
  function fromGrid(i,j,di,dj){
    const id=i+j*stride,id2=id+di+dj*stride;
    const e=initial.get(2*min(id,id2)+abs(di));
    return e?[vertex(e[0]),vertex(e[1])]:null;
  }
  for(depth=1;depth<=maxDepth&&cells.length;depth++){
    const m=2**depth;
    const points=new Map(),added=new Map(),next=[];
    function corner(i,j){
      const k=key(i,j);
      if(!points.has(k)){
        const a=u(i/m),b=v(j/m);
        const {X,Y}=image([a,a,b,b]);calls++;
        assert.ok(X[1]-X[0]<guard/2&&Y[1]-Y[0]<guard/2);
        points.set(k,[mid(X),mid(Y)]);
      }
      return points.get(k);
    }
    function insert(i,j,di,dj,a,b){
      // Its neighbor will look this up only if the neighbor is still
      // uncertain, so no shared internal edge ever contributes twice.
      added.set(edgeid(i,j,di,dj),[a,b]);
      n-=crossing(a,b);
    }
    function splitEdge(i,j,di,dj){
      const e=prior?prior.get(edgeid(i,j,di,dj)):fromGrid(i,j,di,dj);
      if(!e)return;
      edgesReplaced++;
      const [a,b]=e,c=corner(2*i+di,2*j+dj);
      n+=crossing(a,b);
      // The edge runs opposite to the current unresolved cell.
      insert(2*i+2*di,2*j+2*dj,-di,-dj,a,c);
      insert(2*i+di,2*j+dj,-di,-dj,c,b);
    }
    for(const {i,j} of cells)for(const e of edges(i,j))splitEdge(...e);
    function child(i,j){
      updates++;
      const p=u(i/m),q=u((i+1)/m),r=v(j/m),s=v((j+1)/m);
      const {X,Y,J:[a,b,c,d]}=image([p,q,r,s]);
      calls++;
      if(x<X[0]-guard||x>X[1]+guard||y<Y[0]-guard||y>Y[1]+guard)return;
      const det=sub(mul(a,d),mul(b,c));
      if(det[0]>0)return;
      if(det[1]<0){
        polygons++;
        for(const [i0,j0,di,dj] of edges(i,j))
          insert(i0,j0,di,dj,corner(i0,j0),corner(i0+di,j0+dj));
        return;
      }
      const cx=(p+q)/2,cy=(r+s)/2;
      const {X:mx,Y:my}=image([cx,cx,cy,cy]);calls++;
      const du=pad((p-q)/2,(q-p)/2),dv=pad((r-s)/2,(s-r)/2);
      const e=pad(-guard,guard);
      const bound=(center,g,h)=>add(add(center,add(mul(du,g),mul(dv,h))),e);
      const ax=bound(mx,a,b),ay=bound(my,c,d);
      if(x<ax[0]||x>ax[1]||y<ay[0]||y>ay[1])return;
      let [z,l]=Math.hypot(mid(a),mid(c))>Math.hypot(mid(b),mid(d))?[-mid(c),mid(a)]:[-mid(d),mid(b)];
      const norm=max(abs(z),abs(l),1e-15);z/=norm;l/=norm;
      const dot=(x,y)=>add(scale(z,x),scale(l,y));
      const range=bound(dot(mx,my),dot(a,c),dot(b,d));
      if(z*x+l*y>=range[0]&&z*x+l*y<=range[1])next.push({i,j});
    }
    for(const {i,j} of cells){
      const a=i*2,b=j*2;
      child(a,b);child(a+1,b);child(a,b+1);child(a+1,b+1);
    }
    prior=added;
    cells=next;
    if(calls>8000)break;
  }
  if(cells.length)return {status:'unresolved',...stats()};
  assert.ok(n>=0&&Number.isInteger(n));
  return {status:'local',roots:1+2*n,negative:n,...stats()};
}
