// Inlined directly after the shared, offline matter resolver.
const $=q=>document.querySelector(q), id=q=>document.getElementById(q)
const all=q=>[...document.querySelectorAll(q)]
const btn=(b,v)=>b.setAttribute('aria-pressed',String(v))
const io=x=>window.wl.io.write(x)
const packInput=(tag,p)=>Object.fromEntries(Object.entries(pack(p)).map(([k,v])=>[tag+k,v]))
const labels={compression:'压力倍数',color:'底色',rough:'粗糙度',metal:'金属度',ior:'折射率',coat:'清漆',coatRough:'漆面粗糙',anisotropy:'各向异性',sheen:'绒光',scatter:'散射',emit:'自发光',scale:'纹理尺度',angle:'纹理方向',wet:'吸水',film:'水膜',wear:'风化',oxideAmount:'氧化',dirt:'积尘',scratch:'划痕',thickness:'厚度',density:'密度',friction:'摩擦',bounce:'回弹',drag:'阻尼',porosity:'孔隙率',ratio:'混合比例'}
const patternsCN=['均质','轧制纹理','颗粒','脉络','层理','平滑成型','弹性体','顺纹','年轮','纵向裂隙','薄壁组织','粒面','纤维','交织','透明','晶状','流动表面']
let recipe,main,phrase,changes,secondary=resolveMatter('Pi').profile,ratio=0,revision=0,drop=0,reset=0
let heating=0,compression=0,responseReset=0,experiment=false
let rain=false,aging=false,follow=true,raw=false,light=0
let custom={density:750,friction:.5,bounce:.35,drag:.1}
const hint=(msg='')=>{id('message').textContent=msg;id('message').hidden=!msg}
const pct=x=>Math.round(x*100)+'%'
function sync(){
 const picked=raw?resolveMatter(main.id).profile:main
 io({...packInput('a',picked),...packInput('b',secondary),isMedium:main.medium,revision,ratio:raw?0:ratio,follow,custom:Object.values(custom),rain:rain?1:0,rate:aging?4:0,original:raw})
 const law=main.response
 const can=!raw&&ratio===0
 for(const k of ['distort','repair','revertLook']){
   id(k).disabled=!can||(k==='revertLook'&&!checkpoint)
   id(k).title=can?'':'请退出原材对比，并把混合比例调为零'
 }
 if(!can)heating=0
 io({heatLaw:law.heat,loadLaw:law.load,fireLaw:law.fire,opticLaw:law.optics,initial:['Ic','Snw'].includes(main.id)?-10:18,responseReset,experiment,compression,heating})
 for(const [name,value] of [['hot',1],['hold',0],['cool',-1]]){
   btn(id(name),heating===value)
   id(name).disabled=!can
 }
 id('testNote').textContent=can?'选择加热、保温或冷却。图形按状态近似变形。':'请退出原材对比，并把混合比例调至零。'
 const element=document.createElement('span')
 element.textContent=main.id
 const label=raw?'原材':main.name+(ratio>0?' × '+secondary.name:'')
 id('title').replaceChildren(element,label)
 id('subtitle').textContent=main.group+'　/　'+patternsCN[main.kind]+'　/　'+(main.medium?'透射':'表面')
 id('trace').textContent=Object.entries(recipe.trace).map(([k,v])=>labels[k]+' ← '+(v==='explicit'?'显式参数':v)+'  '+(typeof main[k]==='number'?Number(main[k].toFixed(4)):main[k])).join('\n')||'采用 '+main.id+' 基材默认值'
 id('code').textContent=code(false)
 id('source').textContent=phrase+'  →  '+main.id+'  '+main.name+' · '+main.structure
 id('hex').textContent=main.color.toUpperCase()
 for(const e of all('.warning'))e.textContent=recipe.warnings.join(' ')
 for(const b of all('[data-physics]'))btn(b,Number(b.dataset.physics)===Number(follow))
 for(const [key,val] of Object.entries({baseline:raw,rainfall:rain,aging}))btn(id(key),val)
 id('customFields').hidden=follow
 id('baseline').lastChild.textContent=raw?'返回编辑':'原材'
}
function code(freeze){
 let a=freeze&&raw?resolveMatter(main.id).profile:{...main},b={...secondary}
 if(freeze&&!raw){
   const out=wl.io.read()
   for(const [v,h] of [[a,out.moisture],[b,out.secondState]]){
     ;[v.wet,v.film,v.oxideAmount,v.wear]=h
   }
 }
 if(!ratio||(freeze&&raw))return declaration(a)
 return ['use mat from "std/matter"',declaration(a,'LayerOne'),declaration(b,'LayerTwo'),'material Finish {','  surface(f){','    let a=mat.shade(f,LayerOne_spec)','    let b=mat.shade(f,LayerTwo_spec)','    return mat.blendLayers(a,b,'+ratio.toFixed(4)+')','  }','}'].join('\n')
}
function change(k,v){
 resetVision()
 raw=false
 if(k==='ratio')ratio=v
 else{
   try{const result=resolveMatter(phrase,{...changes,[k]:v});recipe=result;main=recipe.profile;changes[k]=v;hint()}
   catch(err){hint(err.message);return false}
 }
 sync();return true
}
function slider(target,k,value,callback,range=limits[k]??[0,1]){
 const label=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output')
 label.className='slider'
 const title=document.createElement('span')
 title.textContent=labels[k];label.append(title,input,out)
 input.type='range';input.id=(target==='customFields'?'phys-':'s-')+k
 const [lo,hi]=range
 input.min=lo;input.max=hi
 input.step=k==='scale'||k==='thickness'?.0001:hi>100?1:.001
 input.value=value
 const show=()=>{
   const x=Number(input.value)
   input.style.setProperty('--progress',pct((x-lo)/(hi-lo)))
   out.textContent=k==='scale'||k==='thickness'?Number((x*1000).toFixed(1))+'㎜':k==='angle'?Math.round(x)+'°':hi>100?Math.round(x):k==='ratio'?pct(x):x.toFixed(2)
 }
 show()
 input.oninput=()=>{if(callback(k,+input.value)===false)input.value=main[k];show()}
 id(target).append(label)
}
function resetTest(){
 heating=0;compression=0;responseReset++;experiment=!id('thermal').hidden
 id('compressCtrl').replaceChildren()
 slider('compressCtrl','compression',compression,(_,x)=>{compression=x;sync()},[0,2])
}
function controls(){
 const is=main.medium,metal=!!intent.metal
 id('tint').value=main.color
 id('mixSection').hidden=is
 id('rainfall').hidden=is
 id('baseLabel').textContent=main.name+' · '+(is?'透射介质':'基材')
 const sets={
   appearance:is?['rough','ior','thickness','scatter']:['rough',metal?'anisotropy':'ior','coat','scale'],
   moreOpt:is?['scale']:['angle',metal?'ior':'anisotropy','coatRough','sheen','scatter','emit','porosity'],
   statusFields:is?['wear','dirt','scratch']:[...(metal?['oxideAmount']:['wet']),'film','wear','dirt','scratch']
 }
 for(const [slot,keys] of Object.entries(sets)){
   id(slot).replaceChildren()
   for(const k of keys)slider(slot,k,main[k],change,k==='scale'?[.0001,Math.max(.12,main.scale)]:k==='thickness'?[.0001,Math.max(.3,main.thickness)]:limits[k])
 }
 id('mix').value=secondary.id
 id('mixField').replaceChildren()
 slider('mixField','ratio',ratio,change)
 id('customFields').replaceChildren()
 for(const [k,x] of Object.entries(custom))slider('customFields',k,x,(key,value)=>{custom[key]=value;sync()},k==='density'?[1,22000]:limits[k])
}
function closeMobile(){for(const e of all('#lab aside'))e.classList.remove('open')}
function choose(text,overrides={}){
 let result
 try{result=resolveMatter(text,overrides)}catch(e){hint(e.message);return}
 hint();recipe=result;main=recipe.profile
 intent={...main};resetVision()
 phrase=text;changes=overrides;ratio=0;rain=aging=raw=false
 revision++
 id('phrase').value=text===main.id?main.name:text
 for(const b of all('[data-id]'))btn(b,b.dataset.id===main.id)
 secondary=resolveMatter(main.id==='Pi'?'Cu':'Pi').profile
 resetTest();controls();sync();closeMobile()
}
function table(){
 for(const g of groups){
   const group=document.createElement('div')
   group.className='family'
   const label=document.createElement('p'),row=document.createElement('div')
   label.textContent=g;row.className='cells';group.append(label,row)
   for(const m of library.filter(x=>x.group===g)){
     const b=document.createElement('button'),sym=document.createElement('b')
     b.dataset.id=m.id;b.title=m.name+' · '+m.structure
     sym.textContent=m.id;b.append(sym,m.name);b.style.setProperty('--chip',m.color)
     b.onclick=()=>choose(m.id)
     row.append(b)
     if(!m.medium)id('mix').add(new Option(m.name+' · '+m.id,m.id))
   }
   id('families').append(group)
 }
}
function tab(key){
 for(const b of all('[data-tab]')){
  const yes=b.dataset.tab===key
  id(b.dataset.tab).hidden=!yes;btn(b,yes)
 }
 if(key==='thermal')experiment=true
 else heating=0
 sync()
 id('edit').scrollTop=0
}
function lines(target,data){
 id(target).replaceChildren()
 for(const [name,value] of Object.entries(data)){
   const line=document.createElement('div'),v=document.createElement('small')
   v.textContent=value;line.className='line';line.append(name,v);id(target).append(line)
 }
}
function stats(){
 const {moisture:h,properties:v,mass,height,offset,impacts}=wl.io.read()
 id('sim').textContent=raw?'原始基材':(rain?'降雨中  ':'')+(aging?'老化中  ':'')+(ratio&&!raw?pct(ratio)+' '+secondary.id:'')
 id('weather').textContent=(main.medium?'':(main.metal?'氧化 '+pct(h[2]):'吸水 '+pct(h[0]))+'　水膜 '+pct(h[1])+'　')+'风化 '+pct(h[3])
 if(!id('thermal').hidden){
   const {conditions:c,integrity:i}=wl.io.read(),l=main.response
   lines('inspection',{'温度':c[0].toFixed(1)+' °C','液相':l.heat[3]?pct(c[1]):'不参与熔化','燃料消耗':l.fire[1]?pct(c[2]):'不参与燃烧','压强':i[0].toFixed(2)+' MPa','压溃损伤':pct(c[3])})
   lines('parameters',{'比热容':l.heat[0]+' J/(kg·K)','导热系数':l.heat[1]+' W/(m·K)','相变温度':l.heat[3]?l.heat[2]+' °C':'—','抗压强度':l.load[2]+' MPa','弹性模量':l.load[0]+' MPa'})
 }
 if(!id('physics').hidden){
  lines('bulk',{'密度':Math.round(v[0])+' kg/m³','摩擦系数':v[1].toFixed(3),'恢复系数':v[2].toFixed(3),'阻尼':v[3].toFixed(3)+' s⁻¹','质量':mass.toFixed(3)+' kg'})
  lines('motion',{'离地高度':(100*height).toFixed(1)+' cm','水平位置':(100*offset).toFixed(1)+' cm','碰撞次数':impacts})
 }
}
async function bootAtlas(){
 while(!window.wl?.ready)await new Promise(r=>setTimeout(r,55))
 document.title='物质图谱 · Unori Matter'
 table();attachVision()
 for(const b of all('[data-open]'))b.onclick=()=>{const e=id(b.dataset.open),opened=e.classList.contains('open');closeMobile();if(!opened)e.classList.add('open')}
 id('gpu').addEventListener('pointerdown',closeMobile)
 for(const b of all('[data-tab]'))b.onclick=()=>{tab(b.dataset.tab);stats()}
 for(const b of all('[data-physics]'))b.onclick=()=>{follow=b.dataset.physics==='1';sync()}
 id('ask').onsubmit=e=>{e.preventDefault();choose(id('phrase').value.trim())}
 id('phrase').oninput=()=>hint()
 id('clear').onclick=()=>choose(main.id)
 id('tint').oninput=e=>change('color',e.target.value)
 id('mix').onchange=e=>{secondary=resolveMatter(e.target.value).profile;raw=false;revision++;sync()}
 id('baseline').onclick=()=>{raw=!raw;sync()}
 for(const [name,value] of [['hot',1],['hold',0],['cool',-1]])id(name).onclick=()=>{heating=value;sync()}
 id('clearResponse').onclick=()=>{resetTest();sync()}
 id('drop').onclick=()=>io({impact:++drop})
 id('spin').onclick=e=>{const v=e.currentTarget.getAttribute('aria-pressed')!=='true';btn(e.currentTarget,v);io({rotating:v})}
 id('center').onclick=()=>{light=0;io({resetView:++reset,lightingAngle:0,rotating:false});btn(id('spin'),false);sync()}
 id('light').onclick=()=>{light=(light+1)%4;io({lightingAngle:[0,1.55,-2.6,-.97][light]})}
 id('rainfall').onclick=()=>{rain=!rain;raw=false;sync()}
 id('aging').onclick=()=>{aging=!aging;raw=false;sync()}
 id('dry').onclick=()=>{rain=aging=raw=false;revision++;sync()}
 let url
 id('export').onclick=()=>{
   const source=code(true)
   id('result').textContent=source;id('copy').textContent='复制代码'
   if(url)URL.revokeObjectURL(url)
   url=URL.createObjectURL(new Blob([source+'\n'],{type:'text/plain;charset=utf-8'}))
   id('download').href=url
   id('sheet').showModal()
 }
 id('close').onclick=()=>id('sheet').close()
 id('copy').onclick=async()=>{
   try{await navigator.clipboard.writeText(id('result').textContent);id('copy').textContent='已复制'}
   catch{window.getSelection().selectAllChildren(id('result'));id('copy').textContent='已选中，按复制键'}
 }
 const fit=()=>{
   const w=innerWidth,h=innerHeight,side=id('table').offsetWidth
   const space=w>955?w-2*side-12:w*.94
   io({zoom:Math.min(3.25,Math.max(1,.65*h/space))})
 }
 addEventListener('resize',fit);fit()
 const request=library.find(m=>m.id===location.hash.slice(1))
 if(request)choose(request.id)
 else choose('拉丝铜，氧化 44.5%，划痕 27%，风化 13%')
 id('lab').classList.add('live')
 setInterval(stats,160)
}
bootAtlas()
