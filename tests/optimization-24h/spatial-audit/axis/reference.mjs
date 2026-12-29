// Independent exact integer lattice. Every finite binary32 is an integer
// multiple of 2^-149. Even overflow, underflow and ties are checked using
// integer arithmetic, not arithmetic copied from the WL law.
const f32=new Float32Array(1),u32=new Uint32Array(f32.buffer);
export function integer(v){
 f32[0]=v;
 const bits=u32[0],e=(bits>>>23)&255;
 if(e===255)return null;
 const m=(bits&0x7fffff)|(e?0x800000:0);
 return (bits>>>31?-BigInt(m):BigInt(m))<<BigInt(Math.max(e-1,0));
}
function unpackPositive(bits){
 u32[0]=bits;
 return integer(f32[0]);
}
export function roundBits(n,scale=0){
 if(n<0n)throw RangeError('Expected magnitude');
 let k=Math.max(scale,n.toString(2).length-24);
 let m=n>>BigInt(k);
 if(k>0){
  const half=1n<<BigInt(k-1),tail=n-(m<<BigInt(k));
  if(tail>half||(tail===half&&(m&1n)))m++;
  if(m===0x1000000n){k++;m>>=1n;}
 }
 return k-scale>253?0x7f800000:((k-scale)*0x800000)+Number(m);
}
export function exact(v){
 const a=v.map(integer);
 const reject=[-1,0,0,7];
 if(a.includes(null))return reject;
 for(const j of [0,6])for(let i=0;i<3;i++){
  const width=a[j+3+i]-a[j+i];
  if(width<=0n||roundBits(width)===0x7f800000)return reject;
 }
 const axes=[],widths=[];
 let contains=true,inside=true;
 for(let i=0;i<3;i++){
  const lo=a[i],hi=a[i+3],low=a[i+6],high=a[i+9];
  if(hi<low||high<lo)return [0,0,0,0];
  if(hi===low||high===lo)axes.push(i+1);
  else {
   const w=(hi<high?hi:high)-(lo>low?lo:low);
   widths.push(unpackPositive(roundBits(w)));
  }
  if(lo>low||hi<high)contains=false;
  if(low>lo||high<hi)inside=false;
 }
 if(axes.length===3)return [1,0,0,0];
 if(axes.length===2)return [2,0,0,0];
 if(axes.length===1){
  const patch=roundBits(widths[0]*widths[1],149);
  return [3,axes[0],patch,patch===0||patch===0x7f800000?7:0];
 }
 return [contains?(inside?7:5):inside?6:4,0,0,0];
}
