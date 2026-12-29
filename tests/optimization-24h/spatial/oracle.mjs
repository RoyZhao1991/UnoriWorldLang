// Dense binary64 row-pivoted Gaussian elimination, independent of the
// generated sparse star-mesh solve and of WorldLang geometry routines.
import assert from 'node:assert/strict';
export function exact(n,heat,previous,p,sign,seamArea){
  const split=n>>1;
  const ix=Array.from({length:n},(_,i)=>i);
  const mat=ix.map(()=>new Float64Array(n+1));
  const covered=new Float64Array(n);
  const conduct=i=>i===split?p.material:heat?2:.25;
  let watched;
  for(let i=1;i<n;i++){
    const a=i-1,b=i;
    const area=i!==split?1:seamArea??(p.gap>0?0:Math.max(0,1-Math.abs(p.dz)));
    covered[a]+=area;covered[b]+=area;
    const auto=heat?area/(0.5/conduct(a)+0.5/conduct(b)+p.contact):area*p.contact;
    let g=auto;
    if(i===split){
      g+=p.custom;
      if(p.mode===1)g=p.boost;
      if(p.mode===2)g+=p.boost;
      if(p.mode===3)g*=p.boost;
      watched={area,auto,g};
    }
    mat[a][a]+=g;mat[b][b]+=g;
    mat[a][b]-=g;mat[b][a]-=g;
  }
  for(const i of ix){
    const ambient=p.leak*(6-covered[i])+(heat?0:conduct(i));
    const diagonal=(1+i%3)*(i===split?p.adjust:1)/p.seconds;
    mat[i][i]+=ambient+diagonal;
    mat[i][n]=diagonal*previous[i]+ambient*p.ref+(i===0?p.source*sign:0);
  }
  for(const i of ix){
    let pivot=i;
    for(let j=i+1;j<n;j++)if(Math.abs(mat[j][i])>Math.abs(mat[pivot][i]))pivot=j;
    [mat[i],mat[pivot]]=[mat[pivot],mat[i]];
    assert.notEqual(mat[i][i],0);
    for(let j=i+1;j<n;j++){
      const s=mat[j][i]/mat[i][i];
      for(let k=i;k<=n;k++)mat[j][k]-=s*mat[i][k];
    }
  }
  const v=[];
  for(let i=n-1;i>=0;i--){
    let x=mat[i][n];
    for(let j=i+1;j<n;j++)x-=mat[i][j]*v[j];
    v[i]=x/mat[i][i];
  }
  return {v,...watched,flow:(v[split]-v[split-1])*watched.g};
}
export function schedule(t){
  return {ref:t%8/4,dz:[0,.5,1,.25][Math.floor(t/9)%4],gap:Math.floor(t/17)%2?.25:0,
    seconds:[1/16,1/32,1/8][Math.floor(t/23)%3],adjust:[.75,1,1.25][Math.floor(t/13)%3],
    material:[.5,1,2][Math.floor(t/29)%3],custom:Math.floor(t/11)%2?.25:0,
    mode:Math.floor(t/19)%4,boost:Math.floor(t/43)%2?.375:0,
    source:1+(t%13)/16,renew:t%157===85,seed:1/8,resetStep:t%191===77};
}
