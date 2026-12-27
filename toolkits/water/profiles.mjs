// Deterministic intent interpreter used unchanged in the offline page and CLI.
// Inputs are normalized art controls in percent. The fixed wavelength is ~3.83m.
export const fields=Object.freeze([
  {id:'wave',name:'涌浪',unit:'%',target:'主波波陡 · 两版共用',range:[0,100]},
  {id:'chop',name:'浪峰',unit:'%',target:'次级波斜率及前缘压缩',range:[0,100]},
  {id:'ripple',name:'细纹',unit:'%',target:'短波斜率',range:[0,100]},
  {id:'clarity',name:'清澈度',unit:'%',target:'透射时的吸收与散射',range:[0,100]},
  {id:'whitecaps',name:'白沫',unit:'%',target:'碎浪覆盖率及扰动泡沫增益',range:[0,100]}
]);
export const profiles=Object.freeze([
 {id:'inlet',name:'海湾',words:['微风','海湾','港湾','港口','inlet','harbor','harbour','breeze'],wave:34,chop:74,ripple:58,clarity:74,whitecaps:40},
 {id:'glass',name:'静水',words:['静水','平静','静谧','镜面','无风','湖面','calm','still','glass'],wave:5,chop:9,ripple:12,clarity:87,whitecaps:0},
 {id:'shoal',name:'浅滩',words:['浅滩','浅海','shoal','shallows','lagoon'],wave:19,chop:38,ripple:36,clarity:97,whitecaps:20},
 {id:'swell',name:'长涌',words:['大浪','起风','风浪','海浪','长涌','外海','大风','涌浪','rough','swell','windy','ocean'],wave:87,chop:94,ripple:83,clarity:79,whitecaps:84}
]);
const qualifiers=[
  [/清澈|清透|透明|clear/i,'clarity',96], [/浑浊|浑水|murky|turbid/i,'clarity',13],
  [/碎浪|白浪|白头|foamy/i,'whitecaps',95], [/没有白沫|无白沫|不要白沫|no foam/i,'whitecaps',0],
  [/多些细纹|细密|ripples/i,'ripple',88], [/少些细纹|光滑|smooth/i,'ripple',15],
  [/尖锐|陡峭|sharp/i,'chop',97], [/柔和|圆缓|soft/i,'chop',23]
];
export function resolveWater(intent='inlet',values={}){
  if(typeof intent!=='string'||!values||typeof values!=='object'||Array.isArray(values)) throw TypeError('请给出水况名称和参数对象');
  const phrase=intent.trim().toLowerCase();
  const found=profiles.filter(p=>p.words.some(s=>phrase.includes(s)));
  const mods=qualifiers.filter(([rx])=>rx.test(phrase));
  if(!found.length&&!mods.length)throw RangeError('可用水况为海湾、静水、浅滩、长涌');
  if(found.length>1)throw RangeError('水况重复，请只选一种基础水况');
  const base=found[0]??profiles[0];
  const v=Object.fromEntries(fields.map(f=>[f.id,base[f.id]]));
  for (const [,key,num] of mods)v[key]=num;
  for (const [key,value] of Object.entries(values)){
    if(!Object.hasOwn(v,key))throw RangeError('未知参数 '+key);
    if(!Number.isFinite(value)||value<0||value>100)throw RangeError(key+' 需要 0 到 100 的数字');
    v[key]=value;
  }
  const wave=v.wave*0.0015;
  const primaryHeight=2*wave*9.81/(2*Math.PI*0.63848)**2;
  return {id:base.id,name:base.name,values:v,ports:{wave,optics:[v.chop/100,v.ripple/100,v.clarity/100,v.whitecaps/100]},
    primaryHeightCm:Math.round(primaryHeight*1000)/10,
    warnings:v.wave<10&&v.chop>65?['短波较强，水面不会像镜面一样平静。']:[]};
}

