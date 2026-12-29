// Evaluate the contour once per raster, never in a per-frame particle loop.
// XY = outward direction (+Y down), fading to zero on medial ridges.
// Z = inward distance, W = area-equivalent point pitch, both in image heights.
export function inkProfile(mask,w,h,points/*inkfield:start*/,grid/*inkfield:end*/){
  const result=new Float32Array(points.length),count=points.length/4;
  if(!count||!w||!h)return result;
  if(!Number.isInteger(count)||!Number.isInteger(w)||!Number.isInteger(h)||
    w<0||h<0||mask.length!==4*w*h)throw new RangeError('invalid ink raster or point array');
  // Two transparent pixels support a bilinear sample of a 3x3 derivative
  // stencil, even for ink touching the canvas boundary.
  const W=w+4,H=h+4,length=W*H,limit=Math.max(W,H);
  const field=new Float32Array(length);
  const site=new Int32Array(limit),base=new Float64Array(limit),start=new Float64Array(limit);
  let area=0;
  // Record the integer interval containing each half-coverage crossing.
  // Each line has at most its padded length in crossings, even on a
  // checkerboard. Reconstruct the subpixel coordinate in binary64 below.
  const Index=limit<=65535?Uint16Array:Uint32Array;
  const rows=new Index(length),cols=new Index(length);
  const nr=new Int32Array(H),nc=new Int32Array(W);
  let any=false;
  for(let y=2,p=3;y<H-2;y++){
    let prev=0;
    for(let x=2;x<W-2;x++,p+=4){
      const a=mask[p],above=y>2?mask[p-4*w]:0;
      area+=a;
      if((prev^a)&128){rows[y*W+nr[y]++]=x;any=true;}
      if((above^a)&128)cols[x*H+nc[x]++]=y;
      prev=a;
    }
    if(prev>=128)rows[y*W+nr[y]++]=W-2;
  }
  for(let x=2,p=(h-1)*4*w+3;x<W-2;x++,p+=4){
    const a=mask[p];
    if(a>=128)cols[x*H+nc[x]++]=H-2;
  }
  if(!any){/*inkfield:start*/
    grid?.fill(-1);/*inkfield:end*/
    const pitch=Math.sqrt(area/(255*count))/h;
    for(let j=3;j<result.length;j+=4)result[j]=pitch;
    return result;
  }
  // Each particle reads exactly a 4x4 bilinear Sobel stencil. Mark all
  // tiles it touches. No subsampling or decimation of the original mask.
  /*inkfield:start*/// A full field touches every tile. Use one interval per line and
  // skip lines without crossings in the same lower envelope calculation.
  /*inkfield:end*/const B=/*inkfield:start*/grid?limit:/*inkfield:end*/4,bw=Math.ceil(W/B),bh=Math.ceil(H/B),tiles=new Uint8Array(bw*bh);
  /*inkfield:start*/if(grid)tiles.fill(1);else
  /*inkfield:end*/for(let i=0;i<points.length;i+=4){
    const x=Math.floor(Math.max(0,Math.min(1,points[i]))*w+1.5)-1;
    const y=Math.floor(Math.max(0,Math.min(1,points[i+1]))*h+1.5)-1;
    const l=(x/B)|0,r=((x+3)/B)|0,t=((y/B)|0)*bw,b=(((y+3)/B)|0)*bw;
    tiles[l+t]=tiles[r+t]=tiles[l+b]=tiles[r+b]=1;
  }
  const cursor=new Int32Array(limit),current=new Float64Array(limit),end=new Float64Array(limit);

  function cross(axis,i,j){
    const k=axis?((i-2)*w+j-2)*4+3:((j-2)*w+i-2)*4+3;
    const a=i===2?0:mask[k-(axis?4*w:4)],b=i===(axis?H:W)-2?0:mask[k];
    return i-1+(127.5-a)/(b-a);
  }
  // Two sweeps as in a separable Euclidean distance transform. At fixed
  // coordinate i, row j contributes a parabola (x-j)^2 + base[j]. The
  // base is the squared distance to its nearest crossing along that row.
  for(let axis=0;axis<2;axis++){
    const m=axis?H:W,n=axis?W:H,along=axis?cols:rows,across=axis?rows:cols,blocks=axis?bw:bh;
    const sizes=axis?nc:nr,opposite=axis?nr:nc;
    /*inkfield:start*/const active=grid?[]:null;
    /*inkfield:end*/cursor.fill(0);
    for(let j=0;j<n;j++){
      /*inkfield:start*/if(active&&sizes[j])active.push(j);
      /*inkfield:end*/current[j]=sizes[j]?cross(axis,along[j*m],j):Infinity;
      end[j]=sizes[j]>1?cross(axis,along[j*m+1],j):Infinity;
    }
    for(let i=0;i<m;i++){
      let prev=-Infinity,head=0,next=opposite[i]?cross(1-axis,across[i*n],i):Infinity;
      let tile=axis?Math.floor(i/B)*bw:Math.floor(i/B),step=axis?1:bw;
      let first=0,last=0,min=0,max=0,upper=0;
      for(let block=0;block<=blocks;block++,tile+=step){
        let l=0,r=0,a=0,b=0,radius=Infinity;
        if(block<blocks){
          if(!tiles[tile])continue;
          l=block*B;r=Math.min(n,l+B);
          const center=(l+r-1)*.5;
          while(next<center){
            prev=next;
            next=++head<opposite[i]?cross(1-axis,across[i*n+head],i):Infinity;
          }
          // Every query in [l,r) already has a candidate on the other
          // axis at distance <= nearest(center) + half a tile. Thus more
          // distant sites cannot alter the final minimum. Add a pixel of
          // slack for f32 rounding (raster dimensions <= 16384), or use
          // the full line if there is no opposing crossing.
          radius=Math.min(next-center,center-prev)+B*.5+1;
          a=Math.max(0,Math.floor(l-radius));b=Math.min(n,Math.ceil(r+radius));
          if(last&&a<=max){
            min=Math.min(min,a);max=Math.max(max,b);
            upper=Math.max(upper,radius);last=r;continue;
          }
        }
        // Merge overlapping search ranges. The final sentinel flushes
        // the pending range. Preserve both original f32 rounding points.
        if(last){
          let top=-1;
          /*inkfield:start*/let rank=0;
          /*inkfield:end*/for(let j=min;j<max;j++){/*inkfield:start*/
            if(active){
              if(rank===active.length)break;
              j=active[rank++];
            }/*inkfield:end*/
            // Visits to each row are monotone, even across skipped tiles.
            while(i-current[j]>end[j]-i){
              current[j]=end[j];
              const t=++cursor[j]+1;
              end[j]=t<sizes[j]?cross(axis,along[j*m+t],j):Infinity;
            }
            const p=current[j]-i;
            if(Math.abs(p)>=upper)continue;
            const cost=Math.fround(p*p);
            let s=-Infinity;
            while(top>=0){
              const prevSite=site[top];
              s=(j+prevSite+(cost-base[top])/(j-prevSite))*.5;
              if(s>start[top])break;
              top--;
            }
            if(s>last)continue;
            top++;site[top]=j;base[top]=cost;start[top]=s;
          }
          let t=0;
          for(let j=first,k=axis?i*W+first:first*W+i;j<last;j++,k+=axis?1:W){
            let d=Infinity;
            if(top>=0){
              while(t<top&&start[t+1]<=j)t++;
              const delta=j-site[t];
              d=delta*delta+base[t];
            }
            if(!axis)field[k]=d;
            else{
              const inside=i>=2&&i<H-2&&j>=2&&j<W-2&&mask[((i-2)*w+j-2)*4+3]>=128;
              field[k]=(inside?1:-1)*Math.sqrt(Math.fround(Math.min(field[k],d)));
            }
          }
        }
        first=l;last=r;min=a;max=b;upper=radius;
      }
    }
  }
  /*inkfield:start*/if(grid){
    // A field samples both ends of the UV interval. The two pixels of
    // transparent padding allow evaluation at u,v exactly 0 and 1.
    const side=Math.sqrt(grid.length),dx=w/(side-1),dy=h/(side-1);
    const columns=new Int32Array(side),weights=new Float64Array(side);
    for(let i=0;i<side;i++){
      const x=i*dx+1.5;
      columns[i]=Math.floor(x);weights[i]=x-columns[i];
    }
    for(let j=0,k=0;j<side;j++){
      const y=j*dy+1.5,iy=Math.floor(y),v=y-iy,at=iy*W;
      for(let i=0;i<side;i++,k++){
        const ix=at+columns[i],u=weights[i];
        grid[k]=((1-v)*((1-u)*field[ix]+u*field[ix+1])+v*((1-u)*field[ix+W]+u*field[ix+W+1]))/h;
      }
    }
  }
  /*inkfield:end*/const pitch=Math.sqrt(area/(255*count))/h;
  for(let i=0;i<points.length;i+=4){
    const x=Math.max(0,Math.min(1,points[i]))*w+1.5,y=Math.max(0,Math.min(1,points[i+1]))*h+1.5;
    const ix=Math.floor(x),iy=Math.floor(y),p=iy*W+ix;
    const u=x-ix,v=y-iy,a=1-u,b=1-v;
    const d=b*(a*field[p]+u*field[p+1])+v*(a*field[p+W]+u*field[p+W+1]);
    result[i+2]=Math.max(0,d)/h;
    result[i+3]=pitch;
    // Bilinearly interpolate the negative Sobel gradient. A separable
    // 4x4 stencil avoids allocating a pair of full-resolution normal maps.
    const r0=p-W,r1=p,r2=p+W,r3=p+2*W;
    const x0=b*field[r0-1]+(1+b)*field[r1-1]+(1+v)*field[r2-1]+v*field[r3-1];
    const x1=b*field[r0]+(1+b)*field[r1]+(1+v)*field[r2]+v*field[r3];
    const x2=b*field[r0+1]+(1+b)*field[r1+1]+(1+v)*field[r2+1]+v*field[r3+1];
    const x3=b*field[r0+2]+(1+b)*field[r1+2]+(1+v)*field[r2+2]+v*field[r3+2];
    const y0=a*field[r0-1]+(1+a)*field[r0]+(1+u)*field[r0+1]+u*field[r0+2];
    const y1=a*field[r1-1]+(1+a)*field[r1]+(1+u)*field[r1+1]+u*field[r1+2];
    const y2=a*field[r2-1]+(1+a)*field[r2]+(1+u)*field[r2+1]+u*field[r2+2];
    const y3=a*field[r3-1]+(1+a)*field[r3]+(1+u)*field[r3+1]+u*field[r3+2];
    const gx=(a*(x0-x2)+u*(x1-x3))*0.125,gy=(b*(y0-y2)+v*(y1-y3))*0.125;
    const norm=Math.sqrt(gx*gx+gy*gy),q=Math.min(1,norm/0.75);
    const scale=norm>0?(q*q*(3-2*q))/norm:0;
    result[i]=gx*scale;result[i+1]=gy*scale;
  }
  return result;
}
