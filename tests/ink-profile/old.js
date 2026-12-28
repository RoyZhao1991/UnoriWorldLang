// Evaluate the contour once per raster, never in a per-frame particle loop.
// XY = outward direction (+Y down), fading to zero on medial ridges.
// Z = inward distance, W = area-equivalent point pitch, both in image heights.
export function inkProfile(mask,w,h,points){
  const result=new Float32Array(points.length),count=points.length/4;
  if(!count||!w||!h)return result;
  if(!Number.isInteger(count)||!Number.isInteger(w)||!Number.isInteger(h)||
    w<0||h<0||mask.length!==4*w*h)throw new RangeError('invalid ink raster or point array');
  // Two transparent pixels support a bilinear sample of a 3x3 derivative
  // stencil, even for ink touching the canvas boundary.
  const W=w+4,H=h+4,length=W*H,limit=Math.max(W,H);
  const field=new Float32Array(length),rowD2=new Float32Array(length);
  const site=new Int32Array(limit),base=new Float64Array(limit),start=new Float64Array(limit);
  let area=0;
  // Locate subpixel half-coverage crossings along rows, then columns.
  // In the orthogonal direction each squared distance is a parabola.
  // Their lower envelope gives the exact distance to the nearest crossing
  // sample, a raster approximation of distance to the continuous outline.
  for(let axis=0;axis<2;axis++){
    const m=axis?H:W,n=axis?W:H,step=axis?w*4:4,pitch=axis?4:w*4;
    rowD2.fill(Infinity,0,m*2);
    rowD2.fill(Infinity,(n-2)*m);
    for(let j=2;j<n-2;j++){
      let p=(j-2)*pitch+3,prev=0,left=-Infinity,k=0;
      const offset=j*m;
      for(let i=2;i<=m-2;i++,p+=step){
        const a=i===m-2?0:mask[p];
        if(!axis)area+=a;
        if((prev>=128)!==(a>=128)){
          const right=i-1+(127.5-prev)/(a-prev);
          for(;k<i;k++){
            const d=Math.min(k-left,right-k);
            rowD2[offset+k]=d*d;
          }
          left=right;
        }
        prev=a;
      }
      for(;k<m;k++)rowD2[offset+k]=(k-left)*(k-left);
    }
    for(let i=0;i<m;i++){
      let top=-1;
      for(let j=0,k=i;j<n;j++,k+=m){
        const b=rowD2[k];
        if(b===Infinity)continue;
        let s=-Infinity;
        while(top>=0){
          const a=site[top];
          s=(j+a+(b-base[top])/(j-a))*0.5;
          if(s>start[top])break;
          top--;
        }
        top++;site[top]=j;base[top]=b;start[top]=s;
      }
      if(top<0){
        // No half-coverage contour. Preserve the true integrated opacity.
        const pitch=Math.sqrt(area/(255*count))/h;
        for(let j=3;j<result.length;j+=4)result[j]=pitch;
        return result;
      }
      let t=0;
      for(let j=0,k=axis?i*W:i;j<n;j++,k+=axis?1:W){
        if(t<top&&start[t+1]<=j)do{t++;}while(t<top&&start[t+1]<=j);
        const r=j-site[t],d=r*r+base[t];
        field[k]=axis?Math.min(field[k],d):d;
      }
    }
  }
  for(let y=0,k=0;y<H;y++)for(let x=0;x<W;x++,k++){
    const inside=y>=2&&y<H-2&&x>=2&&x<W-2&&mask[((y-2)*w+x-2)*4+3]>=128;
    field[k]=(inside?1:-1)*Math.sqrt(field[k]);
  }
  const pitch=Math.sqrt(area/(255*count))/h;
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
