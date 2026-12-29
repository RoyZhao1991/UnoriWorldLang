// Separate small-grid reference. Enumerate all half-coverage crossings and
// take their minimum distance directly, without a sweep or segment fill.
import assert from 'node:assert/strict';

function reference(alpha,w,h,side){
  const at=(x,y)=>x>=0&&x<w&&y>=0&&y<h?alpha[y*w+x]:0;
  const along=[],across=[];
  function crossing(store,x,y,a,b){
    if((a>=128)===(b>=128))return;
    store.push(x+1+(127.5-a)/(b-a),y+2);
  }
  for(let y=0;y<h;y++)for(let x=0;x<=w;x++)crossing(along,x,y,at(x-1,y),at(x,y));
  for(let x=0;x<w;x++)for(let y=0;y<=h;y++)crossing(across,y,x,at(x,y-1),at(x,y));
  const values=new Float32Array(side*side);
  if(!along.length)return values.fill(-1);
  function minSquare(list,x,y){
    let best=Infinity;
    for(let k=0;k<list.length;k+=2){
      const a=x-list[k],b=y-list[k+1];
      // The contract rounds the distance along a scan line first.
      best=Math.min(best,Math.fround(a*a)+b*b);
    }
    return best;
  }
  function cell(x,y){
    const d=Math.min(minSquare(along,x,y),minSquare(across,y,x));
    const sign=at(x-2,y-2)>=128?1:-1;
    return Math.fround(sign*Math.sqrt(Math.fround(d)));
  }
  const dx=w/(side-1),dy=h/(side-1);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const x=i*dx+1.5,y=j*dy+1.5,l=Math.floor(x),t=Math.floor(y),u=x-l,v=y-t;
    const a=(1-u)*cell(l,t)+u*cell(l+1,t);
    const b=(1-u)*cell(l,t+1)+u*cell(l+1,t+1);
    values[j*side+i]=((1-v)*a+v*b)/h;
  }
  return values;
}
export function oracle(sources,kernel){
  const implementations=sources.map(text=>Function('inkProgram',
    text.replace('export function','function')+';return inkProfile;')(kernel));
  let cases=0,samples=0;
  const targets=[
    [1,1,3,()=>0],[1,1,3,()=>127],[1,1,3,()=>128],
    [9,5,17,(x,y)=>(x*41+y*23)%256],
    [65,67,9,(x,y)=>127+((x+y)&1)],
    [80,71,9,(x,y)=>x<=64&&(x%2===0)?255:0],
    [205,168,5,(x,y)=>y<3?0:(x&1)*255],
    [168,205,5,(x,y)=>x<3?0:(y&1)*255],
    [202,188,7,(x,y)=>y===187?(x&1)*255:(x>20&&x<145?200:35)],
    [223,170,7,(x,y)=>(x-92)**2+(y-75)**2<52**2?179:0],
    [247,188,5,(x,y)=>x===0||y===0||x===246||y===187?255:0],
    [223,170,7,(x,y)=>x===130&&y===3?255:0]
  ];
  for(const [w,h,side,fn] of targets){
    const alpha=Uint8Array.from({length:w*h},(_,i)=>fn(i%w,Math.floor(i/w)));
    const mask=new Uint8ClampedArray(w*h*4);
    for(let i=0;i<alpha.length;i++)mask[4*i+3]=alpha[i];
    const expected=reference(alpha,w,h,side);
    cases++;samples+=expected.length;
    for(const implementation of implementations)for(const native of [false,true]){
      const grid=new Float32Array(expected.length);
      implementation(mask,w,h,new Float32Array([.5,.5,1,0]),grid,undefined,undefined,native);
      assert.deepEqual(new Uint32Array(grid.buffer),new Uint32Array(expected.buffer));
    }
  }
  return {cases,samples,variants:implementations.length};
}
