// The CLI, compiler and offline inspector consume this same data. The values
// are tunable appearance / motion defaults, not engineering measurements.
// Form: code, Chinese, aliases, sRGB, roughness, density, pattern, period mm.
// Group: friction, restitution, linear damping, porosity, weathering response.
const families=[
['单质金属','metals',[.33,.36,.07,0,.45],[
['Fe','铁','铁材|铁质|iron','c3c1bc',.34,7870,1,1.2],
['Cu','铜','紫铜|红铜|copper','f5bd9b',.26,8960,1,1],
['Al','铝','铝材|aluminium|aluminum','edeef0',.3,2700,1,.8],
['Ag','银','白银|silver','fbfaf7',.16,10490,1,.6],
['Au','金','黄金|金箔|gold','ffdf8c',.22,19300,1,.65],
['Ti','钛','钛金属|titanium','c7c6c3',.36,4500,1,.87]]],
['合金','alloy',[.38,.36,.08,0,.36],[
['St','碳钢','钢|钢材|steel|carbon steel','bcc1c7',.28,7850,1,.95],
['Ss','不锈钢','stainless|stainless steel','ced3d8',.22,7980,1,.7],
['Br','黄铜','brass','edcb83',.29,8440,1,1.25],
['Bz','青铜','bronze','d69b65',.38,8750,1,1.7],
['Ci','铸铁','cast iron','737373',.62,7200,2,2.4],
['Ns','白铜','镍银|nickel silver','e1d8bc',.32,8650,1,.89]]],
['岩石','stone',[.62,.2,.13,.14,.16],[
['Gr','花岗岩','岩石|石材|granite|stone','817d76',.71,2700,2,7],
['Ma','大理石','云石|marble','e1ded4',.31,2730,3,63],
['Sl','板岩','页岩|slate','414951',.77,2780,4,9],
['Ba','玄武岩','basalt','3c3e40',.87,2980,2,4],
['Sa','砂岩','sandstone','bf986e',.85,2230,4,18],
['Ja','玉石','玉|翡翠|jade','6ea892',.26,3150,3,37,1.57,.52]]],
['颗粒与土','aggregate',[.72,.09,.24,.62,.23],[
['Sd','砂','沙|沙子|沙地|sand','cead78',.92,1580,2,2.2],
['So','壤土','泥土|土壤|soil|dirt','6c4930',.95,1310,2,10],
['Cl','黏土','粘土|陶土|clay','a06246',.87,1690,4,5],
['Co','混凝土','水泥|concrete','a5a195',.81,2350,2,5],
['As','沥青','柏油|asphalt','343539',.92,2250,2,8],
['Snw','积雪','雪|snow','e8eff2',.87,250,2,3,1.31,.45]]],
['烧结与涂层','ceramic',[.45,.29,.12,.11,.09],[
['Pc','瓷','白瓷|瓷器|陶瓷|porcelain|ceramic','e5e1d7',.23,2400,5,1.9,1.51,.18],
['Te','赤陶','陶器|terracotta','b45835',.79,2010,2,3],
['Bk','砖','砖瓦|红砖|brick','944531',.85,1910,2,7],
['En','搪瓷','enamel','3c7272',.19,2560,5,2],
['La','色漆','油漆|烤漆|lacquer|paint','a32821',.31,1200,5,1.6],
['Ph','荧光体','夜光|荧光粉|phosphor','ffab52',.5,3200,5,1.4,1.47,.16,2.1]]],
['聚合物','polymer',[.48,.4,.17,.025,.1],[
['Ab','ABS','硬塑料|塑料|plastic','cc6d34',.49,1060,5,1.3],
['Pe','聚乙烯','polyethylene','dcd8b8',.44,950,5,1.5,1.51,.28],
['Rb','橡胶','轮胎胶|rubber','24272a',.82,1090,6,2],
['Si','硅胶','silicone','8b9bb6',.52,1110,5,1.8,1.41,.32],
['Fo','泡沫','海绵|foam','cdc6a9',.93,70,2,5],
['Rs','树脂','resin','b65c28',.28,1160,5,2,1.51,.37]]],
['木质纤维','wood',[.49,.28,.15,.46,.36],[
['Lf','木纤维','木|木头|原木|木材|木纹|纵向木纤维|wood|timber','a16e43',.77,610,7,58],
['Pi','松木','松材|pine','c89358',.74,520,7,66],
['Ok','橡木','栎木|oak','a57241',.78,720,7,41],
['Wa','胡桃木','黑胡桃|核桃木|walnut','754934',.72,650,7,34],
['Ec','端木','横切木纤维|横切|年轮|木材端面|end grain','ba8251',.84,610,8,45],
['Bm','竹材','竹子|竹|bamboo','b29a55',.57,700,7,17]]],
['有机组织','organic',[.58,.21,.2,.48,.49],[
['Ck','木栓','树皮|粗皮|树干|bark|cork','704833',.91,300,9,26],
['Ct','叶肉','树叶|叶片|针叶|叶绿素|leaf|foliage|needle','4b792f',.66,860,10,22,1.39,.45],
['Le','皮革','牛皮|leather','8d4630',.58,900,11,4.5],
['Pa','纸','纸张|宣纸|paper','e3d8bd',.9,810,12,3,1.46,.18],
['Wx','蜡','蜂蜡|石蜡|wax','eece94',.44,940,5,3.1,1.44,.52],
['Bo','骨质','骨|bone','d8c49e',.61,1900,2,2.8,1.51,.15]]],
['纺织纤维','textile',[.65,.1,.42,.68,.42],[
['CtN','棉','棉布|织物|布料|cotton|fabric','b1bba4',.86,390,13,2],
['Ln','亚麻','麻布|麻|linen','b6a082',.88,460,13,3.1],
['Wo','羊毛','毛毡|wool','b1a09f',.93,220,12,5.4],
['Sk','丝绸','真丝|丝|silk','536d91',.37,340,13,.9],
['Ve','丝绒','天鹅绒|绒布|velvet','71243b',.78,410,12,2],
['Cf','碳纤维','碳纤|carbon fiber|carbon fibre','3c4045',.36,1550,13,4.2]]],
['透射介质','medium',[.29,.24,.12,0,.03],[
['Gl','玻璃','透明玻璃|glass','def6f1',.075,2500,14,3,1.52],
['Qr','石英','水晶|quartz','e6dcf6',.14,2650,14,9,1.54],
['Pm','亚克力','有机玻璃|acrylic','b3d4f3',.15,1180,14,4,1.49],
['Ic','冰','冰块|ice','bde9f8',.29,917,15,19,1.31,.26],
['W','水','水膜|液态水|water','a4d3de',.085,1000,16,67,1.333],
['Oil','油','油膜|oil','d5954a',.12,890,16,86,1.47]]]
];
export const groups=families.map(x=>x[0]);
const effects={Au:0,Ag:.22,Ss:.06,Al:.11,Ti:.045,Cu:.6,Br:.48,Bz:.56,Gl:0,W:0,Oil:0};
const physics={Rb:[.88,.76,.27,.01],Si:[.7,.54,.23,.01],Fo:[.75,.26,.56,.77],Ck:[.6,.32,.26,.15],Le:[.53,.29,.19,.28],Wx:[.29,.09,.15,.02],Bo:[.37,.24,.15,.05],Ic:[.06,.18,.09,0],W:[0,0,.8,0],Oil:[0,0,.95,0],Cf:[.39,.32,.06,.02],Ja:[.41,.24,.12,.025],Te:[.51,.19,.18,.56],Bk:[.61,.15,.16,.5]};
const patterns=['plain','milled','granular','veined','stratified','molded','rubber','wood','endGrain','fissured','leaf','pebbled','fibrous','woven','transparent','frozen','liquid'];
export const library=families.flatMap(([group,family,prop,items],i)=>items.map(([id,name,aliases,hex,rough,density,kind,period,ior=1.48,scatter=0,emit=0])=>{
 const [friction,bounce,drag,porosity]=physics[id]??prop;
 const metal=i<2?1:0,medium=kind>=14;
 ior=({Gl:1.5168,Lf:1.46,Ec:1.45,Ck:1.41,W:1.33333})[id]??ior;
 const oxide=metal&&['Cu','Br','Bz','Ns'].includes(id)?'#387d68':metal&&['Fe','Ci','St'].includes(id)?'#a24d25':'#aca79c';
 const [coat,anisotropy,sheen]=({Pc:[.61,0,0],En:[.74,0,0],La:[.66,0,0],Sk:[0,.69,.68],Ve:[0,.18,1],Cf:[.53,.5,0]})[id]??[0,kind===7?-.22:kind===13?.26:0,kind===13||kind===12?.42:0];
 return {id,name,aliases:aliases.split('|'),family,group,structure:patterns[kind],kind,medium,color:'#'+hex,rough,metal,ior,coat,anisotropy,sheen,scatter,emit,scale:period/1000,oxide,density,friction,bounce,drag,porosity,reactivity:effects[id]??prop[4]};
}));
export const limits={rough:[.06,1],metal:[0,1],ior:[1,2.8],coat:[0,1],coatRough:[.06,1],anisotropy:[-.98,.98],sheen:[0,1],scatter:[0,1],emit:[0,12],scale:[.0001,10],wet:[0,1],film:[0,1],wear:[0,1],oxideAmount:[0,1],dirt:[0,1],scratch:[0,1],density:[.01,30000],friction:[0,2],bounce:[0,1],drag:[0,12],porosity:[0,1],thickness:[.0001,1],angle:[-360,360]};
export const units={scale:'m',thickness:'m',density:'kg/m³',drag:'1/s',angle:'deg',rough:'perceptual',color:'sRGB',friction:'dimensionless',bounce:'dimensionless',wet:'absorbed fraction',film:'surface coverage'};
export const states=['wet','film','wear','oxideAmount','dirt','scratch'];
export function searchMatter(text=''){
 const s=String(text).trim().toLowerCase();
 const exact=library.filter(m=>[m.id,m.name,...m.aliases].some(v=>v.toLowerCase()===s));
 if(s&&exact.length)return exact;
 return library.filter(m=>[m.id,m.group,m.family,m.structure,m.name,...m.aliases].some(v=>v.toLowerCase().includes(s)));
}
const mods=[
 ['拉丝|brushed',{anisotropy:-.83,rough:.29}],['抛光|镜面|polished',{rough:.115}],
 ['磨砂|frosted',{rough:.55}],['哑光|亚光|matte',{rough:.83,coat:0}],
 ['上漆|清漆|varnished|lacquered',{coat:.81,coatRough:.19}],
 ['潮湿|湿润|湿|吸水|含水|damp',{wet:.67}],['积水|覆水|淋湿|雨后|wet',{wet:.89,film:.72}],['水膜|water film',{film:.72}],
 ['氧化|铜绿|生锈|锈|rusted|oxidized|patina',{oxideAmount:.74}],['腐蚀|锈蚀|corroded',{oxideAmount:.83,wear:.54,scratch:.28}],
 ['老化|风化|weathered|aged',{wear:.77,dirt:.27,rough:.86}],
 ['磨损|磨旧|worn',{wear:.64,scratch:.42}],
 ['划痕|划伤|scratched',{scratch:.83}],['积尘|尘土|污渍|dirty|dusty',{dirt:.6}],
 ['自发光|发光|emissive',{emit:2.3}],['半透明|透光|translucent',{scatter:.56}],
 ['裸露|未上漆|无漆|未涂装|原色|bare|uncoated',{coat:0}],['干燥|干|dry',{wet:0,film:0}]
];
function namesFor(m){return [m.id,m.name,...m.aliases]}
const escaped=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const terms=library.flatMap(m=>namesFor(m).map(v=>({m,v:v.toLowerCase()}))).sort((a,b)=>b.v.length-a.v.length);
function identify(s){
 const exact=library.find(m=>namesFor(m).some(n=>n.toLowerCase()===s));
 if(exact)return [exact];
 const found=[];
 // Modifiers such as "生锈" and "水膜" describe a layer on the base.
 let rest=s.replace(/water film|含水率|吸水率|吸水|含水|积水|覆水|水滴|无水膜/g,' ').replace(/#[a-f0-9]{6}/g,' ').replace(/(水膜|油膜|金属度|金属|拉丝|未上漆|上漆|积尘|铜绿|无漆|干燥|风化|氧化|淋湿|粗糙度|半透明|发光|磨砂|自发光)/g,' ');
 for(const {m,v} of terms){
   if(!rest.includes(v))continue;
   const re=/^[a-z]/.test(v)?new RegExp('\\b'+escaped(v)+'\\b','g'):new RegExp(escaped(v),'g');
   if(!re.test(rest))continue;
   rest=rest.replace(re,' ');
   if(!found.includes(m))found.push(m);
 }
 return found;
}
const termsWithUnits=[
 ['粗糙度|粗糙|roughness|rough','rough'],['金属度|金属感|metallic','metal'],
 ['折射率|ior','ior'],['清漆覆盖率|清漆|coat','coat'],
 ['水膜覆盖率|水膜|film','film'],['含水率|吸水率|吸水|湿度|湿润度|wet','wet'],
 ['划痕|scratch','scratch'],['风化程度|风化|wear','wear'],['氧化程度|氧化|oxidation','oxideAmount'],
 ['纹理尺度|纹理间距|scale','scale'],['厚度|thickness','thickness'],['旋转|角度|angle','angle'],
 ['密度|density','density'],['摩擦系数|friction','friction'],['回弹|bounce','bounce']
];
function quantities(text){
 const values=[];
 let rest=text;
 for(const [name,key] of termsWithUnits){
   const re=new RegExp('(?:'+name+')\\s*(?:[=:：]|为)?\\s*(-?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+))\\s*(kg/m³|kg/m3|mm|cm|m|毫米|厘米|米|度|°|deg|%|％)?','gi');
   rest=rest.replace(re,(match,num,unit)=>{
     const u=unit??'';
     const allow=key==='scale'||key==='thickness'?['mm','cm','m','毫米','厘米','米']:key==='angle'?['deg','°','度']:key==='density'?['kg/m³','kg/m3']:key==='ior'?[]:['%','％'];
     if(u&&!allow.includes(u))throw Error(key+' 不能用 '+u+' 作为单位');
     const scale=['mm','毫米'].includes(u)?.001:['cm','厘米','%','％'].includes(u)?.01:1;
     const v=Number(num)*scale, [lo,hi]=limits[key];
     if(!Number.isFinite(v)||v<lo||v>hi)throw Error(key+' 应在 '+lo+' 至 '+hi+' 之间');
     values.push([key,v,match.trim()]);return ' ';
   });
 }
 return {values,rest};
}
const canonical={clearcoat:'coat',moisture:'wet',coverage:'film',roughness:'rough',oxidation:'oxideAmount',restitution:'bounce',metallic:'metal'};
export function resolveMatter(intent,explicit={}){
 if(typeof intent!=='string'||!intent.trim())throw Error('请指定基材，如松木、铜、玻璃。');
 const s=intent.toLowerCase().trim(), amounts=quantities(s), candidates=identify(amounts.rest.trim());
 if(!candidates.length)throw Error('没有识别出基材。请使用材质名称或代号，例如木材、铜、玻璃。');
 if(candidates.length>1)throw Error('存在多个基材 '+candidates.map(m=>m.name).join('、')+'。请分别声明并设置混合比例。');
 const m=candidates[0],warn=[],trace={};
 const p={...m,coatRough:.22,wet:0,film:0,wear:0,oxideAmount:0,dirt:0,scratch:0,angle:0,thickness:.042};
 const set=(k,v,cause)=>{if(trace[k]&&v!==p[k]&&cause!=='explicit')warn.push(k+' 的多个描述相互覆盖，以 '+cause+' 为准。');p[k]=v;trace[k]=cause};
 const baseName=namesFor(m).find(n=>n.toLowerCase()===s);
 let q=baseName?'':amounts.rest.replace(/不锈钢|树干/g,' ').replace(/unvarnished|unlacquered/g,'bare').replace(/unpolished/g,'matte').replace(/未上漆|没上漆|不上漆|无清漆/g,'无漆').replace(/不要反光|不反光|无光泽|低反光/g,'哑光').replace(/没有水膜|无水膜|不带水膜/g,'').replace(/未氧化|无氧化|无锈|未生锈/g,'');
 for(const [words,values] of mods){
   const match=q.match(new RegExp('(轻微|微微|稍微|重度|严重|slightly |heavily )?('+words+')'));
   if(!match)continue;
   for(const [k,v] of Object.entries(values)){
     const factor=!match[1]||!states.includes(k)?1:/重度|严重|heavily/.test(match[1])?1.3:.32;
     set(k,Math.min(1,v*factor),match[0]);
   }
 }
 if(/没有水膜|无水膜|不带水膜/.test(s))set('film',0,'无水膜');
 if(/未氧化|无氧化|无锈|未生锈/.test(s))set('oxideAmount',0,'无氧化');
 for(const [k,v,why] of amounts.values)set(k,v,why);
 const tint=s.match(/#[0-9a-f]{6}\b/);
 if(tint)set('color',tint[0],'sRGB');
 if(!explicit||Array.isArray(explicit)||typeof explicit!=='object')throw Error('参数应为对象。');
 const seen=new Set();
 for(const [prop,v] of Object.entries(explicit)){
   const key=Object.hasOwn(canonical,prop)?canonical[prop]:prop;
   if(seen.has(key))throw Error('参数重复 '+key);seen.add(key);
   if(key==='color'){if(typeof v!=='string'||!/^#[\da-f]{6}$/i.test(v))throw Error('color 需要 #RRGGBB');}
   else{
     if(!Object.hasOwn(limits,key))throw Error('未知参数 '+prop);
     const [lo,hi]=limits[key];
     if(!Number.isFinite(v)||v<lo||v>hi)throw Error(key+' 应在 '+lo+' 至 '+hi+' 之间');
   }
   set(key,v,'explicit');
 }
 if(!m.metal&&p.metal>0)warn.push('非金属基材含金属分量。请确认覆层或混合范围。');
 if(!m.metal&&p.oxideAmount>0)throw Error('氧化层需要金属基材。可使用风化或积尘。');
 if(!p.porosity&&p.wet>0)warn.push('该基材无吸水孔隙，表面湿润可指定水膜。');
 if(['Lf','Ok','Wa','Ck','Pi','Ec','Bm'].includes(m.id)){
  if(p.coat>.01&&!/上漆|清漆|varnish|lacquer/.test(s))warn.push('木质基材未声明上漆。潮湿请用 wet，表面水膜请用 film。');
  if(p.rough<.45)warn.push('基材接近抛光。确认木纤维是否需要连续高光。');
 }
 if(p.medium){
   const excluded=['metal','coat','film','anisotropy','sheen','emit','wet','oxideAmount','coatRough','porosity','angle'];
   for(const k of excluded)if(trace[k]!==undefined)throw Error('透射介质不支持参数 '+k+'，请改用粗糙度、厚度或散射。');
 }else if(trace.thickness)throw Error('thickness 仅用于透射介质。');
 if(m.metal&&/发霉|霉斑|霉菌/.test(s))warn.push('霉斑与金属氧化分开处理。要描述腐蚀产物，请给出铜绿或铁锈。');
 if(m.metal&&p.oxideAmount>.35&&p.film>0)warn.push('水膜可能产生局部高光，干燥粉状锈层按粗糙非金属处理。');
 if(p.oxideAmount&&m.reactivity===0)warn.push('该材料默认不发生氧化，当前为显式美术覆盖。');
 if(p.metal&&p.scatter)warn.push('金属分量不使用漫透射。');
 return {profile:p,trace,warnings:warn};
}
export function rgb(hex){
 return [1,3,5].map(i=>{const x=parseInt(hex.slice(i,i+2),16)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});
}
export function pack(p){
 return {base:[...rgb(p.color),p.kind],opt:[p.rough,p.metal,p.ior,p.scale],lobe:[p.anisotropy,p.sheen,p.scatter,p.emit],finish:[p.coat,p.coatRough,p.thickness,p.angle*Math.PI/180],oxide:[...rgb(p.oxide),p.reactivity],bulk:[p.density,p.friction,p.bounce,p.drag],damage:[p.wear,p.oxideAmount,p.dirt,p.scratch],liquid:[p.wet,p.film,p.porosity,({Cu:-1,Fe:-2,Ag:-3,Au:-4,Ti:-5,Al:-6})[p.id]??p.response.optics[0]]};
}
export function declaration(p,name='Finish'){
 if(!/^[A-Za-z_]\w*$/.test(name))throw Error('标识符无效');
 const init=resolveMatter(p.id).profile;
 const changes=[...Object.keys(limits),'color'].filter(k=>p[k]!==init[k]).map(k=>k+':'+(k==='color'?p[k]:p[k].toFixed(6).replace(/0+$/,'').replace(/\.$/,'')));
 return 'material '+name+' from "'+p.id+'"'+(changes.length?' with { '+changes.join(', ')+' }':'');
}

// Independent response defaults. The first four columns are heat capacity,
// conductivity, transition temperature and latent enthalpy. Zero latent
// enthalpy explicitly disables melting for decomposing or granular matter.
// The rest are E, bending strength, compressive strength, linear expansion,
// ignition onset, reaction rate, chemical heat, residual fraction, Abbe Vd.
const responseGroups={
 metals:[470,55,1510,260000,195000,340,290,12,0,0,0,0,0],
 alloy:[500,42,1425,250000,204000,410,310,13,0,0,0,0,0],
 stone:[800,2.5,1200,360000,48000,13,110,8,0,0,0,0,52],
 aggregate:[940,.54,0,0,300,1.2,8,10,0,0,0,0,47],
 ceramic:[860,1.43,1260,310000,54000,29,260,7,0,0,0,0,55],
 polymer:[1600,.22,168,112000,1740,43,46,85,355,.046,19000000,.14,40],
 wood:[1690,.15,0,0,10400,73,42,6,290,.074,16000000,.18,52],
 organic:[1880,.16,0,0,850,13,8,27,252,.079,14800000,.21,48],
 textile:[1380,.075,0,0,590,16,3,24,284,.094,15500000,.1,49],
 medium:[760,1.1,1390,340000,72000,49,950,9,0,0,0,0,64.17]
};
const speciesResponse={
 Fe:[449,80,1538,247000],Cu:[385,398,1085,205000,117000,216,161,17],Al:[902,237,660,397000,69000,132,111,23],
 Au:[129,315,1064,64000],Ag:[235,429,962,105000],Ti:[523,22,1668,295000],Ss:[500,16,1420,262000],
 Br:[380,111,927,186000],Bz:[390,59,950,193000],Ci:[467,51,1150,230000],
 Pi:[1700,.12,0,0,8900,58,35,5],Ok:[1740,.18,0,0,12400,98,52,6],Wa:[1660,.17,0,0,11200,87,49,5],
 Bm:[1540,.19,0,0,14200,122,64,4],Ec:[1690,.21,0,0,670,8,9,31],
 Ck:[1830,.055,0,0,33,2,1.2,33],Ct:[3150,.48,0,0,8,1,.9,35,235,.14,9200000,.09],
 Wx:[2200,.25,62,194000,200,4,3,120,240,.064,22000000,.05],
 Bo:[1300,.4,0,0,13800,110,132,11,0,0,0,0],
 Snw:[2100,.19,0,334000,32,.07,.15,50,0,0,0,0,57],
 Gl:[830,1.11,1130,340000,82000,50,960,7.1],Qr:[730,6.1,1710,145000,73000,47,1100,11,0,0,0,0,67],
 Pm:[1470,.19,154,92000,3000,104,114,70,345,.053,18500000,.03,57],
 W:[4180,.6,0,334000,9000,1.6,5,51,0,0,0,0,55.76],
 Ic:[2100,2.22,0,334000,9000,1.6,5,51,0,0,0,0,57],
 Oil:[1950,.15,-19,115000,10,.1,.1,140,285,.065,26000000,.03,38],
 Rb:[1850,.16,0,0,13,18,14,126],Si:[1600,.2,0,0,6,8,9,192],
 Fo:[1340,.032,124,90000,4,.42,.25,70],Pe:[2060,.44,129,183000,860,25,21,147],
 Cf:[820,5.6,0,0,97000,540,450,3,408,.03,7100000,.71],
 La:[1390,.21,0,0,1400,20,15,71,340,.054,13200000,.23],
 As:[920,.75,86,52000,2900,4,12,23,350,.016,3100000,.88]
};
export const lawUnits={heat:['J/(kg K)','W/(m K)','°C','J/kg'],load:['MPa','MPa','MPa','µm/(m K)'],fire:['°C','1/s','J/kg','fraction'],optics:['Abbe Vd','K/MPa','J/(kg K) solid','J/(kg K) liquid']};
export function responseFor(p){
 const r=responseGroups[p.family].slice(),species=speciesResponse[p.id]??[];
 r.splice(0,species.length,...species);
 const water=['W','Ic','Snw'].includes(p.id);
 return {heat:r.slice(0,4),load:r.slice(4,8),fire:r.slice(8,12),optics:[r[12],water?-.074:0,water?2100:r[0],water?4180:r[0]]};
}
for(const m of library)m.response=responseFor(m)
