/* PROFILE_MODEL */
let trial=0, generation=0, exposure=[-24,0,0,0], optics=true, pressure=440
let closing=0, liveStats='', optimized=null, tuning=false
let quality='auto', activeQuality=1
const ids=Array.from(document.querySelectorAll('[data-trial]'))
const input=el('beamType')
for(const item of colors.filter(u=>['Pi','Ok','Wa','Bm'].includes(u.id)))input.add(new Option(item.name,item.id))
const defaults=[0.18,.95,.12,1]
const activate=(id,v)=>press(el(id),!!v)
const pct=v=>Math.round(v*100)+'%'
const manual=new URLSearchParams(location.search).has('manual')
/* VISION_PANEL */
function startView(){
 if(trial===1){shot(1,false);key('KeyI');ship(true)}
 if(trial===2)shot(4)
 if(trial===3){shot(9,false);key('KeyJ')}
 if(trial===4){shot(6,false);key('KeyL')}
 if(trial===5){shot(6,!specimenRoute());if(specimenRoute())key("KeyL")}
}
function applyClimate(){
 el('degrees').textContent=exposure[0]+'°'
 el('air').value=exposure[0]
 el('force').value=pressure
 el('newtons').textContent=pressure+' N'
 activate('douse',exposure[1]>0);activate('relight',exposure[2]>0)
 el('lampPower').textContent=exposure[2]?'熄灯 · 冷却凝固':'点灯 · 加热熔蜡'
 activate('corrode',exposure[3]>0);activate('spectral',optics)
 el('spectral').textContent=optics?'六波段':'基础 RGB'
 activate('cold',exposure[0]<0);activate('warm',exposure[0]>0)
 activate('soak',+el('wet').value>=70)
 write({trial,cycle:generation,climate:exposure,optical:optics,loadN:pressure})
}
function materialWood(value){
 el('fibre').value=value
 el('fibre').dispatchEvent(new Event('change'))
}
let originalWood=null
function setTrial(value,move=true){
 if(tuning)return
 if(trial===3&&value!==3&&originalWood){
   materialWood(originalWood.fibre);el('wet').value=originalWood.wet;write({wetting:+originalWood.wet/100})
   originalWood=null
 }
 if(closing)clearTimeout(closing)
 write({inspect:0,isolate:0,weatherTest:[-1,0,0,0]})
 plate=null;trial=value;generation++;optimized=null;optics=true;exposure=[-24,0,0,0];pressure=440
 el('bench').hidden=!trial;el('status').textContent=''
 el('trialName').textContent=['','冰封与消融','燃烧与传热','舢板承重','铜绿与铁锈','AI 视觉校正'][trial]
 el('resetTrial').textContent=trial===3?'换新板':'重置'
 for(const b of ids)press(b,+b.dataset.trial===trial)
 all('[data-body]').forEach(e=>e.hidden=+e.dataset.body!==trial)
 if(trial){
   change('b')
   if(wl.io.read().still && !manual)key('Space')
   if(trial===4){exposure[2]=1;weather("dynamic")}
   if(trial===3){
     originalWood??={fibre:el('fibre').value,wet:el('wet').value}
     materialWood(input.value)
   }
   if(trial===5)newPlate()
   if(move)startView()
 }else if(move){shot(9)}
 el('resultText').textContent=''
 applyClimate();menu(false)
}
function report(){
 if(!wl.ready||tuning)return
 const {waxState:wax,thermalState:h,reaction:r,split,mechanical:b,chemistry:c,seconds:s}=wl.io.read()
 if(!h)return
 const lines=['',
 '水温 '+h[0].toFixed(1)+' °C　冰相 '+pct(h[1])+'\n积雪覆盖 '+pct(c[2]),
 '木材 '+Math.round(h[2])+' °C　炉盆 '+Math.round(h[3])+' °C\n燃料消耗 '+pct(r[1])+'　蒸发 '+Math.round(r[2]*1000)+' g',
 (split?'已断裂':'挠度 '+(b[0]*1000).toFixed(1)+' mm')+'　损伤 '+pct(b[2])+'\n弯曲应力 '+b[1].toFixed(1)+' MPa\n额外吃水 '+(b[3]*100).toFixed(1)+' cm',
 '氧化 '+pct(c[0])+'　水膜 '+pct(c[1])+'\n蜡温 '+wax[0].toFixed(1)+' °C　熔化 '+pct(wax[1]),
 liveStats||'待测样本　粗糙度 0.18\n清漆覆盖 95%'
 ]
 if(trial)el('resultText').textContent=lines[trial]
 if(trial===3)activate('soak',+el('wet').value>=70)
 if(trial===2&&exposure[2]>0&&h[2]>480){exposure[2]=0;applyClimate()}
 if(!manual&&quality==='auto'){
   const cost=wl.renderScale<.58?.15:wl.renderScale<.8?.46:1
   if(activeQuality!==cost){activeQuality=cost;wl.opts({px:cost<.25?2.0:cost<.6?1.31:.83});write({fidelity:cost})}
 }
}
function clearCalibration(){
 optimized=null;liveStats='';el('status').textContent=''
 el('solve').textContent='AI 校正'
}
function chooseRecipe(result){
 write({correction:result.spec})
 liveStats='粗糙度 '+result.spec[0].toFixed(2)+'　清漆 '+pct(result.spec[1])+'\n异常增亮面积 '+(result.obs.excess*100).toFixed(1)+'%'
}
async function solveGloss(){
 if(tuning||trial!==5)return
 if(specimenRoute())return solvePlate()
 if(optimized){change('b');chooseRecipe(optimized);activate('fault',false);return}
 if(el('fibre').value==='上漆胡桃木'){
   el('status').textContent='已明确要求上漆，保留清漆。请先选裸木。';return
 }
 const wasLocked=!!wl.state('main.lock')
 const note=el('status')
 tuning=true;ui.classList.add('busy')
 const pausedLoop=!manual
 if(pausedLoop)wl.stop()
 try{
  change('b');write({lock:true})
  const capture=async spec=>{
   write({correction:spec});wl.step(1)
   return new Uint8Array(await wl.pixels(0))
  }
  note.textContent='正在测量木材区域…'
  const reference=await capture([0,0,0,0]),white=await capture([0,0,0,-1]),black=await capture([0,0,0,-2])
  const probes=[]
  const target=colors.find(x=>x.id===el('fibre').value)?.ports.woodFinish[0]??.77
  const variants=[defaults,[.39,.34,.23,1],[.57,.18,.24,1],[.68,0,.25,1],[target,0,.24,1],[.9,0,.22,1]]
  for(const spec of variants){
    note.textContent='评估第 '+(1+probes.length)+' / '+variants.length+' 组参数…'
    const rgba=await capture(spec)
    probes.push({spec,obs:woodFeatures(reference,rgba,white,black,el('gpu').width)})
  }
  optimized=selectWood(learned,probes,target)
  note.textContent='评估了 '+probes.length+' 组参数。原有异常增亮面积 '+(probes[0].obs.excess*100).toFixed(1)+'%'
  chooseRecipe(optimized)
  activate('fault',false)
  el('solve').textContent='校正后'
 }catch(e){
  write({correction:defaults});note.textContent=e.message
 }finally{
  write({lock:wasLocked});wl.step(1);wl.frame(0)
  tuning=false;ui.classList.remove('busy')
  if(pausedLoop)wl.start()
  report()
 }
}
ids.forEach(b=>b.onclick=()=>{clearCalibration();setTrial(trial===+b.dataset.trial?0:+b.dataset.trial)})
el('resetTrial').onclick=()=>{clearCalibration();setTrial(trial,false)}
el('endTrial').onclick=()=>setTrial(0)
el('focus').onclick=()=>{if(specimenRoute())newPlate();else if(trial===5&&!specimenRoute()){clearCalibration();el('fault').click()}startView()}
el('air').oninput=e=>{exposure[0]=+e.target.value;applyClimate()}
el('cold').onclick=()=>{exposure[0]=-24;applyClimate()}
el('warm').onclick=()=>{exposure[0]=28;applyClimate()}
el('douse').onclick=()=>{
 clearTimeout(closing)
 exposure[2]=0;exposure[1]=exposure[1]?0:.59;applyClimate()
 if(exposure[1])closing=setTimeout(()=>{exposure[1]=0;applyClimate()},1150)
}
el('relight').onclick=()=>{exposure[1]=0;exposure[2]=exposure[2]?0:696000;applyClimate()}
el('macro').onclick=()=>key('KeyM')
el('spectral').onclick=()=>{optics=!optics;applyClimate()}
el('lampPower').onclick=()=>{exposure[2]=exposure[2]?0:1;applyClimate()}
el('corrode').onclick=()=>{exposure[3]=exposure[3]?0:1;weather('dynamic');applyClimate()}
el('force').oninput=e=>{pressure=+e.target.value;applyClimate()}
el('overload').onclick=()=>{pressure=2000;applyClimate()}
el('soak').onclick=()=>{el('wet').value=+el('wet').value>=70?0:92;write({wetting:+el('wet').value/100});applyClimate()}
input.onchange=()=>{materialWood(input.value);generation++;applyClimate()}
function sampleFault(){
 if(specimenRoute()&&plate){
   if(plate.result){
     showPlate(plate.original)
     write(profilePorts(plate.result.best.profile,plate.original))
     change('a')
   }else{change('b');showPlate(plate.original)}
   activate('fault',true)
   el('solve').textContent=plate.result?'校正后':'AI 校正'
   return
 }
 const protectedCoat=el('fibre').value==='上漆胡桃木'
 write({correction:protectedCoat?[0,0,0,0]:defaults})
 activate('fault',!protectedCoat)
 el('solve').textContent=optimized?'校正后':'AI 校正'
 liveStats=protectedCoat?'按明确需求保留漆面':''
}
el('fault').onclick=sampleFault
el('solve').onclick=solveGloss
el('quality').onchange=e=>{
 quality=e.target.value
 activeQuality=quality==='economy'?.15:1;wl.opts({px:activeQuality===1?.83:2.0});write({fidelity:activeQuality})
}
el('fibre').addEventListener('change',()=>{
 if(trial===5&&!specimenRoute()){clearCalibration();el('fault').click()}
 if(trial===3&&Array.from(input.options).some(o=>o.value===el('fibre').value))input.value=el('fibre').value
})
function enter(){
 const hash=location.hash.slice(1)
 const scenario={winter:1,fire:2,load:3,lamp:4,ai:5}[hash]
 if(hash==='patina'||(!hash&&!manual)){setTrial(4);weather('flake')}
 else if(hash.startsWith('ai-')&&vCatalog.library.some(m=>m.id===hash.slice(3))){specimen.value=hash.slice(3);setTrial(5)}
 else if(scenario)setTrial(scenario)
 else if(hash==='boat')shot(9)
 else if(hash==='pine')shot(7)
 else if(!manual)shot(9)
 setInterval(report,140)
}
