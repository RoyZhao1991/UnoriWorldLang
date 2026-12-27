// Phrase = intent. The editable optical channels are the probe. All other
// channels (including colour and weather history) are held fixed throughout.
let intent, checkpoint=null, calibrationPending=false
function resetVision(){
 checkpoint=null
 id('revertLook').disabled=true
 id('lookInfo').textContent='以输入描述为目标，保留底色、环境与纹理。'
 delete id('lookInfo').dataset.review
}
function writeLook(next){
 const values={...changes}
 for(const name of vision.keys(next)){
   if(next[name]===intent[name])delete values[name]
   else values[name]=next[name]
 }
 recipe=resolveMatter(phrase,values)
 main=recipe.profile;changes=values;raw=false
 controls();sync()
}
function remember(){
 checkpoint={...main}
 id('revertLook').disabled=false
}
function attachVision(){
 id('revertLook').onclick=()=>{
   if(!checkpoint||calibrationPending)return
   const saved=checkpoint;remember();writeLook(saved)
   id('lookInfo').textContent='已切换。再次点击可来回对照。'
 }
 id('distort').onclick=()=>{
  if(calibrationPending)return
  remember();writeLook(vision.fault(main))
  id('lookInfo').textContent='已载入人为误配。点 AI 校正，或点对照返回。'
 }
 id('repair').onclick=async()=>{
   if(calibrationPending||raw||ratio)return
   const status=id('lookInfo')
   const manual=new URLSearchParams(location.search).has('manual')
   const goal=vision.target(intent,main)
   const current=main
   const control=id('lab')
   const canvas=id('gpu')
   calibrationPending=true
   control.inert=true;canvas.inert=true
   if(!manual)wl.stop()
   try{
     const capture=async (p,isolate)=>{
       io({...packInput('a',p),isolate,pauseCalibration:true})
       wl.step(1)
       return new Uint8Array(await wl.pixels(0))
     }
     const result=await vision.solve(visionModel,goal,current,capture,canvas.width,n=>status.textContent='测量第 '+n+' 组光学参数…')
     const {best,before,changed}=result
     if(changed.length){
       remember();writeLook(best.profile)
       status.textContent='已调整'+changed.map(k=>labels[k]).join('、')+'。色差均方根 '+before.obs.rmse.toFixed(1)+' → '+best.obs.rmse.toFixed(1)+' / 255'
     }else status.textContent='与描述相符，保留当前设置。'
     status.dataset.review=JSON.stringify(result)
   }catch(err){
     status.textContent=err.message
   }finally{
     io({...packInput('a',main),isolate:0,pauseCalibration:false})
     control.inert=false;canvas.inert=false
     calibrationPending=false
     wl.step(1);wl.frame(0)
     if(!manual)wl.start()
   }
 }
}
