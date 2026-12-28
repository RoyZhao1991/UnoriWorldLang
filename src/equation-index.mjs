// Bounds and grid size were validated by patchMap (at most 1024 bins per axis).
export function packIndex(block,id,records,bins,header,checkSize){
  const spans=new Uint16Array(4*id);
  const idx=(p,i,side)=>{
    const s=(p-header[i])*header[i+2];
    const guard=16*2**-23*(1+Math.abs(s)+Math.abs(p)*header[i+2]);
    return Math.min(bins-1,Math.max(0,Math.floor(s+side*guard)));
  };
  let links=0;
  for(let i=0;i<id;i++){
    const k=4*i,n=k*records;
    const x0=idx(block[n],0,-1),x1=idx(block[n+1],0,1);
    const y0=idx(block[n+2],1,-1),y1=idx(block[n+3],1,1);
    spans[k]=x0;spans[k+1]=x1;spans[k+2]=y0;spans[k+3]=y1;
    links+=Math.max(0,x1-x0+1)*Math.max(0,y1-y0+1);
    if(links>4194304)throw RangeError('Chart index too large');
  }
  checkSize(links);
  const end=4*(1+bins*bins),start=end/4+Math.ceil(links/4);
  const atlas=new Float32Array(start*4+block.length);
  atlas.set(header);
  // Count in the final atlas, then fill backwards from exclusive ends.
  // Descending tile IDs restore the original ascending order. Every cursor
  // stays below 2^24 and is represented exactly by the f32 metadata.
  function visit(scatter){
    for(let i=id-1;i>=0;i--){
      const k=4*i,x0=spans[k],x1=spans[k+1];
      for(let y=spans[k+2];y<=spans[k+3];y++){
        const row=4*(1+y*bins);
        for(let p=row+4*x0;p<=row+4*x1;p+=4){
          if(scatter)atlas[--atlas[p]]=i;
          else atlas[p+1]++;
        }
      }
    }
  }
  visit(false);
  let next=end;
  for(let p=4;p<end;p+=4)atlas[p]=(next+=atlas[p+1]);
  visit(true);
  atlas[6]=start;
  atlas.set(block,start*4);
  return {atlas,links};
}
