// Independent binary64 Cholesky solution of the storage + conductive balance.
// Geometry is defined by axis-aligned unit cells at scalar centers known here.
// All heat capacity, shunt, leakage, masked area and source terms are derived
// independently from the fixture. No WorldLang assembly or elimination routine.
export function solve(n,heat,p,previous,sign){
 const split=n>>1;
 const matrix=Array.from({length:n},()=>new Float64Array(n+1));
 const covered=new Float64Array(n);
 const links=[];
 const material=i=>i===split?p.material:heat?2:.25;
 function link(i,j,g){
  matrix[i][i]+=g;matrix[j][j]+=g;
  matrix[i][j]-=g;matrix[j][i]-=g;
  if(g!==0)links.push([i,j]);
 }
 let center;
 for(let b=1;b<n;b++){
  const a=b-1;
  const area=b===split?p.gap>0?0:Math.max(0,1-Math.abs(p.dz)):1;
  const conduct=heat?area/(.5/material(a)+.5/material(b)+p.contact):area*p.contact;
  let g=conduct;
  if(b===split){
   if(p.mode===1)g=p.boost;
   else {
    g+=p.custom;
    if(p.mode===2)g+=p.boost;
    if(p.mode===3)g*=p.boost;
   }
   center={area,conduct,g};
  }
  link(a,b,g);
  covered[a]+=area;covered[b]+=area;
 }
 for(const [a,b] of [[0,n-1],[1,n-2]]){
  // These two pairs do not touch. The user can bridge them explicitly.
  link(a,b,p.mode===1||p.mode===2?p.boost:0);
 }
 for(let i=0;i<n;i++){
  const storage=(1+i%3)*(i===split?p.adjust:1)/p.seconds;
  const boundary=(6-covered[i])*p.leak+(heat?0:material(i));
  matrix[i][n]=previous[i]*storage+boundary*p.ref+(i===0?p.source*sign:0);
  matrix[i][i]+=boundary+storage;
 }
 for(let i=0;i<n;i++){
  for(let j=0;j<=i;j++){
   let r=matrix[i][j];
   for(let k=0;k<j;k++)r-=matrix[i][k]*matrix[j][k];
   matrix[i][j]=i===j?Math.sqrt(r):r/matrix[j][j];
  }
 }
 const v=new Float64Array(n);
 for(let i=0;i<n;i++){
  let r=matrix[i][n];
  for(let j=0;j<i;j++)r-=matrix[i][j]*v[j];
  v[i]=r/matrix[i][i];
 }
 for(let i=n-1;i>=0;i--){
  for(let j=i+1;j<n;j++)v[i]-=matrix[j][i]*v[j];
  v[i]/=matrix[i][i];
 }
 return {v,links,...center,flow:(v[split]-v[split-1])*center.g};
}
