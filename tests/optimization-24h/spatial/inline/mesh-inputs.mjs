export function grid(n,kind='explicit'){
  const m={pos:[],nrm:[],uv:[],idx:[]};
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const x=i/n,y=j/n;
    const z=.05*Math.cos(x*7)*Math.sin(y*7);
    m.pos.push(x,y,z);
    m.uv.push(x,y);
    const generated=kind==='implicit'||kind==='mixed'&&j===n;
    if(generated)m.nrm.push(0,0,0);
    else m.nrm.push(.35*Math.sin(x*7)*Math.sin(y*7),-.35*Math.cos(x*7)*Math.cos(y*7),1);
    if(j&&i){
      const k=j*(n+1)+i;
      m.idx.push(k-n-2,k-n-1,k-1,k-1,k-n-1,k);
    }
  }
  if(kind==='split'){
    const length=m.idx.length;
    for(let i=0;i<length;i++){
      const j=m.idx[i];
      m.idx[i]=m.pos.length/3;
      m.pos.push(...m.pos.slice(3*j,3*j+3));
      m.nrm.push(...m.nrm.slice(3*j,3*j+3));
      m.uv.push((i%3)/2,i%2);
    }
    // Keep only the split corners so the index list has no unused prefix.
    const skip=(n+1)**2;
    m.pos.splice(0,skip*3);m.nrm.splice(0,skip*3);m.uv.splice(0,skip*2);
    m.idx=m.idx.map(v=>v-skip);
  }
  return m;
}
