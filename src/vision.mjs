// No camera, network or imported image. Calibrate the declared material
// against the actual render under the same lighting, mask, state and view.
export function makeVision(){
 const optics=['rough','ior','scatter','thickness']
 const solids=['rough','coat','coatRough','metal','ior','anisotropy','sheen','scatter','emit']
 const keys=p=>p.medium?optics:solids
 function target(intent,current,locked=[]){
   if(intent.id!==current.id)throw Error('基材不一致')
   const p={...current}
   for(const k of keys(intent))if(!locked.includes(k))p[k]=intent[k]
   return p
 }
 function blend(a,b,t,only=keys(a)){
   const p={...a}
   for(const k of only)p[k]=t===1?b[k]:a[k]+t*(b[k]-a[k])
   return p
 }
 // Reproducible stress inputs, distinct from the historical scene renderer.
 function fault(p,i=0){
   const copy=patch=>({...p,...patch})
   const glossy={rough:.085,coat:.96,coatRough:.075}
   const matt={rough:.964,coat:0,sheen:0,anisotropy:0}
   if(p.medium)return copy([{rough:.83,scatter:.72,ior:1.87,thickness:.091},{scatter:.69},{ior:2.15},{rough:.74},{thickness:.29},{rough:.52,ior:1.07}][i%6])
   const bad=p.metal?{...matt,metal:.04}:p.emit>0?{...matt,emit:.02}:p.coat>.39?matt:p.sheen>.1?{...glossy,sheen:0,anisotropy:0}:{...glossy,metal:.46,scatter:0}
   return copy([bad,{...glossy,metal:p.metal?.35:.87},{rough:p.rough>.52?.14:.88,coat:0},{emit:p.emit>0?.04:.58},{...glossy,ior:2.33},{...matt,metal:p.metal?.02:.72,scatter:p.metal?0:.66}][i%6])
 }
 function mask(white,black,width){
   if(!width||white.length!==black.length||white.length%(width*4))throw Error('采样尺寸已变化，请重试')
   const list=[]
   const stride=white.length>4800000?3:white.length>1800000?2:1
   for(let i=0;i<white.length;i+=4*stride){
     if(white[i+1]-black[i+1]>148 && white[i]-black[i]>124)list.push(i)
   }
   if(list.length<84)throw Error('可见材质太少，请回到机位后重试')
   return {width,indices:Uint32Array.from(list),size:white.length}
 }
 function measure(ref,rgba,m){
   if(ref.length!==m.size||rgba.length!==m.size)throw Error('窗口尺寸已变化，请重新测量')
   let sq=0,rgb=0,light=0,dark=0,mild=0,tail=0,peak=0,edge=0,chroma=0,sat=0
   const n=m.indices.length
   for(const i of m.indices){
     const r=rgba[i]-ref[i],g=rgba[i+1]-ref[i+1],b=rgba[i+2]-ref[i+2]
     const diff=.2126*r+.7152*g+.0722*b
     const k=Math.abs(diff)
     sq+=k*k;rgb+=r*r+g*g+b*b
     light+=diff>16;dark+=diff< -16;mild+=k>5;tail+=k>38
     peak+=Math.max(0,k-12)**2
     chroma+=Math.abs(r-g)+Math.abs(b-g)
     if(i>=m.width*4)edge+=Math.abs(g-(rgba[i+1-m.width*4]-ref[i+1-m.width*4]))
     sat+=Math.abs(Number(Math.max(rgba[i],rgba[i+1],rgba[i+2])>240)-Number(Math.max(ref[i],ref[i+1],ref[i+2])>240))
   }
   const rmse=Math.sqrt(rgb/(3*n))
   const x=[rmse,Math.sqrt(sq/n),Math.sqrt(peak/n),light/n*100,dark/n*100,mild/n*100,tail/n*100,edge/n,chroma/n,sat/n*100].map(v=>Math.log1p(v))
   return {x,count:n,rmse,brighter:light/n,darker:dark/n}
 }
 function risk(model,p,x){
   const w=model.families[p.family]
   if(!w||x.length!==model.sd.length)throw Error('缺少对应的视觉模型')
   let z=w[0]
   for(let j=0;j<x.length;j++)z+=w[j+1]*(x[j]-model.mean[j])/model.sd[j]
   return 1/(1+Math.exp(-z))
 }
 async function solve(model,goal,now,read,width,onProgress=()=>{}){
   const m=mask(await read(goal,1),await read(goal,-1),width)
   const ref=await read(goal,0)
   const results=[]
   const changes=keys(goal).filter(k=>Math.abs(now[k]-goal[k])>.00001)
   const seen=new Map()
   async function probe(p){
     const signature=changes.map(k=>p[k]).join('|')
     if(seen.has(signature))return seen.get(signature)
     onProgress(seen.size+1)
     const obs=measure(ref,await read(p,0),m)
     const probability=risk(model,goal,obs.x)
     const move=changes.reduce((v,k)=>v+Math.abs((p[k]-now[k])/(goal[k]-now[k])),0)/Math.max(1,changes.length)
     const invalid=Math.abs(p.metal-goal.metal)>.02||Math.abs(p.emit-goal.emit)>.06
     const acceptable=!invalid&&probability<.20&&obs.rmse<=4.5
     const entry={profile:p,obs,risk:probability,move,acceptable}
     results.push(entry);seen.set(signature,entry)
     return entry
   }
   const before=await probe(now)
   let best=before
   if(!before.acceptable && changes.length){
     // First try a sparse correction. Never interpolate metal into a dielectric.
     const fixed=blend(now,goal,1,['metal','emit'])
     const shape=goal.medium?['rough','scatter']:['rough','coat','coatRough']
     const sparse=await probe(blend(fixed,goal,1,shape))
     const residual=await probe(blend(fixed,goal,1,changes.filter(k=>!shape.includes(k))))
     const viable=[sparse,residual].filter(row=>row.acceptable&&row.obs.rmse<=before.obs.rmse)
     if(!viable.some(row=>row.move<.55)){
       // Bracket the least intervention accepted under the *current* view.
       let lo=0,hi=1
       for(let j=0;j<4;j++){
         const t=lo+(hi-lo)*(j===0?.8:.5)
         const attempt=await probe(blend(fixed,goal,t))
         if(attempt.acceptable&&attempt.obs.rmse<=before.obs.rmse){
           hi=t;viable.push(attempt)
         }else lo=t
       }
     }
     if(!viable.length)viable.push(await probe(goal))
     best=viable.sort((a,b)=>a.move-b.move||a.risk-b.risk)[0]
     if(best.obs.rmse>before.obs.rmse+.0001)best=before
   }
   return {before,best,probes:results.length,changed:changes.filter(k=>Math.abs(now[k]-best.profile[k])>.00001)}
 }
 return {measure,mask,risk,keys,target,fault,blend,solve}
}
