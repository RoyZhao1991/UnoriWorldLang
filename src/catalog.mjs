// Compact discovery for authors. Read signatures from the same parser as
// wl build. This index is a CLI feature and adds nothing to the player.
import {readFileSync} from 'node:fs';
import {parse} from './parser.mjs';
import {parsedLibrary,declarationHead} from './library-api.mjs';
import {controls,mediumControls} from './surface.mjs';
import {SCENE} from './scene.mjs';
import {solarNodes} from './solar-disk.mjs';
import {Diags} from './diag.mjs';

const modules = {
  labels: ['labels','Constrain up to 16 labels along an axis · 标注避让 标签布局 空间约束','pure / view','examples/light-lab/main.wl'],
  bounds: ['bounds','Cull ray segments outside an enclosing ball · 运动包围球 线段求交 粗筛','pure / sky / compute','examples/equation-orbit/main.wl'],
  sphere: ['sphere','Indexed latitude-longitude sphere with shared seam and poles · 球面 网格 球体','mesh','trials/telemetry/stdlib.wl'],
  window: ['window','Typed circular history, age zero is newest · 定长历史 最近采样','tick / view','docs/LANGUAGE.md'],
  series: ['series','Typed history with explicit sampling cadence · 按调用次数采样','tick / view','docs/LANGUAGE.md'],
  window3: ['window3','Circular 3D sample window and nearest-point queries · 环形窗口 三维采样 最近点','tick / view','trials/telemetry/stdlib.wl'],
  contacts: ['contacts','Particle pair response and bounded contact forces · 外接数组 碰撞 接触力','pure / compute','tests/collision-wl-external.wl'],
  budget: ['budget','Time shares, pressure and recovery · 预算 分配 负载 滞回','pure / tick','acceptance/10/10.02.wl'],
  air: ['air','Optical depth, transmittance and scattering · 大气 消光 透射 散射','pure / surface','acceptance/07/07.07.wl'],
  meshfield: ['grid','Signed distance grids for closed triangle meshes · 网格 距离场 体素 拓扑','start / displace','acceptance/04/04.04-mesh.wl'],
  isosurface: ['iso','Extract isosurfaces and follow changes in topology · 等值面 网格 拓扑 空洞','pure / displace','acceptance/04/04.04-surface.wl'],
  pickmesh: ['pickmesh','Local rays, triangle intersections and exact instance picking · 拾取 三角形 逆变换 网格','pure / compute','acceptance/09/mesh-pick.wl'],
  selection: ['selection','Geometric hits, area selection and layer tests · 拾取 框选 穿透','pure / compute','acceptance/09/09.03.wl'],
  sampling: ['samples','mesh_triangles, sample_mesh, match_samples, wire and volume · 几何采样 轮廓 体积 匹配 点云','pure / compute / view','acceptance/04/04.05.wl'],
  lineage: ['lineage','Stable identities, split, merge, origin tracing and selection · 对象身份 合并 拆分 溯源 关系 焦点','start / tick / view','acceptance/05/05.07.wl'],
  spatialindex: ['spaceIndex','Dynamic multilevel index and exact sphere or frustum queries · 空间索引 移动 裁剪 范围查询','start / tick / view','acceptance/03/03.07.wl'],
  streaming: ['stream','reside, geometryBytes, geometryHostBytes, prediction and memory budgets · 分区 预取 资源驻留 空间调度','start / tick / view','acceptance/03/03.04.wl'],
  planet: ['planet','Floating origins, nested frames and level of detail · 大世界 浮动原点 跨尺度 精度 资源预算','pure / view','docs/SPATIAL.md'],
  change: ['change','Reversible C2 trajectories, local breakup and material transitions · 拆解 重组 转换 连续加速度','pure / compute / view','docs/SPATIAL.md'],
  rigcam: ['cam','Arc length, framing, lens and collision constraints · 摄像机 轨道 取景 自动避障 稳定 对焦','pure / view','examples/flux/main.wl'],
  layers: ['layers','Layered physical material and absorption · 分层材质 玻璃 透射','pure / surface','docs/CINEMA.md'],
  shading: ['shade','Pixel footprint filters, distance functions and curl · 像素覆盖 窗格 抗锯齿 距离场 着色器','pure / surface / compute','docs/SHADERS.md'],
  morph: ['morph','Guided particle transitions · 粒子 造型 速度 弹性 混合 形态转换','simulation / view','examples/launch/main.wl'],
  fermat: ['fermat','Optical path in a homogeneous layer. 自动求导得到横向光动量与切线，均匀正厚度介质的费马光程。','pure / tick / compute','examples/optical-route/main.wl'],
  contact: ['oriented','Oriented box relations and shared face polygons. 旋转实体、共面接触面积和法向。','pure / tick / compute','examples/thermal-history/main.wl'],
  solid: ['solid','Thermal capacity with a moving contact surface. 热容量、任意姿态接触、温度及低位补偿。','pure / tick / compute','examples/thermal-history/main.wl'],
  spatial: ['geometry','Exact box contact, separation, overlap and containment. 轴对齐长方体的接触面、边、点和包含关系。','pure / tick / compute','examples/heat-contact/main.wl'],
  thermal: ['thermal','Thermal cell and bath. 按几何、导热率、接触热阻和裸露面积生成稳态传热关系。','pure / tick / compute','examples/heat-contact/main.wl'],
  rules: ['priority','Property-level authority and composition. 局部覆盖、叠加、禁用和恢复自动规律。','pure / tick / compute','examples/letter-laws/main.wl'],
  transport: ['transfer','Scalar coefficients for network links. 均匀层、边界换热与近轴光程权重','pure / tick / compute','examples/heat-paths/main.wl'],
  optics: ['optic','Compute conductor reflectance, dielectric Fresnel and absorption. 折射率、金属、透射、吸收、清漆','pure / surface','examples/atelier/gt.wl'],
  light: ['field','Bake a diffuse light volume from static sources, walls and moving lights. 动态漫反射、间接光、色溢、体素、遮挡','world','examples/nightport/main.wl'],
  stock: ['stock','Mount ready parts or supply a custom finish. 现成零件、板材、灯条、立柱、支杆、屏幕、贴图 Panel texture','part / mesh / material','examples/nightport/main.wl'],
  parts: ['kit','Make open frames, shouldered hubs, curved beams and bent tubes. 边框、轮毂、弧梁、弯管、羽片、叶片 pinnae','mesh','examples/fixture/main.wl'],
  joint: ['joint','Check rigid fits, secondary datums and repeated spacing. 装配约束、公差、孔轴、间距','build only','examples/fixture/main.wl'],
  profile: ['p','Shape a profile or match endpoint derivatives. 轮廓、波形、曲率、曲面连续性','pure','examples/nightport/main.wl'],
  form: ['form','Build indexed sections, caps, sweeps and bevels. 截面、封口、放样、倒角、连续弧管、闭环 UV arcTube loopTube','mesh','examples/atelier/gt.wl'],
  space: ['space','Compose frames, attach anchors or draw axes. 坐标轴、挂点、变换','pure / HUD','examples/nightport/main.wl'],
  finish: ['finish','Shade wet ground, brush metal, place recesses and seams. 纹理方向、缠绕、叶脉、动态反射 axes winding leaf layer glaze 透光率 transmittance scene_reflection 材质、湿地、拉丝、纵深、接缝、水膜、接触阴影、多层涂层、斜纹编织、橡胶、颗粒铺面 film liquid ridges ridgeOffset reflection_box reflection_sphere 镜面 液膜 屏幕外反射 可见轮廓 Surface.height lacquer twill rubber pavement molded textile diffuseLayer 注塑颗粒、柔光织物、漫反射层','pure / surface','examples/nightport/main.wl'],
  motion: ['motion','Rigid bodies, angular momentum and continuous target guidance. 刚体、质量、惯性、力矩、文字轮廓、吸附、约束、释放','pure','examples/confluence/main.wl'],
  solve: ['solve','@equation · 自动求导、方程求解、二维多解搜索，函数名加 _eval、_solve 或 _search。', 'pure / tick / compute','examples/equation/main.wl'],
  polynomial: ['polynomial','Real roots 一元多项式实根，最高三次，低次退化、重根与未决。@equation 函数名加 _roots。','pure / tick / compute','tests/equation/roots.wl'],
  fold: ['fold','Invert a normalized cubic between its two critical values · 三次曲线 反函数 多解 重根。inverse(left,right) 输入到临界值的两段距离，保留近端局部偏移。','pure / tick / compute','examples/fold-inverse/main.wl'],
  route: ['path','Smooth path in XZ · 路线、赛道、轨道、沿线放置、跟拍和分道。segment(a,b,c,d,u) 从 b 到 c，pose 的局部负 Z 朝前，右偏为正。','pure / world / tick / view','examples/wake/course.wl'],
  volume: ['mist','Local volume and particle distribution · 局部体积雾、雾团、颗粒、粒子区域、浓度、盒、椭球。size 是全尺寸，density 每米，scale 团块米数，coverage 覆盖率，wind 米/秒，edge 羽化米数，mask 采样布点。','view / tick','docs/VOLUME.md'],
  spray: ['spray','Liquid sheets, drops, secondary spray and mist. Reentry, REBOUND, MIST, particle phase. 随滴、回落水雾、二次飞溅、液丝、破孔、水花、飞溅、液滴、雨滴、卷气、水膜、破裂、含气量、气泡','view','examples/inlet/main.wl'],
  film: ['film','Sparse 3D particle velocity exchange. 三维粒子、网格、动量交换、局部压缩。顺序 clear → scatter → project → delta。使用 basin.simulate 时已自动执行。','tick','lib/basin.wl'],
  flow: ['flow','Depth-integrated flux, surface gradients, conservative pressure pulses. 浅水、涟漪、流体、波传播、粒子','tick / surface','lib/basin.wl'],
  particles: ['particles','Packed particle streams with external acceleration and relative drag. 粒子、风、雨滴、火星、弹道','tick / view','examples/inlet/main.wl'],
  water: ['water','Subpixel wave normals, depth attenuation and crest transmission. 水体、水面、法线、浪尖透光、白沫与散射','surface','examples/water/main.wl'],
  wavefilter: ['filter','Short-wave packets and subpixel slope variance. 波包、像素足迹、斜率方差','surface / pure','lib/water.wl'],
  offshore: ['sea','Sea mesh, crest compression, sun path and foam history. 外海、海浪、泡沫、波峰挤压','mesh / displace / surface','examples/water/main.wl'],
  flotation: ['hull','Flared boat hull, mass, righting torque and mooring. 船体、浮力、排水量、系泊。配合 basin.floatHull 使用。','pure / tick / view','examples/water/main.wl'],
  basin: ['basin','Shallow water, moving surface and swept contacts. 液面、浅水、涟漪、落水、回落水雾 atomization、落水 land、回落事件 mistAt、速度耦合 coupling、网格、波传播、浮力、飞溅、水流、浸没、尾流、水下镜头、浑浊度、波频、刚体','tick / displace / surface','examples/inlet/main.wl'],
  plume: ['plume','Advect fuel, heat, velocity and density on a projected gas sheet. 烟雾、气体、火焰、燃料、热量','tick / surface','examples/inlet/main.wl'],
  waves: ['waves','Gravity waves and filtered slopes. Gerstner 波浪、分层法线、毛细波、波峰、波谷、水面、波纹、位移、透光','mesh / displace / surface','examples/optics/main.wl'],
  noise: ['n','Generate repeatable spatial variation. 噪声、纹理','pure','examples/courtyard/main.wl'],
  geometry: ['geometry','Cubic Bézier, tapered sweep and loft. 三次贝塞尔、曲线切向、变径圆管、椭圆截面放样','mesh / pure','examples/district/main.wl'],
  finishes: ['palette','Fifteen material samples, blended surfaces and physical response. 材料切换、半透明、皮革、玻璃、质量、阻力、弹性','pure / surface / tick','examples/district/main.wl'],
  effects: ['fx','Seekable particle effects. 雨雪、风沙、碎屑、烟火、数据流、能量脉冲、拖尾、爆散、溶解与重构','part / pure','examples/effects/main.wl'],
  gears: ['gears','Spur gears and contact tests. 齿轮、啮合、齿数、分度圆、射线拾取','mesh / pure','examples/mechanism/main.wl'],
  mechanics: ['mech','Joint dynamics and 3D picking. 旋转关节、弹簧、碰撞、三维拾取、遮挡','pure / tick','examples/mechanism/main.wl'],
  oscillator: ['osc','Analytic damped oscillator. 阻尼振子、衰减、固有频率、能量','pure / tick','examples/oscillator/main.wl'],
  matter: ['matter','Material recipes, surface layers, corrosion and optics. 基材、材质配方、铜绿、铁锈、干湿分层','surface / tick','examples/matter/examples/recipes.wl'],
  response: ['response','Thermal and mechanical response, contact, fracture and phase changes. 热量、压力、相变、燃烧、断裂','pure / tick','examples/matter/examples/response.wl'],
  random: ['rng','Advance a seeded random stream. 有状态随机数','simulation','lib/random.wl']
};

