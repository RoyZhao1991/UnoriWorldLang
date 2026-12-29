const box=(lo,hi)=>[...lo,...hi];
const three=v=>[v,v,v];
const unit=[0,0,0,1,1,1];
const both=(l,h)=>[...unit,...box(l,h)];
const permute=(v,i)=>v.map((_,j)=>v[3*Math.floor(j/3)+(j+i)%3]);
export const min=2**-149,nrm=2**-126,max=(2-2**-23)*2**127;
export function* samples(){
 for(const p of [-3,-1,-.5,0,.25,.5,1,2]){
  for(const q of [-3,-1,-.5,0,.25,.5,1,2]){
   for(const r of [-3,-1,-.5,0,.25,.5,1,2]){
    for(const width of [.25,1,2,4]){
     const v=both([p,q,r],[p+width,q+width,r+width]);
     yield v; yield v.slice(6).concat(v.slice(0,6));
    }
   }
  }
 }
 for(const v of [
  both([-0,-0,-0],[1,1,1]),
  both([1,-0,-0],[2,1,1]),
  [-1,-1,-1,-0,-0,-0,+0,+0,+0,1,1,1],
  [-1,-1,-1,-0,1,1,+0,+0,+0,1,1,1],
  [-1,-1,-1,-0,1,1,min,0,0,1,1,1],
  [-1,-1,-1,nrm,1,1,nrm+min,0,0,1,1,1],
  [-1,-1,-1,nrm+min,1,1,nrm,0,0,1,1,1],
  [-1,-1,-1,-nrm,1,1,-nrm-min,0,0,1,1,1],
  [-max,0,0,-max/2,1,1,max/2,0,0,max,1,1],
  [-max,0,0,max,1,1,0,0,0,1,1,1],
  [0,0,0,min,min,min,min,0,0,min*2,min,min],
  [0,0,0,min,1,1,min,0,0,min*2,1,1],
  [0,0,0,1,max,max,1,0,0,2,max,max],
  [0,0,0,1,min,.5,1,0,0,2,min,.5],
  [0,0,0,1,3*min,.5,1,0,0,2,3*min,.5]
 ]){
  for(let i=0;i<3;i++){
   const a=permute(v,i);
   yield a;yield a.slice(6).concat(a.slice(0,6));
  }
 }
 for(const p of [NaN,Infinity,-Infinity,max,-max,-0,+0,min,-min]){
  for(let i=0;i<12;i++){const a=both([1,0,0],[2,1,1]);a[i]=p;yield a;}
 }
 let state=0x91cba17;
 const u=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0};
 const buf=new Uint32Array(1),floats=new Float32Array(buf.buffer);
 const finite=()=>{buf[0]=(u()&0x807fffff)|((u()%255)<<23);return floats[0];};
 function randomBox(){
  const lo=[],hi=[];
  for(let i=0;i<3;i++){
   const p=finite(),q=finite();lo.push(Math.min(p,q));hi.push(Math.max(p,q));
  }
  return box(lo,hi);
 }
 for(let j=0;j<8192;j++){
  const v=randomBox().concat(randomBox());
  if(j%3!==0)v[6+(j%3)]=v[3+(j%3)];
  if(j%4===0){v[6]=v[3];v[9]=v[3]>0?Math.max(v[3],v[9]):1;}
  yield v;
 }
}
