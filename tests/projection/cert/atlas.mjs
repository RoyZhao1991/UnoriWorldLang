// Certify counts by Brouwer degree on the negative-orientation subdomain.
// Parameterized approximations only need to stay off queried receivers
// during the boundary homotopy. No candidate triangle count enters this.
import assert from 'node:assert/strict';
import {local} from './adaptive.mjs';
import {mid,mag,add,sub,scale,mul,pad} from './optics.mjs';
const {min,max,abs,ceil,floor}=Math;
export function atlas({domain,coverage,image},{step=.03,depth=3}={}){
  const [u0,u1,v0,v1]=domain,m=2**depth;
  const nx=m*ceil((u1-u0)/step),ny=m*ceil((v1-v0)/step);
  const u=i=>i===nx?u1:u0+i*(u1-u0)/nx,v=j=>j===ny?v1:v0+j*(v1-v0)/ny;
  const stride=nx+1;
  const edges=new Map(),ambiguous=[],points=new Map();
  let evals=0,positive=0,negative=0,midpoints=0;
  const guard=1e-10;
  function edge(a,b){
    const id=2*min(a,b)+(abs(a-b)===1?1:0);
    if(edges.has(id))edges.delete(id);
    else edges.set(id,[a,b]);
  }
  function rectangle(i,j,h){
    // CCW unit edges, opposite internal orientations cancel.
    const a=i+j*stride,b=a+h,c=a+h*stride,d=c+h;
    for(let k=0;k<h;k++){
      const r=k*stride;
      edge(a+k,a+k+1);edge(d-k,d-k-1);
      edge(b+r,b+r+stride);edge(c-r,c-r-stride);
    }
  }
  function visit(i,j,h){
    const p=u(i),q=u(i+h),r=v(j),s=v(j+h);
    const {J:[a,b,c,d]}=image([p,q,r,s]);
    evals++;
    const det=sub(mul(a,d),mul(b,c));
    if(det[0]>0){positive++;return;}
    if(det[1]<0){negative++;rectangle(i,j,h);return;}
    if(h>1){
      const n=h/2;
      visit(i,j,n);visit(i+n,j,n);visit(i,j+n,n);visit(i+n,j+n,n);
      return;
    }
    // Bound F(Q) by mean value enclosures on three axes. The third
    // is normal to the dominant mapped tangent. Its width near folds is
    // quadratic in the leaf size, unlike the two axis-aligned bounds.
    const cx=(p+q)/2,cy=(r+s)/2;
    const {X,Y}=image([cx,cx,cy,cy]);
    midpoints++;
    const du=pad((p-q)/2,(q-p)/2),dv=pad((r-s)/2,(s-r)/2);
    const e=pad(-guard,guard);
    const bound=(center,g,h)=>add(add(center,add(mul(du,g),mul(dv,h))),e);
    const ax=bound(X,a,b),ay=bound(Y,c,d);
    let [n,l]=Math.hypot(mid(a),mid(c))>Math.hypot(mid(b),mid(d))?[-mid(c),mid(a)]:[-mid(d),mid(b)];
    const norm=max(abs(n),abs(l),1e-15);n/=norm;l/=norm;
    const dot=(x,y)=>add(scale(n,x),scale(l,y));
    const z=bound(dot(X,Y),dot(a,c),dot(b,d));
    ambiguous.push({i,j,x0:ax[0],x1:ax[1],y0:ay[0],y1:ay[1],n,l,lo:z[0],hi:z[1]});
  }
  for(let i=0;i<nx;i+=m)for(let j=0;j<ny;j+=m)visit(i,j,m);
  function vertex(id){
    if(points.has(id))return points.get(id);
    const x=u(id%stride),y=v(floor(id/stride)),{X,Y}=image([x,x,y,y]);
    assert.ok(X[1]-X[0]<guard/2&&Y[1]-Y[0]<guard/2);
    const q=[mid(X),mid(Y)];
    points.set(id,q);
    return q;
  }
  const segments=[...edges.values()].map(([a,b])=>[...vertex(a),...vertex(b)]);
  const stats={evals,positive,negative,midpoints,polygon:points.size,edges:segments.length,
    intervalCalls:evals+midpoints+points.size,nx,ny};
  function classify(x,y,refine=false){
    const claims=[];
    if(x<=coverage[0]||x>=coverage[1]||y<=coverage[2]||y>=coverage[3])return {status:'outside'};
    for(const q of ambiguous){
      if(x<q.x0||x>q.x1||y<q.y0||y>q.y1)continue;
      const z=q.n*x+q.l*y;
      if(z>=q.lo&&z<=q.hi)claims.push(q);
    }
    if(claims.length&&!refine)return {status:'refine'};
    // Count the signed winding of the regular negative complex.
    let w=0;
    for(const [x0,y0,x1,y1] of segments){
      if(!(y0<=y&&y<y1||y1<=y&&y<y0))continue;
      const line=x0+(x1-x0)*((y-y0)/(y1-y0));
      if(x<line)w+=y1>y0?1:-1;
    }
    if(claims.length)return local({image,edges,vertex,u,v,stride},x,y,claims,0-w);
    assert.ok(w<=0);
    return {status:'covered',negative:0-w,positive:1-w,roots:1-2*w};
  }
  function raster(width,height,start,end,pitch,refine=false){
    const claims=new Map();
    // Measure the conservative uncertain mask with horizontal spans.
    assert.ok((.5-width/2)*pitch>coverage[0]&&(width/2-.5)*pitch<coverage[1]);
    assert.ok((height/2-.5-end)*pitch>coverage[2]&&(height/2-.5-start)*pitch<coverage[3]);
    const mask=new Uint8Array(width*(end-start+1));
    const diffs=new Int16Array(mask.length);
    const snap=x=>x/pitch+width/2-.5;
    let spans=0,writes=0;
    for(const q of ambiguous){
      const y0=max(start,ceil(height/2-.5-q.y1/pitch)),y1=min(end,floor(height/2-.5-q.y0/pitch));
      for(let i=y0;i<=y1;i++){
        const y=(height/2-.5-i)*pitch;
        let a=q.x0,b=q.x1;
        if(abs(q.n)>1e-15){
          const l=(q.lo-q.l*y)/q.n,h=(q.hi-q.l*y)/q.n;
          a=max(a,min(l,h));b=min(b,max(l,h));
        }
        const x0=max(0,ceil(snap(a))),x1=min(width-1,floor(snap(b)));
        if(x0>x1)continue;
        const offset=(i-start)*width;
        mask.fill(1,offset+x0,offset+x1+1);
        if(refine)for(let j=offset+x0;j<=offset+x1;j++){
          if(!claims.has(j))claims.set(j,[]);
          claims.get(j).push(q);
        }
        spans++;writes+=x1-x0+1;
      }
    }
    let events=0;
    // Negative winding changes only at projected boundary edges.
    for(const [x0,y0,x1,y1] of segments){
      const yStart=max(start,floor(height/2-.5-max(y0,y1)/pitch)-1);
      const yEnd=min(end,ceil(height/2-.5-min(y0,y1)/pitch)+1);
      for(let i=yStart;i<=yEnd;i++){
        const y=(height/2-.5-i)*pitch;
        if(!(y0<=y&&y<y1||y1<=y&&y<y0))continue;
        const x=x0+(x1-x0)*((y-y0)/(y1-y0));
        let j=max(0,ceil(snap(x)));
        if(j>0&&((j-1)+.5-width/2)*pitch>=x)j--;
        if((j+.5-width/2)*pitch<x)j++;
        if(j>=width)continue;
        diffs[(i-start)*width+j]+=y1>y0?1:-1;
        events++;
      }
    }
    const pixels=mask.length,histogram={},exceptional=[];
    let calls=0,refined=0,changes=0;
    const before=performance.now();
    for(let i=0;i<pixels;i+=width){
      let n=0;
      for(let j=i;j<i+width;j++){
        n+=diffs[j];
        let roots=mask[j]?0:1+2*n;
        if(mask[j]&&refine){
          const x=(j-i+.5-width/2)*pitch,y=(height/2-.5-start-i/width)*pitch;
          const r=local({image,edges,vertex,u,v,stride},x,y,claims.get(j),n);
          calls+=r.calls;
          if(r.roots){
            roots=r.roots;
            refined++;
            changes+=+(roots!==1+2*n);
            if(roots>1)exceptional.push([j-i,start+i/width,roots]);
          }
        }
        assert.ok(roots>=0&&roots<256);
        mask[j]=roots;
        histogram[roots]=(histogram[roots]??0)+1;
      }
    }
    const uncertain=histogram[0]??0;
    return {mask,exceptional,stats:{pixels,histogram,uncertain,fraction:uncertain/pixels,spans,writes,events,
      refined,changes,calls,localMS:performance.now()-before}};
  }
  return {stats,classify,raster,coverage};
}
