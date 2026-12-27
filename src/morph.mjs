// Offline authoring utilities. No asset parser or spatial matching in a frame.
import {launch} from './chrome.mjs';
import {png} from './image.mjs';

function countOK(n){
  if(!Number.isInteger(n)||n<1||n>65536)throw RangeError('sample count must be in 1…65536');
}
function point(p){
  if(!Array.isArray(p)||![2,3].includes(p.length)||!p.every(Number.isFinite))throw TypeError('expected a finite 2D or 3D point');
  return [p[0],p[1],p[2]??0];
}
const fract=x=>x-Math.floor(x);
const mix=(a,b,t)=>a.map((v,k)=>v+t*(b[k]-v));
const sq=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;

// Midpoint stratification allocates samples in proportion to length or area.
function weighted(items,count,at) {
  countOK(count);
  const total=items.reduce((t,d)=>t+d.weight,0);
  if(!Number.isFinite(total)||total<=0)throw Error('target has no measurable extent');
  let i=0,sum=0;
  return Array.from({length:count},(_,j)=>{
    const t=(j+.5)*total/count;
    while(sum+items[i].weight<=t){sum+=items[i++].weight;}
    return at(items[i],(t-sum)/items[i].weight,j);
  });
}
export function sampleLines(segments,count){
  return weighted(segments.map(([a,b])=>{
    a=point(a);b=point(b);
    return {a,b,weight:Math.sqrt(sq(a,b))};
  }),count,({a,b},t)=>mix(a,b,t));
}
export function sampleMesh(vertices,indices,count){
  if(indices.length%3)throw Error('expected triangle indices');
  const triangles=[];
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=[0,1,2].map(j=>point(vertices[indices[i+j]]));
    const [x,y,z]=b.map((v,k)=>v-a[k]),[u,v,w]=c.map((v,k)=>v-a[k]);
    triangles.push({a,b,c,weight:Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)});
  }
  return weighted(triangles,count,({a,b,c},_,i)=>mix(a,mix(b,c,fract((i+.5)*.754877666)),Math.sqrt(fract((i+.5)*.569840291))));
}
export function sampleData(rows,count,project=row=>row){
  countOK(count);
  if(!rows.length)throw Error('empty data target');
  const positions=rows.map((row,i)=>point(project(row,i)));
  return Array.from({length:count},(_,i)=>positions[Math.floor((i+.5)*rows.length/count)].slice());
}
export function samplePixels({width,height,rgba},count,minAlpha=128){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||rgba.length!==4*width*height)throw Error('bad RGBA dimensions');
  let n=0;
  for(let i=3;i<rgba.length;i+=4)if(rgba[i]>=minAlpha)n++;
  if(n===0)throw Error('empty mask');
  countOK(count);
  const result=[];
  let seen=0;
  for(let i=0;i<width*height;i++)if(rgba[4*i+3]>=minAlpha){
    seen++;
    while(result.length<count && (result.length+.5)*n<seen*count) {
      const x=i%width+.5,y=Math.floor(i/width)+.5;
      result.push([(x-width/2)/height,(height/2-y)/height,0]);
    }
  }
  return result;
}
export const samplePNG=(bytes,count,minAlpha)=>samplePixels(png(bytes),count,minAlpha);

// SVG follows the browser's image decoder. It is never inserted into the DOM.
// The creator supplies fonts and self-contained vectors, as with wl outline.
export async function sampleArt({text,font='sans-serif',svg,width=1024,height=512},count) {
  countOK(count);
  if(!text && !svg)throw Error('expected text or SVG');
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>4194304)throw RangeError('bad raster dimensions');
  const browser=await launch({developer:false});
  try{
    const p=await browser.page('about:blank');
    const src=svg?'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64'):null;
    return await p.ev(`(async({text,font,src,width,height})=>{
      const countOK=${countOK};
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');
      if(src){
        const img=new Image();
        img.src=src;
        await img.decode();
        ctx.drawImage(img,0,0,width,height);
      }else{
        ctx.font=(height*.78)+'px '+font;
        ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(text,width/2,height/2,width*.97);
      }
      return (${samplePixels})({width,height,rgba:ctx.getImageData(0,0,width,height).data},${count});
    })(${JSON.stringify({text,font,src,width,height})})`);
  } finally {await browser.close();}
}

// Recursively split the widest shared axis into equal-size groups, then try
// pair swaps inside each leaf. Retain original pairing if it was already cheaper.
export function matchSamples(source,target) {
  countOK(source.length);
  const a=source.map(point), b=sampleData(target,a.length), order=Array.from(a.keys());
  const result=order.slice();
  function split(left,right){
    if(left.length<=16){
      for(let j=0;j<left.length;j++){
        for(let k=j+1;k<left.length;k++){
          const x=a[left[j]],y=a[left[k]],u=b[right[j]],v=b[right[k]];
          if(sq(x,v)+sq(y,u)<sq(x,u)+sq(y,v))[right[j],right[k]]=[right[k],right[j]];
        }
      }
      left.forEach((v,j)=>result[v]=right[j]);return;
    }
    let axis=0,widest=-1;
    for(let k=0;k<3;k++){
      let lo=Infinity,hi=-Infinity;
      for(let j=0;j<left.length;j++){
        const u=a[left[j]][k],v=b[right[j]][k];
        lo=Math.min(lo,u,v);hi=Math.max(hi,u,v);
      }
      if(hi-lo>widest){widest=hi-lo;axis=k;}
    }
    left.sort((i,j)=>a[i][axis]-a[j][axis]);
    right.sort((i,j)=>b[i][axis]-b[j][axis]);
    const n=left.length>>1;
    split(left.slice(0,n),right.slice(0,n));split(left.slice(n),right.slice(n));
  }
  split(order.slice(),order.slice());
  const energy=idx=>idx.reduce((s,j,i)=>s+sq(a[i],b[j]),0);
  const before=energy(order);
  const indices=energy(result)>before?order:result;
  return {indices,points:indices.map(j=>b[j]),before,after:energy(indices)};
}