function surfaceSchema(kind='Surface',schema=controls){
  const source=readFileSync(new URL('../lib/core.wl',import.meta.url),'utf8');
  const d=new Diags(),type=parse(source,d.addFile('core',source),d).find(t=>t.name===kind);
  if(d.errors.length)throw new Error(d.render());
  return fieldsOf(type,source,schema);
}
function fieldsOf(type,source,schema={}){
  return Object.fromEntries(type.fields.map(({name,tyx,def})=>[name,{
    type:source.slice(tyx.sp[1],tyx.sp[2]),...(def?{default:source.slice(def.sp[1],def.sp[2])}:{required:true}),...schema[name]
  }]));
}

const branchUse='cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,reflectionBounces:3,reflectionBranches:4}';
const mediumDepthUse='cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,reflectionBounces:2,rayMediumDepth:2}';
const overlapUse='cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,rayMediumDepth:2,rayOverlap:true}';
const originUse='cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,rayMediumDepth:2,rayOriginSolids:4}';
const scatterUse='cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:4,rayMediumDepth:2,rayScatterSteps:8}';
const sunPathsUse='cinema {reflection:"scene",reflectionLayers:2,rayMediumDepth:1,raySunPaths:9}';
const roughSamplesUse='cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,reflectionBounces:2,rayRoughSamples:8}';
const environmentUse='cinema {reflection:1.0,rayMaterials:true,rayEnvironment:true}';
const sunFields={source_angle:{
  help:`Full angular diameter in radians or deg. For reflected solar caustics, zero uses one direction. A positive angle samples ${solarNodes} directions, up to ${solarNodes*2} during a continuous change of sampling frame, each with its own cinema.raySunPaths search budget. 太阳角直径可逐帧调整。主视图软阴影和水面高光仍按原有方式使用此角度。`
}};
const scenes={
  camera:['eye:vec3(0.0,0.0,2.0),look:vec3(0.0)','Camera pose and lens · 相机'],
  sun:['dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0','Directional light. A direction is required even with zero intensity · 日光'],
  light:['at:vec3(1.0,2.0,3.0),color:vec3(1.0)','Point or spot light · 局部光'],
  fog:['color:vec3(0.7),density:0.02','Atmospheric fog · 雾'],
  grade:['bloom:0.0,vignette:0.0','Post-processing parameters · 调色'],
  reflection:['height:0.0','Planar reflection · 平面反射']
};
export function catalog(search='') {
  const query=search.trim().toLowerCase().replace(/^std\//,'');
  const name=query.startsWith('view.')?query.slice(5):query;
  // Preserve 'light' (a standard library) and 'reflection' (ray segments).
  if(query==='view'||(Object.hasOwn(SCENE,name)&&!['light','reflection'].includes(query))){
    return (query==='view'?Object.keys(SCENE):[name]).map(key=>{
      const [args,description]=scenes[key];
      return {id:'view.'+key,stage:'on view',description,use:key+'{'+args+'}',
        example:'docs/LANGUAGE.md',fields:surfaceSchema(SCENE[key],key==='sun'?sunFields:{})};
    });
  }
  if(['source_angle','source angle','sun.source_angle','solar disk','sun disk','angular diameter','太阳角直径','光源视直径','太阳圆盘','日盘','有限日盘'].includes(name))return [{
    id:'view.sun.source_angle',stage:'on view',
    description:`For refracted sunlight through smooth closed media with Medium.caustics, a finite solar disk uses ${solarNodes} × raySunPaths connection attempts per reflected surface point, up to ${2*solarNodes} × raySunPaths during frame transitions. 镜中折射聚光对每个方向独立求根。零角度退回单方向。有限采样和浮点精度会影响焦散峰值，仍可能漏解。`,
    use:'sun{dir:vec3(0.6,0.0,-0.8),color:vec3(0.45),ambient:0.0,source_angle:0.53deg}',
    example:'acceptance/07/mirror-disk.wl',
    fields:{source_angle:surfaceSchema(SCENE.sun,sunFields).source_angle}
  }];
  if(['adaptive','universe.adaptive','自适应','自适应分辨率','固定分辨率'].includes(query))return [{
    id:'universe.adaptive',stage:'world',
    description:'Keep a world at its initial quality with adaptive:false. World budgets only adapt when enabled. For pixel comparisons also specify a fixed viewport and check the actual canvas size.',
    use:'universe {adaptive:false}',example:'examples/periscope/main.wl',
    fields:{adaptive:{type:'bool',default:false,help:'For a world budget, true permits runtime quality adjustments. This does not set the viewport dimensions.'}}
  }];
  if(['reflection:scene','reflection:"scene"','scene reflection','cinema.reflection','场景反射','反射意图','反射推导'].includes(query))return [{
    id:'cinema.reflection',stage:'compile time',
    description:'Trace scene materials at full strength and infer medium support from reachable placements. Keep optical budgets explicit. See wl inspect for rayPlan.',
    use:'cinema {reflection:"scene",reflectionLayers:2,rayEnvironment:true,rayTriangles:13200}',
    example:'examples/breakwater-intent/main.wl',
    fields:{
      reflection:{type:'0..1 or "scene"',default:0,help:'A number sets intensity only. "scene" enables material rays at strength 1.'},
      reflectionLayers:{type:'i32',default:'off',help:'Budget of 1..16 per segment. Required for a reflected medium.'},
      rayEnvironment:{type:'bool',default:false,help:'Explicitly include environment lighting.'},
      rayCloud:{type:'bool',default:false,help:'Explicitly include cloud particles.'}
    }
  }];
  if(['reflectionbounces','cinema.reflectionbounces','reflection','反射','多次反射','多次镜面反射','镜中镜'].includes(query))return [{
    id:'cinema.reflectionBounces',stage:'compile time',
    description:'Count reflected segments from the visible surface. Above 1, enable rayMaterials and keep rayTriangles positive.',
    use:'cinema {reflection:1.0,rayMaterials:true,reflectionBounces:3}',example:'acceptance/07/mirror-chain.wl',
    fields:{reflectionBounces:{type:'i32',default:1,minimum:1,maximum:8,help:'Integer literal from 1 to 8. Each reflection consumes one segment.'}}
  }];
  if(['reflectionlayers','cinema.reflectionlayers','透明反射','透明层','镜中透明层','镜中裁切','cutout'].includes(query))return [{
    id:'cinema.reflectionLayers',stage:'compile time',
    description:'Limit blend, two-sided cutout and rayMedia hits per reflected segment. Enable rayMaterials and keep rayTriangles positive. A two_sided Surface uses four coverage samples unless marked blend.',
    use:'cinema {reflection:1.0,rayMaterials:true,reflectionLayers:4}',example:'acceptance/07/mirror-layers.wl',
    fields:{reflectionLayers:{type:'i32',default:'omitted',minimum:1,maximum:16,help:'Integer literal from 1 to 16. The opaque hit behind the layers does not consume a layer.'}}
  }];
  if(['reflectionbranches','cinema.reflectionbranches','reflection branches','glass branches','多重分光','镜中分光','反射分支','分光预算'].includes(query))return [{
    id:'cinema.reflectionBranches',stage:'compile time',
    description:'Limit the extra glass reflections per pixel by default, or per sample with rayRoughSamples. Requires rayMedia:true and reflectionBounces in 2..8. 每个样本独立计算分光预算，按深度优先顺序先处理近处反光，再继续透射。',
    use:branchUse,example:'acceptance/07/mirror-branches.wl',
    fields:{reflectionBranches:{type:'i32',default:'omitted',minimum:1,maximum:128,help:'Integer literal from 1 to 128. Trace the nearest reflected branch depth first, then resume transmission. Transmission costs no branches and continues alone when the budget runs out. Omit to allow only the main path to split.'}}
  }];
  if(['raymediumdepth','cinema.raymediumdepth','medium depth','nested media','solid glass','total internal reflection','tir','介质深度','介质栈','嵌套介质','实体玻璃','全反射','全内反射'].includes(query))return [{
    id:'cinema.rayMediumDepth',stage:'compile time',
    description:'Limit the number of nested closed media on a reflected path. Requires rayMedia:true. Use medium two_sided with boundary:true, outward winding and outward normals. 镜中实体玻璃按三角面绕序区分入口和出口，深度限制同时嵌套的介质数。',
    use:mediumDepthUse,example:'acceptance/07/mirror-volumes.wl',
    fields:{rayMediumDepth:{type:'i32',default:'omitted',minimum:1,maximum:8,help:'Unitless integer literal from 1 to 8. Each entry and exit uses one reflectionLayers slot shared with blend sheets. Total internal reflection uses a reflection segment and no reflectionBranches slot. Omit to keep the sheet model. For intersecting solids see rayOverlap. For a mirror inside a solid see rayOriginSolids. For single scattering see rayScatterSteps. For refracted sunlight see raySunPaths.'}}
  }];
  if(['rayoriginsolids','cinema.rayoriginsolids','origin solids','ray origin','origin media','origin probe','mirror inside glass','起点介质','反射起点','起点实体','起点探针','介质起点','玻璃内镜面'].includes(query))return [{
    id:'cinema.rayOriginSolids',stage:'compile time',
    description:'Find closed media containing the first reflected ray origin. Requires rayMediumDepth in 1..8. The probe starts at the mirror and extends through the eye up to the ray limit (1e12). 起点探针越过眼睛，按放置身份去重。可能返回闭合边界的材质即使动态关闭边界也占用候选名额。候选数超限会阻断光路。rayMediumDepth 单独限制包围起点的实体数量。开启 rayOverlap 后，沿视线从外向内最后进入的有效实体优先。省略探针选项时起点为空气。',
    use:originUse,example:'acceptance/07/mirror-origin.wl',
    fields:{rayOriginSolids:{type:'i32',default:'omitted',minimum:1,maximum:32,help:'Unitless integer literal from 1 to 32. Count each candidate placement intersected by the probe once, including occluded, exterior and dynamically disabled candidates. Exceeding this limit blocks the path. rayMediumDepth independently limits solids containing the origin. With rayOverlap:true the last entry toward the mirror takes precedence among those solids. Omit to start in air.'}}
  }];
  if(['rayscattersteps','cinema.rayscattersteps','scatter steps','single scattering','volume scattering','volumetric scattering','单次散射','体积散射','单次体积散射','镜中散射','镜中体积散射','散射步数'].includes(query))return [{
    id:'cinema.rayScatterSteps',stage:'compile time',
    description:'Integrate direct single scattering on reflected paths inside closed media with boundary:true. Requires rayMediumDepth in 1..8. 镜中光线在封闭介质内的每段路径按指定步数取中点，计算日光和局部光的透射、遮挡与单次体积散射。薄片仅计算消光。省略时关闭，暂不模拟多次散射。',
    use:scatterUse,example:'acceptance/07/mirror-scatter.wl',
    fields:{rayScatterSteps:{type:'i32',default:'omitted',minimum:1,maximum:32,help:'Unitless integer literal from 1 to 32. Sample this many midpoints per interior interval. For individual lamps, concentrate them on the illuminated part of the interval. Medium.scattering and Medium.phase control the response to sunlight and local lights, including transmission and occlusion. Use rayOriginSolids when the mirror starts inside a solid and rayOverlap for intersecting solids. Omit for extinction only. Sheets retain extinction only. Multiple scattering is excluded.'}}
  }];
  if(['@on_change','on_change','增量计算'].includes(query))return [{
    id:'@on_change',stage:'CPU',
    description:'Run at first call and when a read-only input changes. Arguments and results use scalar or vector state. Writes must be exclusive. 作者指定调用时机，编译器推断只读依赖。',
    use:'input x:i32=0 output y:i32=0 @on_change fn refresh(){y=x+1} on tick(_dt){refresh()}',
    example:'examples/light-lab/main.wl'
  }];
  if(['flow.keepunits','keepunits','reservedigits','数字排版'].includes(query))return [{
    id:'flow.keepUnits',stage:'presentation',
    description:'Keep measurements and punctuation together across styled spans. Reserve 1 to 32 digit widths for a numeric run. 动态数值保留字宽，单位和标点跟随原文。',
    use:'{id:"readout",kind:"text",flow:{keepUnits:true},rich:[{text:"{values.angle}",reserveDigits:2},{text:"°"}]}',
    example:'examples/light-lab/main.wl'
  }];
  if(['potential','network response','@potential','非线性','光程','曲率'].includes(query))return [{
    id:'network potential',stage:'model',
    description:'Connect endpoints by a convex @potential or a strictly increasing @equation response. 对势函数求导两次，自动组装守恒条件与雅可比矩阵。用 wl inspect FILE --equations 核对。',
    use:'network n(x:f32){ fixed a=0.0; fixed b=x; node u; potential first(a,u)=light.path(1.0,1.0); potential next(u,b)=light.path(1.5,2.0); solve u }',
    example:'examples/optical-route/main.wl'
  }];
  if(['history','chart history','历史曲线'].includes(query))return [{
    id:'chart history',stage:'presentation',
    description:'Record output series at each accepted call. 在成功步内调用 record()，按调用次数采样，暂停或拒绝时跳过。每次调用以一个程序时步计。',
    use:'{kind:"chart",type:"line",series:["hot","cold"],history:{record:"record",every:1s,count:9}}',
    example:'examples/form-order/main.wl'
  }];
  if(['retain','network retain','保留状态','状态推进','advance tick','publish'].includes(query))return [{
    id:'network retain',stage:'model',
    description:'One successful simulation call advances all retained potentials and their low words. 每个模块实例独立保存状态，失败不提交。advance tick 采用程序步长。publish 只在成功时同步写入投影字段。使用 relay_reset() 恢复初值。纯计算与 GPU 使用显式状态的 advance。',
    use:'network relay(a:e.Cell,env:e.Bath,dt:f32,p:f32){ body a; environment env; advance dt; retain a=0.0; inject a=p; solve a }',
    example:'examples/charge-relay/main.wl'
  }];
  if(['advance','network advance','瞬态','储能','随时间变化'].includes(query))return [{
    id:'network advance',stage:'model',
    description:'Generate a backward Euler balance from capacity and previous state. 步长为正，求解成功后同时保存 a 和 a_carry，失败时保留原状态。',
    use:'network step(a:solid.Cell,env:solid.Bath,dt:f32,p:f32){ body a; environment env; advance dt; inject a=p; solve a }',
    example:'examples/thermal-history/main.wl'
  }];
  if(['network','网络守恒','联立方程','自动建模'].includes(query))return [{
    id:'network',stage:'model',
    description:'Infer scalar balances from linear links, convex potentials, increasing responses and fixed boundaries. 查询返回 status、residual 和所求字段。每个未知节点需要能通过被动连接到达已知边界。用 wl inspect 检查生成的方程。',
    use:'network branch(p:f32){ fixed ref=0.0; node x; inject x=p; resistance leg(x,ref)=2.0; solve x,leg }',
    example:'examples/heat-paths/main.wl'
  }];
  if(['imprint','文字几何','文字粒子','字形采样'].includes(query))return [{
    id:'imprint',stage:'presentation',
    description:'Read the ink of a named horizontal text run in on view. Each vec4 stores xy relative to its box, coverage and grapheme index. Optional chart row uses the same numeric binding. 正文、几何、图表共用同一读数。读取前检查 dots_status == 1。可在 fit 后加 morph 380ms，读取 dots_progress 获取过渡进度。末尾可加 profile，逐点读取 dots_profile[i] 的外法向 xy、内边距 z 和等效点间距 w。后两项以文字框高度为单位。可选 field 768 生成 768×768 目标字形场。sample_field(dots_field,768,uv) 的 xy 是外法向，z 是带符号距离（内正），w 是估算覆盖率。过渡中该场仍表示目标字形。',
    use:'imprint dots[4096] from "copy.reading" to "bars.direct" fit',
    example:'examples/photon-type/main.wl'
  }];
  if(['exit_field','optics exit_field','动态出射面','动态折射'].includes(query))return [{
    id:'optics exit_field',stage:'model',
    description:'Project through a dielectric plate in air with changing exit normals. Supply a local slope function of position and time and a beam function of time. Generates two refractions, derivatives and branch checks. 支持平面上的动态法线场，局部逆解需验有效性，不能证明找到全部光路。',
    use:'optics project exit_field {front:0.0,back:1.0,receiver:3.0,ior:1.5,center:vec2(0.0),half:vec2(1.0),slope:tilt,beam:beam}',
    example:'tests/triptych-frame/derived/main.wl'
  }];
  if(['optics slab','slab','平行平板','光学建模'].includes(query))return [{
    id:'optics slab',stage:'model',
    description:'A parallel dielectric slab in air. The compiler derives the direction change, two aperture checks, projection and first-pass unpolarized power. Describe planes, index and aperture, then query the receiver. See wl inspect for generated functions and assumptions.',
    use:'optics pane slab {front:0.0,back:20.0,receiver:40.0,ior:1.5,center:vec2(0.0),half:vec2(60.0,20.0)}',
    example:'examples/light-lab/main.wl'
  }];
  if(['with_solar','solar response','日光响应','太阳响应'].includes(query))return [{
    id:'with_solar',stage:'surface',
    description:'Return a lit Surface with a resolved response to a unit sun. Supply the integrated outgoing linear RGB including visibility and BSDF. The renderer applies sun.color once. An unset response uses standard solar transport. 原材质保留本地灯、间接光和自发光。显式零表示完全遮光。请在适用域外返回原材质。',
    exports:[{signature:'with_solar(s:Surface, unitResponse:vec3) -> Surface'}],
    use:'with_solar(card,card.albedo*cosine*transmission)',example:'examples/solar-response/main.wl'
  }];
  if(['solardifferentials','solarhelpercalls','solarfallbacks','normal gradient','normal derivative','法线求导','解析求导','焦散求导'].includes(query))return [{
    id:'rayPlan.features.solarDifferentials',stage:'compiler',
    description:'Write smooth normal functions in WL modules. For eligible two-interface solar paths the compiler follows typed calls and derives both spatial columns. Unsupported expressions retain numerical probes. 用 wl inspect 查看 solarHelperCalls 和 solarFallbacks。后者给出未能求导的材质、原因及源码位置。无需配置开关。',
    use:'fn tilt(p:vec3)->vec3{return normalize(vec3(0.01*sin(p.x),0.0,1.0))}',
    example:'acceptance/07/functions/triptych/main.wl'
  }];
  if(['raysunpaths','cinema.raysunpaths','sun paths','solar caustics','refracted sunlight','caustics','焦散','日光焦散','折射焦散','镜中焦散','日光路径','日光路径预算'].includes(query))return [{
    id:'cinema.raySunPaths',stage:'compile time',
    description:'Limit refracted sunlight connection attempts per direction at each reflected surface point. Requires rayMediumDepth in 1..8 and reflectionLayers in 2..16. 每个日光方向可尝试 1 到 16 次，含中心路径。太阳角直径由 sun.source_angle 独立控制。省略时只尝试中心路径。光滑封闭介质须设置正的 Medium.caustics 才会聚光。对可求导、法线随位置变化的双界面点光源折射，预算达到 9 时，wl inspect 可显示 solarSearch 为 guided。有限搜索可能漏掉其他光路。',
    use:sunPathsUse,example:'acceptance/07/mirror-fold.wl',
    fields:{raySunPaths:{type:'i32',default:1,minimum:1,maximum:16,help:'Unitless integer literal. The center attempt counts toward the total. The budget alone produces no caustics. Set Medium.caustics above zero on a smooth, fully covered, closed medium two_sided with boundary:true and rough:0.0. For a collimated beam and a smooth pair of interfaces with a varying normal, 9 or more attempts can use derivative-guided seeds. Bounded search can miss valid paths.'}}
  }];
  if(['rayoverlap','cinema.rayoverlap','overlapping media','intersecting media','overlapping glass','相交介质','交叠介质','重叠介质','相交玻璃','重叠玻璃'].includes(query))return [{
    id:'cinema.rayOverlap',stage:'compile time',
    description:'Allow intersecting closed media on reflected paths. Requires rayMediumDepth in 2..8 with rayMedia:true. Use a separate placement for each closed, outward-facing solid with a medium two_sided material and boundary:true. 镜中相交实体按放置身份退出。最后进入且尚未离开的介质决定折射率和消光。',
    use:overlapUse,example:'acceptance/07/mirror-overlap.wl',
    fields:{rayOverlap:{type:'bool',default:false,help:'The last entered solid still containing the ray supplies its refractive index and extinction. Exiting an earlier solid removes only that placement. Omit or set false to require strictly nested or disjoint solids.'}}
  }];
  if(['rayroughsamples','cinema.rayroughsamples','rough samples','rough reflection','rough refraction','frosted glass','粗糙采样','粗糙反射','粗糙折射','磨砂玻璃'].includes(query))return [{
    id:'cinema.rayRoughSamples',stage:'compile time',
    description:'Sample rough reflection at Surface hits and rough secondary reflection and refraction at Medium interfaces. Requires rayMaterials:true and either reflectionBounces in 2..8 or reflectionLayers in 1..16. 镜中磨砂玻璃需要 rayMedia:true。每个样本独立计算路径预算。',
    use:roughSamplesUse,example:'acceptance/07/mirror-frost.wl',
    fields:{rayRoughSamples:{type:'i32',default:'omitted',minimum:2,maximum:64,help:'Unitless integer literal from 2 to 64. Surface.rough and Medium.rough control the spread. Zero roughness keeps the smooth direction. Each sample has separate segment, layer and branch budgets. Omit for the original single direction.'}}
  }];
  if(['raymedia','cinema.raymedia','secondary refraction','镜中介质','镜中折射','有色透射'].includes(query))return [{
    id:'cinema.rayMedia',stage:'compile time',
    description:'Trace finite and optically deep Medium interfaces in reflections. Enable rayMaterials and set reflectionLayers to 1..16. 镜中折射与透明薄片共用每段层数。',
    use:'cinema {reflection:1.0,rayMaterials:true,reflectionLayers:2,rayMedia:true}',example:'acceptance/07/mirror-medium.wl',
    fields:{rayMedia:{type:'bool',default:false,help:'Medium.coverage shares four samples with cutouts. Closed glass keeps the entry mask. Deep media never transmit on covered samples. Keep rayTriangles positive. Explicit radiance overrides transmission. For nested media see rayMediumDepth. For repeated glass reflections see reflectionBranches. For rough refraction see rayRoughSamples.'}}
  }];
  if(['rayenvironment','cinema.rayenvironment','secondary environment','environment probe','镜中环境光','次级环境光','环境探针','镜中天空'].includes(query))return [{
    id:'cinema.rayEnvironment',stage:'compile time',
    description:'Sample the existing sky probe at secondary Surface hits for smooth and rough reflections, clearcoat and diffuse lighting. 次级表面可从天空环境探针获取镜面、涂层与漫反射环境光。',
    use:environmentUse,example:'acceptance/07/mirror-environment.wl',
    fields:{rayEnvironment:{type:'bool',default:false,help:'Enable rayMaterials:true and keep rayTriangles positive. Omit or set false to skip sky probe sampling on secondary surfaces.'}}
  }];
  if(['label_mask','镜中文字','题签'].includes(query))return [{
    id:'label_mask',stage:'surface',
    description:'Sample a literal list of label masks by clamped zero-based index and explicit mip level (0..7). Reflected surfaces with rayMaterials reuse the primary array. System fonts can vary across devices.',
    use:'label_mask("山|海",0,f.uv,0.0)',example:'acceptance/07/mirror-label.wl',
    exports:[{signature:'label_mask(literal,index:i32,uv:vec2,lod:f32)->f32'}]
  }];
  if(['medium deep','deep medium','镜中深水','深介质','深水反射'].includes(query))return [{
    id:'medium deep',stage:'surface',
    description:'An optically deep surface terminates transmission on covered samples. It returns scattered light, foam, glints and optional environment and reflected radiance. 镜中深水需 rayMaterials、rayMedia 和 reflectionLayers。',
    use:'material Water medium deep {surface(f){return Medium{normal:f.normal,scattering:vec3(0.1,0.4,0.7),absorption:vec3(0.9,0.6,0.3)}}}',
    example:'acceptance/07/mirror-deep.wl'
  }];
  if(['medium.caustics','焦散强度'].includes(query))return [{
    id:'Medium.caustics',stage:'surface',
    description:'Mix straight and refracted sunlight in reflections. Use a smooth, fully covered, closed medium two_sided with boundary:true. See cinema.raySunPaths for the search budget. 焦散强度为零时保留直线日光。',
    use:'return Medium{normal:f.normal,ior:1.5,boundary:true,rough:0.0,caustics:1.0}',example:'acceptance/07/mirror-fold.wl',
    fields:{caustics:surfaceSchema('Medium',mediumControls).caustics}
  }];
  if(['medium.coverage','介质覆盖','镂空玻璃'].includes(query))return [{
    id:'Medium.coverage',stage:'surface',
    description:'Four nested coverage samples shared by primary and reflected media. The entrance determines membership in a closed medium. Each encountered layer spends one layer slot.',
    use:'return Medium{normal:f.normal,ior:1.4,thickness:0.1,coverage:0.5}',example:'acceptance/07/mirror-perforated.wl',
    fields:{coverage:{type:'f32',default:1,help:'Clamp to 0..1 and round to four coverage samples with ties to even.'}}
  }];
  if(['rayhitcache','cinema.rayhitcache','首交点缓存','首命中缓存'].includes(query))return [{
    id:'cinema.rayHitCache',stage:'world / view',
    description:'Reuse the first mesh intersection only when the ray and geometry are unchanged. Supports one reflection segment without layering or secondary vertex programs. Material and cloud evaluation stay live.',
    use:'cinema {reflection:1.0,rayMaterials:true,rayHitCache:true}',example:'acceptance/07/mirror-cache.wl',
    fields:{rayHitCache:{type:'bool',default:false,help:'Requires two extra storage buffers and 32 bytes per pixel. Falls back to tracing when unavailable.'}}
  }];
  if(['raycloudgaps','cinema.raycloudgaps','空区剔除'].includes(query))return [{
    id:'cinema.rayCloudGaps',stage:'world / view / cloud',
    description:'Cull empty regions inside bounds of sparse reflected points while preserving slot order. Requires rayCloud:true and a point cloud without a mesh or trails. Measure the cost on dense clouds.',
    use:'cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayCloudGaps:true}',example:'acceptance/07/order.wl',
    fields:{rayCloudGaps:{type:'bool',default:false,help:'Use a conservative inner exclusion cube for each node.'}},
    exports:[{signature:'cinema {rayMaterials:true,rayCloud:true,rayCloudGaps:true}'}]
  }];
  if(['raycloud','cinema.raycloud','点云反射','镜中点云'].includes(query))return [{
    id:'cinema.rayCloud',stage:'world / view / cloud',
    description:'Trace the current GPU cloud in reflections. Requires rayMaterials:true, a cloud and a reachable indexed surface with automatic ray materials. Up to 1048576 point slots or instanced cloud triangles. Preserves slot order.',
    use:'cinema {reflection:1.0,rayMaterials:true,rayCloud:true}',example:'acceptance/07/mirror-cloud.wl',
    fields:{rayCloud:{type:'bool',default:false,help:'Share positions, pigments, radii, trail history and instance transforms with secondary rays.'}},
    exports:[{signature:'cinema {rayCloud:true,rayMaterials:true,reflection:1.0}'}]
  }];
  if(['raymaterials','cinema.raymaterials','离屏材质','间接反射'].includes(query))return [{
    id:'cinema.rayMaterials',stage:'world / view / surface',
    description:'Evaluate WL surfaces on formula patches and fixed or reside-managed indexed meshes at secondary hits, including textures, label_mask, skeletal animation and Surface.particle with signed phase. Particle shading uses mesh hits. See acceptance/07/mirror-particle.wl. For sky lighting see rayEnvironment. For extra mirror segments see reflectionBounces. Reflected blend surfaces need reflectionLayers. Reflected media also need rayMedia. Explicit radiance overrides the surface.',
    use:'cinema {gi:1.0,reflection:1.0,rayMaterials:true,rayTriangles:128}',example:'acceptance/07/relay-indirect.wl',
    exports:[{signature:'cinema {rayMaterials:true}'},{signature:'draw stock.Panel with Matte at pose tint vec4(rgb,1.0)'}]
  }];
  if(['radiance','离屏几何','次级光线'].includes(query))return [{
    id:'radiance',stage:'world / view',description:'Give an indexed mesh or formula patch placement its linear RGB for off-camera rays. Use zero for an occluder.',
    use:'draw stock.Block with stock.Lamp at pose tint vec4(c,1.0) radiance c',example:'acceptance/07/mesh-reflection.wl',
    exports:[{signature:'cinema {reflection:1.0,rayTriangles:8192}'},{signature:'place or draw ... [tint vec4] radiance vec3'}]
  }];
  if(['cinema.lights','灯阵','密集灯光'].includes(query))return [{
    id:'cinema.lights',stage:'start / tick / view',description:'Up to 4096 diffuse lights. Store position and radius then linear RGB and zero.',
    use:'cinema {lights:"lamps",lightCount:"used"}',example:'acceptance/07/light-field.wl',
    exports:[{signature:'state lamps:[vec4;8192]=[vec4(0.0);8192]'},{signature:'state used:i32=0'}]
  }];
  if(['hdr','gamut','headroom','curve','色域','高动态范围'].includes(query))return [{
    id:'cinema.output',stage:'output',description:'Choose canvas primaries, tone mapping and white headroom. See docs/OUTPUT.md.',
    use:'cinema {gamut:"display-p3",curve:"linear",headroom:4.0}',example:'acceptance/08/extended.wl',
    exports:[{signature:'gamut: srgb | display-p3'},{signature:'curve: aces | linear | reinhard'},{signature:'headroom: 1..16'}]
  }];
  if(['mesh_triangles','三角表'].includes(query))return [{
    id:'mesh_triangles',stage:'compile time',description:'Triangle corners in source order, xyz plus w=1',
    use:'const faces:[vec4;36]=mesh_triangles(stock.Block)',example:'docs/SAMPLING.md',
    exports:[{signature:'mesh_triangles(mesh)'}]
  }];
  if(['reside','geometrybytes','geometryhostbytes','驻留','预取'].includes(query))return [{
    id:'reside',stage:'fixed tick / view',description:'Mesh prefetch, eviction and physical geometry budget. Secondary hits also follow pinned detail. See acceptance/07/mirror-resident.wl.',
    use:'reside District when want -> status',example:'acceptance/03/resident.wl',
    exports:[{signature:'universe {geometryBytes:325000,geometryHostBytes:1000000}'}]
  }];
  if(['observe','checkpoint','监测','快照','恢复'].includes(query))return [{
    id:'execution',stage:'fixed tick / frame report',description:'Simulation checkpoints and read-only FrameStats',
    use:'observe perf',example:'docs/EXECUTION.md',
    exports:[{signature:'checkpoint when saveNow restore when loadNow'},{signature:'observe perf'}]
  }];
  if(['readback','回读','inverse','求逆','argsort','排序','gpu','compute','storage','cloud','universe','cinema','shader','并行计算','粒子场','着色器'].includes(query))return [{
    id:'compute',stage:'start / tick / frame / manual',description:'GPU stages, shared storage, particle clouds, HDR and record identity. Read pos[i] in surface, displace, varying and sky, including reflected materials. 通用计算 粒子 数据溯源 材质直读',
    use:'storage pos:[vec4;1024]',example:'examples/flux/main.wl',
    exports:[{signature:'compute seed(i) start -> pos {return vec4(f32(i),0.0,0.0,1.0)}'},
      {signature:'compute nearest frame -> ids = argsort(keys.x, ascending)'},
      {signature:'compute roots frame -> answers = inverse(field, targets, [-1,1,-1,1], [16,16])'},
      {signature:'compute focus frame -> branches = inverse(project, pixels, [-1,1,-1,1], [16,16], phase)',example:'tests/equation/moving.wl'},
      {signature:'readback tick -> selected = hits[0]'},
      {signature:'readback tick -> selected = hits[index] when requested'},
      {signature:'cloud {count:1024,positions:"pos"}'},{signature:'universe {inspect:true,pauseKey:"Space"}'},
      {signature:'cinema {taa:0.6,reflection:0.3}'},
      {signature:'cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,reflectionLayers:4}'},
      {signature:'cinema {reflection:1.0,rayMaterials:true,reflectionLayers:2,rayMedia:true}'},
      {signature:branchUse},{signature:mediumDepthUse},{signature:environmentUse},{signature:roughSamplesUse},{signature:overlapUse},{signature:originUse},{signature:scatterUse},{signature:sunPathsUse}]
  }];
  if(query&&['presentation','story','演示','图表','叙事','章节','ledger','账本','汇报'].includes(query))return [{
    id:'presentation',version:1,stage:'build / fixed tick / view',description:'离线章节、图表、精确数据与可控叙事',
    use:'presentation {chapters:[{id:"intro",title:"标题",duration:8s}]}',example:'examples/annual/main.wl',
    fields:{chapters:{type:'chapter[]',required:true,help:'unique id, title, duration (0,86400] seconds, nodes, set, wait, next'},
      controls:{type:'record',default:'{}',help:'input or ledger parameters, min/max/unit or read-only clock binding'},
      ledger:{type:'file',default:'none',help:'local typed dataset, e.g. "ledger.json"'},
      tracks:{type:'track[]',default:'[]',help:'control, clock (story or simulation), keys [[seconds,value]], mode linear/smooth/step'}},
    exports:[{signature:'{id,kind:"metric",path:"totals.profit",label,unit}'},{signature:'{id,kind:"chart",type:"column",group:"region",measure:"profit",drill:["region","product"]}'}]
  }];
  if(['pbr','sample_pbr','tangent_normal','材质贴图','法线贴图'].includes(query))return [{
    id:'PBR',stage:'surface',description:'Image sets · 真实材质贴图。参数建议仅作起点，由作品自由调整。',
    use:'texture Grain from "color.png" normal_gl "normal.png" orm "arm.png"',
    example:'docs/MATERIALS.md',
    inputs:{base:'srgb or linear, straight alpha',normal:'normal_gl or normal_dx, linear tangent XY',
      orm:'linear R occlusion / G roughness / B metallic',defaults:'srgb mipmap repeat'},
    exports:[
      {name:'sample_pbr',kind:'intrinsic',signature:'sample_pbr(Grain, f:Fragment, uv:vec2, strength:f32) -> Surface'},
      {name:'tangent_normal',kind:'intrinsic',signature:'tangent_normal(f:Fragment, uv:vec2, encodedXY:vec2, strength:f32) -> vec3'}
    ],
    filtering:{
      packed:'Match all three dimensions and use opaque base pixels. Mips retain roughness and normal variation. Keep UV continuous.',
      separate:'With transparency or unequal image sizes, retain independent maps. Author roughness for the intended distance.',
      validate:['check scale under grazing light','inspect a moving distant view','rotate the light separately','verify mirrored UV and neutral normals']
    },
    startingPoints:{
      bareMetal:{metal:1,rough:[0.18,0.45]},oxide:{metal:0,rough:[0.65,0.96]},
      rawWood:{metal:0,rough:[0.45,0.72]},dryDecay:{metal:0,rough:[0.75,0.98]},
      waterFilm:{film_rough:[0.06,0.25]},coarsePlastic:{metal:0,rough:[0.45,0.85]}
    }
  }];
  if(['sample_field','simulation','模拟场'].includes(query))return [{
    id:'sample_field',stage:'surface / displace / varying / sky',description:'Bilinear state array sampling in normalized coordinates. Border clamps to the outermost cell. Reflected surface, medium, displace and varying code shares the same state snapshot.',
    use:'state data:[vec4;96]=[vec4(0.0);96]  // 12 columns, 8 rows',
    example:'docs/FLOW.md',exports:[{name:'sample_field',kind:'intrinsic',signature:'sample_field(data,12,uv:vec2) -> vec4'}]
  }];
  if(['medium','refraction','介质','折射'].includes(query))return [{
    id:'Medium',stage:'surface',description:'Layered optical interfaces, far to near · linear coefficients per metre · 多层透光. For a finite interface seen in a mirror see cinema.rayMedia. For nested solids see cinema.rayMediumDepth. For intersecting solids see cinema.rayOverlap. For a reflected ray starting inside a solid see cinema.rayOriginSolids. For rough refraction see cinema.rayRoughSamples. For single scattering in closed media see cinema.rayScatterSteps. For refracted sunlight see cinema.raySunPaths.',
    use:'material Pane medium layer 1 { surface(f) { return Medium{normal:f.normal,ior:1.52,thickness:0.01} } }',
    example:'examples/optics/main.wl',fields:surfaceSchema('Medium',mediumControls)
  }];
  if(query==='surface')return [{id:'Surface',stage:'surface',description:'Lighting inputs · 材质参数. For rough reflections of local geometry see cinema.rayRoughSamples.',use:'Surface{albedo:#808080,normal:f.normal}',example:'docs/AI-GUIDE.md',fields:surfaceSchema()}];
  const rows=[];
  for (const [name,[alias,description,stage,example]] of Object.entries(modules)) {
    if(Object.hasOwn(modules,query)?name!==query:Object.values(modules).some(([a])=>a===query)&&alias!==query)continue;
    const id='std/'+name;
    const item={id,description,stage,use:`use ${alias} from "${id}"`,example};
    if (!query) { rows.push(item); continue; }
    const text=readFileSync(new URL('../lib/'+name+'.wl',import.meta.url),'utf8');
    const {defs,diags}=parsedLibrary(id,text);
    const all=name===query || alias===query || description.toLowerCase().includes(query);
    const symbol=query.startsWith(alias+'.')?query.slice(alias.length+1):query;
    const lines=text.split('\n');
    const exports=defs.filter(d=>d.pub && (all || (name+'.'+d.name).toLowerCase().includes(symbol))).map(d=>{
      const header=declarationHead(text,d);
      const signature=(d.k==='struct'?header.split('{',1)[0]:header).replace(/^.*?\bpub /s,'').trim();
      const line=diags.pos(d.nsp).line;
      let i=line-2;
      while(i>=0 && lines[i].trimStart().startsWith('@'))i--;
      const help=lines[i]?.trim().match(/^\/\/\/\s+(.+)/)?.[1];
      return {name:d.name,...(help?{help}:{}),...(d.k==='struct'?{fields:fieldsOf(d,text)}:{}),kind:d.part?'part':d.k,signature,line,...(d.attrs.option!==undefined?d.k==='type'?{configurable:true}:{minimum:d.attrs.option===true?0:d.attrs.option}:{})};
    });
    if(exports.length)rows.push({...item,exports});
  }
  return rows;
}

export function showCatalog(args) {
  const json=args.includes('--json');
  const search=args.filter(s=>s!=='--json').join(' ');
  const rows=catalog(search);
  if(json)console.log(JSON.stringify(rows,null,2));
  else if(!rows.length)console.error('No match. Run wl catalog to list modules.');
  else for(const m of rows){
    console.log(m.id+'  ['+m.stage+']  '+m.description);
    console.log('  '+m.use+'    '+m.example);
    for(const [name,f] of Object.entries(m.fields??{}))
      console.log(`  ${name}: ${f.type} ${f.required?'(required)':'= '+f.default}${f.help?'  '+f.help:''}`);
    for(const d of m.exports??[]){
      console.log('  '+d.signature+(d.help?'  '+d.help:''));
      for(const [key,f] of Object.entries(d.fields??{}))
        console.log('    '+key+': '+f.type+(f.required?' (required)':' = '+f.default));
    }
  }
  if(!rows.length)process.exitCode=1;
}
