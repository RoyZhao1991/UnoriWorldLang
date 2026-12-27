import assert from 'node:assert/strict';

// These optical tests use the linear tone curve, neutral grade and an
// opaque output. Match the sub-code ordered dither at pixel centres.
export function displayed(x,y,c){
  const fract=x=>x-Math.floor(x);
  const d=fract(52.9829189*fract((x+.5)*.06711056+(y+.5)*.00583715))-.5;
  const s=c<.0031308?12.92*c:1.055*c**(1/2.4)-.055;
  return Math.max(0,Math.min(255,Math.round(255*s+d)));
}
export const linear=c=>c<11?c/3294.6:((c/255+.055)/1.055)**2.4;

// The temporal pass writes RGBA16F with TAA disabled. Its snapshot submits
// the copy before the first await. Restore the controls synchronously,
// including on a release page where the RAF loop is still active.
export async function linearFrame(p,rect,shot){
  const rgba=shot??await p.pixels();
  const hdr=await p.ev(`(async()=>{
    const c=wl.world.cinema,frames=c.stats.frames;
    const [x0,y0,x1,y1]=${JSON.stringify(rect)};
    if(c.save().patch.taa!==0)throw Error('expected an unjittered test scene');
    let copy;
    c.set({taa:.5});
    try{copy=c.snapshot();}finally{c.set({taa:0});}
    if(c.stats.frames!==frames)throw Error('extra draw during linear readback');
    const {w,h,image:buf}= (await copy).temporal;
    if(w!==320||h!==180||buf.length!==w*h*8)throw Error('unexpected history dimensions');
    const image=new Float16Array(buf.buffer,buf.byteOffset,buf.byteLength/2),values=[];
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)for(let k=0;k<3;k++)values.push(image[(w*y+x)*4+k]);
    return values;
  })()`);
  assert.equal(rgba.length,320*180*4);
  assert.equal(hdr.length,(rect[2]-rect[0])*(rect[3]-rect[1])*3);
  return {rgba,hdr,rect};
}

export function checkLinear(t,{rgba,hdr,rect},expected,details,minimum,maxError=.012){
  const [x0,y0,x1,y1]=rect;
  let sum=0,max=0,n=0,where,codes=0,quantized=0,hdrMax=0,hdrSum=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const ref=expected(x,y);
    if(!ref)continue;
    const index=((y-y0)*(x1-x0)+(x-x0))*3;
    for(let k=0;k<3;k++){
      const code=rgba[(y*320+x)*4+k],radiance=hdr[index+k],q=displayed(x,y,ref[k]);
      assert.ok(Number.isFinite(radiance));
      const error=Math.abs(linear(code)-ref[k]),deviation=Math.abs(radiance-ref[k]);
      if(deviation>hdrMax)where={x,y,k,code,q,radiance,ref:ref[k]};
      max=Math.max(max,error);sum+=error;
      codes=Math.max(codes,Math.abs(code-q));quantized+=Math.abs(linear(code)-linear(q));
      hdrMax=Math.max(hdrMax,deviation);hdrSum+=deviation;
      n++;
    }
  }
  const metrics={...details,n,max,mean:sum/n,codes,displayMean:quantized/n,hdrMax,hdrMean:hdrSum/n,where};
  t.diagnostic(JSON.stringify(metrics));
  assert.ok(n>=minimum&&max<maxError&&codes<=1&&quantized/n<.002&&hdrMax<.002&&hdrSum/n<.0005,JSON.stringify(metrics));
}
