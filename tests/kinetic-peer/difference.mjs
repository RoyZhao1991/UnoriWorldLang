// Run on the receiving page. Two browsers are NOT required. A same-origin
// channel carries one pair of readbacks at a time without recording video.
export function receive(){
  const channel=globalThis.comparison=new BroadcastChannel('kinetic-linear');
  function decode(bits,m){
    const u=1<<m,e=bits>>m;
    if(e===31)throw Error('Non-finite radiance');
    return ((bits&(u-1))/u+(e?1:0))*2**(Math.max(1,e)-15);
  }
  function compare(a,b,width){
    const pixels=a.hdr.length;
    if(pixels!==b.hdr.length||a.rgba.length!==4*pixels||b.rgba.length!==4*pixels)throw Error('Extent mismatch');
    function metric(){
      let count=0,peak=0,sum=0,square=0,where=null;
      return {accumulate(i,r,g,b){
        count++;
        const max=Math.max(Math.abs(r),Math.abs(g),Math.abs(b));
        if(max>peak){where=[i%width,Math.floor(i/width)];peak=max;}
        square+=r*r+g*g+b*b;
        sum+=Math.abs(r)+Math.abs(g)+Math.abs(b);
      },result(){return {pixels:count,peak,where,mae:sum/(3*pixels),rmse:Math.sqrt(square/(3*pixels))};}};
    }
    const hdr=metric(),rgba=metric();
    for(let i=0;i<pixels;i++){
      const left=a.hdr[i],right=b.hdr[i];
      if(left!==right)hdr.accumulate(i,decode(left&2047,6)-decode(right&2047,6),
        decode((left>>>11)&2047,6)-decode((right>>>11)&2047,6),decode(left>>>22,5)-decode(right>>>22,5));
      const j=4*i,c=a.rgba,d=b.rgba;
      if(c[j+3]!==d[j+3])throw Error('Alpha mismatch');
      if(c[j]!==d[j]||c[j+1]!==d[j+1]||c[j+2]!==d[j+2])
        rgba.accumulate(i,c[j]-d[j],c[j+1]-d[j+1],c[j+2]-d[j+2]);
    }
    return {hdr:hdr.result(),rgba:rgba.result()};
  }
  globalThis.nextComparison=(index,width)=>{
    globalThis.difference=new Promise((resolve,reject)=>{
      channel.onmessage=({data})=>{
        try{
          if(data.index!==index)throw Error('Readback sequence mismatch');
          resolve(compare(data.pixels,orbitPixels,width));
        }catch(error){reject(error);}
      };
    });
    return true;
  };
}
