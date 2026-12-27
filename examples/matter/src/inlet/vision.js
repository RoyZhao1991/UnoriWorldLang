const specimen=el('specimen')
const vnote=el('status')
let plate=null, treatment='dynamic', preset=[-1,0,0,0]
for(const family of vCatalog.groups){
 const box=document.createElement('optgroup')
 box.label=family
 for(const row of vCatalog.library.filter(m=>m.group===family))box.append(new Option(row.name+' · '+row.id,row.id))
 specimen.append(box)
}
specimen.value='Cu'
function weather(which){
 treatment=which
 const state={dynamic:[-1,0,0,0],polish:[0,0,0,0],spot:[.512,0,.51,0],flake:[.94,0,.94,0],film:[.94,1,.94,0]}
 preset=state[which]
 for(const b of all('[data-climate]'))press(b,b.dataset.climate===which)
 write({weatherTest:preset})
 if(which!=='dynamic'){
   exposure[3]=0;applyClimate()
 }
 el('corrode').textContent=which==='dynamic'&&exposure[3]?'停止淋雨':'动态淋雨'
}
const specimenRoute=()=>trial===5&&specimen.value!=='pier'
function profilePorts(p,initial){
 const old=vCatalog.pack(initial),now=vCatalog.pack(p)
 return {...Object.fromEntries(Object.entries(now).map(([k,x])=>['v'+k,x])),
    vPriorOpt:old.opt,vPriorLobe:old.lobe,vPriorFinish:old.finish,
    inspect:p.medium?2:1,correction:[0,0,0,0]}
}
function showPlate(value){
 const p=plate.original
 write({...profilePorts(value,p),isolate:0})
 const desc=value.medium?'散射 '+value.scatter.toFixed(2):p.family==='metals'||p.family==='alloy'?'金属度 '+value.metal.toFixed(2):p.emit>0||value.emit>0?'发光 '+value.emit.toFixed(2):'清漆 '+pct(value.coat)
 liveStats=p.name+'　粗糙度 '+value.rough.toFixed(2)+'\n'+desc+'　'+(value.medium?'折射率 '+value.ior.toFixed(2):value.oxideAmount?'氧化 '+pct(value.oxideAmount):value.sheen?'绒光 '+pct(value.sheen):'水膜 '+pct(value.film))
}
function newPlate(refocus=false){
 clearCalibration()
 delete vnote.dataset.review
 const routed=specimenRoute()
 el('intentional').hidden=!routed
 el('plateControls').hidden=!routed
 el('woodHelp').hidden=routed
 write({inspect:0,isolate:0})
 plate=null
 if(!routed){
   exposure[2]=0
   if(trial===5)sampleFault()
 }else{
   exposure[2]=1
   const goal=vCatalog.resolveMatter(specimen.value).profile
   const canAge=!!(goal.metal&&goal.reactivity)
   el('vAgeLabel').hidden=!canAge
   el('vWetLabel').hidden=goal.medium
   if(canAge)goal.oxideAmount=Number(el('vAge').value)/100
   if(!goal.medium)goal.film=Number(el('vWet').value)/100
   el('vAgeNum').textContent=pct(goal.oxideAmount)
   el('vWetNum').textContent=pct(goal.film)
   el('intentional').textContent=(goal.medium?'以灯罩为透射样片。':'以灯架为表面样片。')+'对照人为误配与校正结果。'
   plate={goal,original:vision.fault(goal)}
   showPlate(plate.original)
   activate('fault',true)
 }
 change('b')
 applyClimate()
 if(refocus)startView()
}
specimen.onchange=()=>{
 el('vAge').value=0;el('vWet').value=0
 newPlate(true)
}
for(const k of ['vAge','vWet'])el(k).oninput=()=>newPlate()
for(const b of all('[data-climate]'))b.onclick=()=>weather(b.dataset.climate)
function plateMessage(){
 const {before,best,changed}=plate.result
 const message='RGB 均方根误差 '+before.obs.rmse.toFixed(1)+' → '+best.obs.rmse.toFixed(1)+' / 255'
 vnote.textContent=changed.length?message:'在当前画面下差异很小，保留原值。'
}
async function solvePlate(){
 if(!plate||tuning)return
 if(plate.result){showPlate(plate.result.best.profile);plateMessage();activate('fault',false);change('b');return}
 const prior=!!wl.state('main.lock')
 tuning=true;ui.classList.add('busy');ui.inert=true;el('gpu').inert=true
 if(!manual)wl.stop()
 try{
   change('b');write({lock:true})
   const capture=async(p,isolate)=>{
     write({...profilePorts(p,plate.original),isolate});wl.step(1)
     return new Uint8Array(await wl.pixels(0))
   }
   const result=await vision.solve(visionModel,plate.goal,plate.original,capture,el('gpu').width,n=>vnote.textContent='测量第 '+n+' 组光学参数…')
   plate.result=result
   vnote.dataset.review=JSON.stringify(result)
   showPlate(result.best.profile)
   plateMessage()
   activate('fault',false);el('solve').textContent='校正后'
 }catch(err){
   showPlate(plate.original);vnote.textContent=err.message
 }finally{
   write({lock:prior,isolate:0});wl.step(1);wl.frame(0)
   tuning=false;ui.classList.remove('busy');ui.inert=false;el('gpu').inert=false
   if(!manual)wl.start()
   report()
 }
}
