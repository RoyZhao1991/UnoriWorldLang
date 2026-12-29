// Exact small-grid reference. Exercise raw column costs, adversarial
// ties, transparent padding, extremely narrow runs and identical steps.
import {binaries,names} from './kernels.mjs';
for(const [i,trial] of binaries.entries())if(i)verify(binaries[0],trial,names[i]);

function verify(base,trial,name){
  const make=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  const a=make(base),b=make(trial);
  let seed=0x743a67ff;
  function next(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;}
  const round=Math.fround;
  let cases=0,values=0,omitted=0,maxBits=0;
  const activeOff=2**20,currentOff=2**21,sitesOff=2**22,costsOff=sitesOff+131072,
    startsOff=sitesOff+262144,signOff=5*1024*1024;
  const groups=[0,1,2,3,4,7,17,36,63,127];
  function check(n,axis,current,prior,sign,at,exact){
    const active=[];
    for(let j=0;j<n;j++)if(isFinite(current[j])){
      active.push(j);
      if(current[j]===current[j-1]&&current[j]===current[j+1])omitted++;
    }
    if(!active.length)return;
    const W=axis?n:7;
    const step=axis?1:W,start=axis?at*W:at;
    const compute=g=>{
      const buf=g.memory.buffer;
      const f=new Float32Array(buf,0,start+n*step);
      new Int32Array(buf,activeOff,active.length).set(active);
      new Float64Array(buf,currentOff,n).set(current);
      const mask=new Uint8Array(buf,signOff,start+n*step);
      if(axis)for(let j=0;j<n;j++){f[start+j]=prior[j];mask[start+j]=sign[j];}
      (axis?g.y:g.x)(at,n,W,active.length,activeOff,currentOff,sitesOff,costsOff,startsOff,signOff);
      return f;
    };
    const prev=compute(a),out=compute(b);
    const pa=new Uint32Array(prev.buffer),pb=new Uint32Array(out.buffer);
    for(let j=0,k=start;j<n;j++,k+=step){
      if(pa[k]!==pb[k])throw Error(JSON.stringify({cases,n,axis,at,j,before:prev[k],after:out[k],active,current}));
      if(exact){
        let cost=Infinity;
        for(const q of active){
          const d=current[q]-at;
          cost=Math.min(cost,(q-j)*(q-j)+round(d*d));
        }
        const target=round(axis?(sign[j]<128?-1:1)*Math.sqrt(round(Math.min(cost,prior[j]))):cost);
        if(!Object.is(target,out[k]))throw Error(JSON.stringify({target,value:out[k],n,j,axis,at,current}));
      }
      maxBits=Math.max(maxBits,pb[k]);values++;
    }
    cases++;
  }
  for(const n of [5,6,7,8,13,32,86,201,257,512,4096,16388]){
    const current=new Float64Array(n),prior=new Float32Array(n),sign=new Uint8Array(n);
    for(let t=0;t<(n<256?750:125);t++){
      current.fill(Infinity);
      const width=groups[next()%groups.length],at=next()%7;
      for(let j=2;j<n-2;){
        const span=width===0?n:1+next()%width;
        const value=t%8===0?at+0.5:(next()%13===0?Infinity:(next()%5)+((next()%128)+0.5)/(128+(next()%128)));
        current.fill(value,j,Math.min(n-2,j+span));j+=span;
      }
      for(let j=0;j<n;j++){prior[j]=(next()%16===0?Infinity:(next()%997)*0.013);sign[j]=next()%256;}
      for(const axis of [0,1])check(n,axis,current,prior,sign,at,n<130);
    }
  }
  console.log({name,cases,values,omitted,maxBits,baseline:base.length,trial:trial.length});
}