// These descriptors are the shared authoring contract for the editor and agents.
// The browser applies a validated patch atomically to the WorldLang input ports.
export const properties=Object.freeze({
  density:{name:'水密度',unit:'kg/m³',min:950,max:1100,default:1000},
  drag:{name:'水阻',unit:'×',min:.3,max:2.4,default:1},
  currentX:{name:'横流',unit:'m/s',min:-.45,max:.45,default:0},
  currentZ:{name:'纵流',unit:'m/s',min:-.45,max:.45,default:0},
  cargo:{name:'载荷',unit:'kg',min:0,max:150,default:0},
  releaseHeight:{name:'投放高度',unit:'m',min:.5,max:2.8,default:1.35},
  shove:{name:'推船冲量',unit:'N·s',min:80,max:330,default:235},
  materialDensity:{name:'物体密度',unit:'kg/m³',min:140,max:3600,default:0,automatic:0},
  tiling:{name:'短波频率',unit:'×',min:.5,max:1.2,default:.78},
  supersample:{name:'四点采样',default:true},
  x:{name:'投放 X',unit:'m',min:-6.9,max:.15,default:-1.73},
  z:{name:'投放 Z',unit:'m',min:-4.4,max:4.91,default:2.57},
  tool:{name:'点击水面',options:['拨水','浮标','木箱','石块'],default:0}
});
export const actions=Object.freeze([
  {id:'push',name:'推船',code:'KeyP'},
  {id:'buoy',name:'浮标',code:'KeyJ',density:245},
  {id:'crate',name:'木箱',code:'KeyK',density:540},
  {id:'stone',name:'石块',code:'KeyL',density:2620},
  {id:'load',name:'装载',cargo:140},
  {id:'unload',name:'卸货',cargo:0},
  {id:'reset',name:'复位',cargo:0,code:'KeyX'}
]);
export function resolvePhysics(patch={},previous={}){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw TypeError('物理参数须为对象');
  const values=Object.fromEntries(Object.entries(properties).map(([key,p])=>[key,p.default]));
  for(const [key,v] of Object.entries({...previous,...patch})){
    if(!Object.hasOwn(properties,key))throw RangeError('未知参数 '+key);
    const p=properties[key];
    if(p.options){
      if(!Number.isInteger(v)||!p.options[v])throw RangeError('请选择拨水、浮标、木箱或石块');
    }else if(typeof p.default==='boolean'){
      if(typeof v!=='boolean')throw TypeError(p.name+' 需要布尔值');
    }else if(!Number.isFinite(v)||(v!==p.automatic&&(v<p.min||v>p.max))){
      throw RangeError(p.name+' 需要 '+p.min+' 到 '+p.max+' '+p.unit);
    }
    values[key]=v;
  }
  const {density,drag,currentX,currentZ,cargo,releaseHeight,materialDensity,shove,x,z,tool,tiling,supersample}=values;
  return {values,ports:{liquid:[density,drag,currentX,currentZ],sampling:[tiling,Number(supersample)],cargo,releaseHeight,materialDensity,shove,placement:[x,z],tool}};
}
export function planAction(intent,patch={},previous={}){
  if(typeof intent!=='string')throw TypeError('请给出操作名称');
  const phrase=intent.trim().toLowerCase();
  const load=/^(?:装载|加货|load)\s*(\d+(?:\.\d+)?)\s*(?:公斤|千克|kg)?$/.exec(phrase);
  const op=actions.find(a=>a.id===phrase||a.name===phrase||
    (a.density&&['投放','投下','丢入','扔入','drop '].some(t=>phrase===t+a.name||phrase===t+a.id))||
    (load&&a.id==='load'));
  if(!op)throw RangeError('支持推船、投放浮标、木箱、石块、装载 120 公斤、卸货、复位');
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw TypeError('物理参数须为对象');
  const cargo=load?Number(load[1]):op.cargo;
  const value=resolvePhysics(patch,previous);
  const physics=cargo===undefined||(op.id==='load'&&Object.hasOwn(patch,'cargo'))?value:resolvePhysics({cargo},value.values);
  const density=physics.values.materialDensity||op.density;
  return {...op,physics,...(cargo===undefined?{}:{cargo:physics.values.cargo}),...(op.density?{density,prediction:density<physics.values.density?'float':density===physics.values.density?'neutral':'sink'}:{})};
}

// Each entry is resolved against the result of the preceding one before playback.
// Times are relative to the first simulation tick, unaffected by rendering speed.
export function planSequence(steps,initial={}){
  if(!Array.isArray(steps)||!steps.length)throw TypeError('请给出操作序列');
  let last=-1,values=initial;
  return steps.map(step=>{
    if(!step||Object.keys(step).some(k=>!['at','act','params'].includes(k)))throw RangeError('需要 at、act 和可选的 params');
    const tick=Math.round(step.at*60);
    if(!Number.isFinite(step.at)||step.at<0||!Number.isSafeInteger(tick)||tick<=last)throw RangeError('操作须按时间顺序排列，每步至少间隔一个模拟帧');
    last=tick;
    const op=planAction(step.act,step.params,values);
    values=op.physics.values;
    return {tick,op};
  });
}
export const demonstration=[
 {at:0,act:'reset',params:{materialDensity:0,shove:235,tool:0,releaseHeight:1.35}},
 {at:.35,act:'push'},
 {at:1.6,act:'load',params:{cargo:140}},
 {at:2.9,act:'buoy',params:{x:-1.81,z:3.08}},
 {at:4.65,act:'crate',params:{x:-2.08,z:1.83}},
 {at:6.35,act:'stone',params:{x:-2.65,z:2.73,releaseHeight:2.5}},
 {at:8.25,act:'unload',params:{releaseHeight:1.35,x:-1.73,z:2.57}}
];
