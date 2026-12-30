// Inverse of wire() in the portable compiler. All channels are bytes,
// including the bit patterns of floats. No reinterpretation or rounding.
export function unplane(a,stride) {
  const out = new Uint8Array(a.length);
  let k=0;
  for (let i=0;i<stride;i++) {
    let value=0;
    for (let j=i;j<a.length;j+=stride) out[j]=value+=a[k++];
  }
  return out;
}

// A sparse stream must never be silently decoded as a dense mesh. Linked
// players with no detail pages omit the sparse implementation altogether.
export function meshPlane(bytes,stride,cold,vertices) {
  if(!cold)return unplane(new Uint8Array(bytes),stride).buffer;
  /*coldplane:start*/if(cold.byteLength===vertices)
    return coldPlane(new Uint8Array(bytes),stride,new Uint8Array(cold));
  /*coldplane:end*/throw Error('invalid packed mesh');
}

/*coldplane:start*/// Expand retained rows directly into their final positions. Keep the
// four independent byte prefix sums in registers. Only their low byte
// contributes, including when a running sum wraps at a tile boundary.
function coldPlane(a,stride,mask) {
  const n=a.length/stride;
  if(!Number.isInteger(n)||(stride!==4&&stride!==32))throw Error('invalid packed mesh');
  const out=new Uint8Array(mask.length*stride);
  const data=new DataView(out.buffer);
  const sums=new Int32Array(stride);
  const rows=new Uint32Array(Math.min(1024,n+1,mask.length));
  let base=0,offset=0;
  while(offset<mask.length){
    let count=0;
    while(count<rows.length&&offset<mask.length){
      if(!mask[offset])rows[count++]=offset;
      offset++;
    }
    if(base+count>n)throw Error('invalid packed mesh');
    for(let col=0;col<stride;col+=4){
      let p=col*n+base,q=p+n,r=q+n,s=r+n;
      let x=sums[col],y=sums[col+1],z=sums[col+2],w=sums[col+3];
      for(let i=0;i<count;i++){
        x+=a[p++];y+=a[q++];z+=a[r++];w+=a[s++];
        data.setUint32(rows[i]*stride+col,(x&255)|((y&255)<<8)|((z&255)<<16)|(w<<24),true);
      }
      sums[col]=x;sums[col+1]=y;sums[col+2]=z;sums[col+3]=w;
    }
    base+=count;
  }
  if(base!==n)throw Error('invalid packed mesh');
  return out.buffer;
}
/*coldplane:end*/
