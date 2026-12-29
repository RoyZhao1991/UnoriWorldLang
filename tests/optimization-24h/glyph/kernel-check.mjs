import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const root=process.env.WL_GLYPH_DIR;
const load=async id=>import(pathToFileURL(join(root,id,'runtime/ink-profile.js'))).then(m=>m.inkProfile);
const [base,next]=await Promise.all([load('base'),load('next')]);
let seed=119,checks=0,pixels=0,points=0,grids=0;
const random=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
const dims=[[1,1],[1,1023],[1023,1],[2,2],[3,7],[99,2],[113,215],[513,123],[725,864],[1789,440],[813,969]];
for(let i=0;i<192;i++){
  const [w,h]=dims[i]??[1+Math.floor(random()*96),1+Math.floor(random()*96)];
  const n=i%3===0?1:i===10?12288:Math.ceil(512*random()),side=i===10?768:Math.ceil(random()*99)+1;
  const mask=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=[127,128,0,255,(x+y)%2?127:128,x*y%2?0:255,
      x===0||y===0?255:0,x===w-1||y===h-1?129:0,Math.floor(256*random()),Math.floor(256*random()),
      x>Math.abs(y-h/2)&&x<w/2?255:1,(x+3*y)%128,(x+3*y)%256][i%13];
    mask[(y*w+x)*4+3]=a;
  }
  const p=Float32Array.from({length:4*n},()=>random()*1.4-.2);
  p[0]=0;p[1]=1;if(n>1){p[4]=1;p[5]=0;}
  let area=0;
  const bounds=new Uint16Array(2*h);
  for(let y=0;y<h;y++){
    let left=w,right=0;
    for(let x=0;x<w;x++){
      const a=mask[(y*w+x)*4+3];
      if(a){left=Math.min(left,x);right=x+1;area+=a;}
    }
    bounds[y*2]=left;bounds[y*2+1]=right;
  }
  for(const field of [false,true]){
    const a=field?new Float32Array(side*side):undefined,b=a?.slice();
    const x=base(mask,w,h,p,a),y=next(mask,w,h,p,b);
    assert.equal(Buffer.compare(Buffer.from(x.buffer),Buffer.from(y.buffer)),0,'profile '+i);
    if(a)assert.equal(Buffer.compare(Buffer.from(a.buffer),Buffer.from(b.buffer)),0,'grid '+i);
    if(a&&process.argv.includes('--clip')){
      const c=new Float32Array(side*side);
      const z=next(mask,w,h,p,c,bounds,area);
      assert.equal(Buffer.compare(Buffer.from(x.buffer),Buffer.from(z.buffer)),0,'clipped profile '+i);
      assert.equal(Buffer.compare(Buffer.from(a.buffer),Buffer.from(c.buffer)),0,'clipped grid '+i);
    }
    checks++;pixels+=w*h;points+=n;grids+=a?.length??0;
  }
}
console.log({checks,pixels,points,grids});
