// Degree-six tensor interpolation, two components in adjacent f64 slots.
// Each pass transposes its output, so both axes use the same row kernel.
// The seven-term reductions start at +0 and retain the original node order.
function rows(src,dst,basis){
  const w0=basis[0],w1=basis[1],w2=basis[2],w3=basis[3],w4=basis[4],w5=basis[5],w6=basis[6];
  for(let j=0;j<7;j++){
    const s=14*j;
    const x0=src[s],x1=src[s+2],x2=src[s+4],x3=src[s+6],x4=src[s+8],x5=src[s+10],x6=src[s+12];
    const y0=src[s+1],y1=src[s+3],y2=src[s+5],y3=src[s+7],y4=src[s+9],y5=src[s+11],y6=src[s+13];
    for(let k=0;k<7;k++){
      const d=14*k+2*j;
      dst[d]  =0+x0*w0[k]+x1*w1[k]+x2*w2[k]+x3*w3[k]+x4*w4[k]+x5*w5[k]+x6*w6[k];
      dst[d+1]=0+y0*w0[k]+y1*w1[k]+y2*w2[k]+y3*w3[k]+y4*w4[k]+y5*w5[k]+y6*w6[k];
    }
  }
}
export function tensor(coeff,temp,basis){
  rows(coeff,temp,basis);
  rows(temp,coeff,basis);
}
