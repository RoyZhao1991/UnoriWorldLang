// No model service. Learn a small, inspectable regression from measured
// display-space changes under paired parameter sweeps with a fixed camera.
export function woodFeatures(reference,current,white,black,width){
 let count=0, clipped=0, changed=0, energy=0, whiteShift=0,glare=0,max=0,tails=0,details=0
 for(let i=0;i<current.length;i+=8){
   if(white[i+1]-black[i+1]<140)continue
   const r=current[i],g=current[i+1],b=current[i+2]
   const value=.21*r+.72*g+.07*b
   const lum=.21*reference[i]+.72*reference[i+1]+.07*reference[i+2]
   const d=value-lum
   count++;energy+=Math.max(0,d)**2;max=Math.max(max,d)
   if(d>16)changed++
   if(d>42)tails++
   if(value>213)clipped++
   if(value>180&&d>25)glare++
   whiteShift+=Math.max(0,Math.min(r,g,b)-Math.min(reference[i],reference[i+1],reference[i+2]))
   if(i>=width*4)details+=Math.abs(g-current[i-width*4+1])-Math.abs(reference[i+1]-reference[i-width*4+1])
 }
 if(count<150)throw Error('画面内的木纤维太少，请切回栈桥或舢板。')
 return {count,clipped:clipped/count,excess:changed/count,features:[Math.sqrt(energy/count)/32,changed/count,tails/count,glare/count,whiteShift/count/16,details/count/7,max/220]}
}
export function predict(model,features){
 const v=model.w.reduce((y,w,i)=>y+w*(features[i]-model.mean[i])/model.sd[i],model.bias)
 return 1/(1+Math.exp(-v))
}
export function selectWood(model,probes,target){
 const ranked=probes.map(q=>{
   const [rough,coat]=q.spec
   const risk=predict(model,q.obs.features)
   // Only unvarnished wood is eligible. Treat declared water as a separate layer.
   const prior=Math.abs(rough-target)*.26+coat*.52
   const loss=risk+.6*q.obs.excess+prior
   return {...q,risk,loss}
 })
 return ranked.sort((a,b)=>a.loss-b.loss)[0]
}
