// Optional uniqueness proof for a proposed root. Cost: two enclosures.
// Radius is derived from the **enclosed** residual, not the renderer error.
import {mid,mag,add,sub,scale,mul,pad} from './optics.mjs';
export function disk({domain,image},x,y,{u,v,jacobian}){
  const center=image([u,u,v,v]);
  const [a,b,c,d]=center.J.map(mid),det=a*d-b*c;
  if(!Number.isFinite(det)||det*jacobian<=0)return;
  const C=[[d/det,-b/det],[-c/det,a/det]];
  const r=sub(center.X,pad(x)),s=sub(center.Y,pad(y));
  const apply=([g,h],p,q)=>add(scale(g,p),scale(h,q));
  const offset=C.map(row=>apply(row,r,s));
  const h=2*Math.max(1e-14,...offset.map(mag));
  const box=[...pad(u-h,u+h),...pad(v-h,v+h)];
  if(box[0]<domain[0]||box[1]>domain[1]||box[2]<domain[2]||box[3]>domain[3])return;
  const {J}=image(box),dx=sub(box.slice(0,2),[u,u]),dy=sub(box.slice(2),[v,v]);
  const sign=sub(mul(J[0],J[3]),mul(J[1],J[2]));
  if(sign[0]*det<=0||sign[1]*det<=0)return;
  for(let i=0;i<2;i++){
    const p=sub([1-i,1-i],apply(C[i],J[0],J[2])),q=sub([i,i],apply(C[i],J[1],J[3]));
    if(mag(p)+mag(q)>.95)return;
    const k=add(sub([i?v:u,i?v:u],offset[i]),add(mul(p,dx),mul(q,dy)));
    if(k[0]<=box[2*i]||k[1]>=box[2*i+1])return;
  }
  return box;
}
export function certify(model,x,y,roots,expected){
  if(roots.length!==expected)return false;
  const seen=[];
  for(const r of roots){
    const b=disk(model,x,y,r);
    if(!b||seen.some(q=>!(q[0]>b[1]||b[0]>q[1]||q[2]>b[3]||b[2]>q[3])))return false;
    seen.push(b);
  }
  return true;
}
