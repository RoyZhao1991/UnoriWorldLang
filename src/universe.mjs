import {validateSceneSpec} from './scene-link.mjs';
import {createLineage} from '../runtime/lineage.js';
// The scene intent selects material rays before checking place/draw. Only
// reachable, unproxied hits (or explicit media budgets) need medium support.
// Preserve author order for metadata, inserting prerequisites at reflection.
export function sceneReflection(d,medium){
  const v=d.value;
  if(d.k!=='cinema'||v?.reflection!=='scene')return;
  const media=medium||Object.hasOwn(v,'rayMediumDepth')||Object.hasOwn(v,'reflectionBranches');
  const fields=[];
  for(const [k,value] of Object.entries(v)){
    if(k!=='reflection'){fields.push([k,value]);continue;}
    fields.push([k,1]);
    if(!Object.hasOwn(v,'rayMaterials'))fields.push(['rayMaterials',true]);
    if(media&&!Object.hasOwn(v,'rayMedia'))fields.push(['rayMedia',true]);
  }
  return Object.fromEntries(fields);
}

// Number("2.0000000000000001") is 2. Prove decimal equality against
// the source, without expanding an exponent or silently dropping a unit.
function exactCount(d,diags,k,v,min,max){
  if(d.intFields.has(k)||d.units.has(k)||!Number.isSafeInteger(v)||v<min||v>max)return;
  const [file,start,end]=d.spans.get(k);
  const original=diags.files[file].text.slice(start,end);
  const match=/^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(original.replace(/(?<=\d)_(?=\d)/g,''));
  if(!match)return;
  const [,whole,fraction='',exp='0']=match;
  const digits=(whole+fraction).replace(/^0+/,'');
  const replacement=String(v);
  if(digits.length-fraction.length+Number(exp)!==replacement.length||
      digits.replace(/0+$/,'')!==replacement.replace(/0+$/,''))return;
  return {kind:'exact-count',original,replacement};
}

// World feature contracts. These use the same inert literal syntax as presentation.
export function worldOptions(d,diags,medium) {
  const fail=(s,msg,help,notes,suggestion)=>diags.error('E0260',d.spans.get(s)??d.sp,d.k+(s?'.'+s:'')+' '+msg,help,notes,suggestion);
  const note=(k,msg)=>d.spans.has(k)?[{sp:d.spans.get(k),msg}]:undefined;
  const scene=sceneReflection(d,medium);
  const o=scene??d.value;
  if(!o||typeof o!=='object'||Array.isArray(o)||d.file){ fail('','expects an inline record');return {}; }
  if(scene&&o.rayMaterials===false)fail('rayMaterials','cannot be false with reflection:"scene"');
  if(scene&&medium&&o.rayMedia===false)fail('rayMedia','cannot be false with reflected medium '+medium.name);
  const rules={
    cinema:{lights:'string',lightCount:'string',gamut:'string',curve:'string',headroom:[1,16],rayTriangles:[0,131072],rayMaterials:'boolean',rayCloud:'boolean',rayCloudGaps:'boolean',rayHitCache:'boolean',rayMedia:'boolean',rayEnvironment:'boolean',
      reflectionBounces:{maxCount:8,materialsFrom:2},reflectionLayers:{maxCount:16,materialsFrom:1},
      reflectionBranches:{maxCount:128},rayMediumDepth:{maxCount:8},rayOverlap:'boolean',rayOriginSolids:{maxCount:32},
      rayScatterSteps:{maxCount:32},raySunPaths:{maxCount:16},rayRoughSamples:{minCount:2,maxCount:64},
      gi:[0,1],reflection:[0,1],contact:[0,1],scatter:[0,1],shutter:[0,2],focus:[.001,62000],aperture:[0,48],flare:[0,2],taa:[0,.98],exposure:[-12,12],contrast:[.25,4],saturation:[0,3],oit:'boolean'},
    universe:{scenes:'scenes',geometryBytes:[48,2147483647],geometryHostBytes:[1,2147483647],pointSource:'string',records:'records',adaptive:'boolean',budgetMB:[1,8192],pauseKey:'string',inspect:'boolean'},
    cloud:{segments:[1,4],count:[1,1048576],seed:[0,4294967295],baseId:[1,4294967295],positions:'string',colors:'string',rotations:'string',scales:'string',radii:'string',data:'string',flags:'string',field:'string',dims:3,fieldOrigin:3,fieldExtent:3,fieldGain:[-1e6,1e6],emitter:'string',origin:3,extent:3,velocity:3,gravity:3,flow:3,color:4,
      surface:9,target:3,loop:'boolean',stagger:[0,1],delay:[0,1e9],restitution:[0,1],stiffness:[0,1e6],lodNear:[0,1e8],lodFar:[0,1e8],lodDensity:[0,1],additive:'boolean',frequency:[0,1e8],
      life:[0,1e9],radius:[.001,8192],spread:[0,1e8],attract:[-1e8,1e8],vortex:[-1e8,1e8],noise:[0,1e8],drag:[0,1e8],density:[0,1],trail:[0,1e6],collision:[0,1e8],contactLimit:[1,512],mesh:9,scale:[.00001,1e9],spin:[-1e6,1e6]}
  }[d.k];
  for(const [k,v] of Object.entries(o)){
    const t=rules[k];
    if(!Object.hasOwn(rules,k))fail(k,'is unknown');
    else if(t==='scenes')validateSceneSpec(v,fail);
    else if(t.maxCount){
      const min=t.minCount??1;
      if(!d.intFields.has(k)||v<min||v>t.maxCount){
        const edit=exactCount(d,diags,k,v,min,t.maxCount);
        fail(k,'expects an integer literal in '+min+'..'+t.maxCount,
          edit?'write '+edit.replacement+' to keep the exact count':'choose a unitless count in the declared range',undefined,edit);
      }else if(k==='raySunPaths'){
        // Each connection through a closed solid needs an entry and an
        // exit. Leave malformed supplied limits to their own diagnostics.
        const missing=[];
        if(!Object.hasOwn(o,'rayMediumDepth'))missing.push('rayMediumDepth in 1..8');
        if(!Object.hasOwn(o,'reflectionLayers')||(d.intFields.has('reflectionLayers')&&o.reflectionLayers===1))
          missing.push('reflectionLayers in 2..16');
        if(missing.length)fail(k,'requires '+missing.join(' and '),
          'each closed medium needs an entry and an exit, independent of the number of solar attempts',
          o.reflectionLayers===1&&d.intFields.has('reflectionLayers')
            ?note('reflectionLayers','reflectionLayers allows only one interface here'):undefined);
      }else if(k==='rayOriginSolids'||k==='rayScatterSteps'){
        // These counts are independent of the stack size. Let the depth
        // option validate its own literal and the material prerequisites.
        if(!Object.hasOwn(o,'rayMediumDepth'))fail(k,'requires rayMediumDepth in 1..8');
      }else if(k==='reflectionBranches'||k==='rayMediumDepth'||k==='rayRoughSamples'){
        // Invalid literals are reported at their own spans. Only absent or
        // valid but insufficient prerequisites need a second option check.
        const noMedia=!Object.hasOwn(o,'rayMedia')||o.rayMedia===false;
        const single=!Object.hasOwn(o,'reflectionBounces')||(d.intFields.has('reflectionBounces')&&o.reflectionBounces===1);
        if(k==='rayRoughSamples'){
          // Either active path budget already enforces rayMaterials.
          if(single&&!Object.hasOwn(o,'reflectionLayers'))
            fail(k,'requires rayMaterials:true and either reflectionBounces in 2..8 or reflectionLayers in 1..16');
        }else if(k==='rayMediumDepth'){
          if(noMedia)fail(k,'requires rayMedia:true',undefined,note('rayMedia','rayMedia is disabled here'));
        }else if(noMedia||single)fail(k,'requires rayMedia:true and reflectionBounces in 2..8');
      }else if(v>=t.materialsFrom&&o.rayMaterials!==true)
        fail(k,'requires rayMaterials:true and positive rayTriangles',undefined,
          o.rayMaterials===false?note('rayMaterials','rayMaterials is disabled here'):undefined);
    }else if(t==='records'){try{createLineage(v);}catch(e){fail(k,e.message);}}
    else if(typeof t==='number'){
      if(!Array.isArray(v)||!v.every(Number.isFinite)||!(t===9?v.length>0&&v.length%9===0:v.length===t||k==='color'&&v.length===3)) fail(k,'expects a numeric tuple or triangle list of width '+t);
    }else if(typeof t==='string'){
      if(typeof v!==t||v==='')fail(k,'expects '+t);
    }else if(!Number.isFinite(v)||v<t[0]||v>t[1]||(['geometryBytes','geometryHostBytes','count','baseId','seed','segments','contactLimit','rayTriangles'].includes(k)&&!Number.isInteger(v)))fail(k,'must be in '+t.join('..'));
  }
  // raySunPaths already reports its stricter two-interface minimum.
  if(d.k==='cinema'&&o.rayMedia===true&&!Object.hasOwn(o,'reflectionLayers')&&!Object.hasOwn(o,'raySunPaths')){
    if(scene&&!Object.hasOwn(d.value,'rayMedia'))
      fail('reflection','requires explicit reflectionLayers in 1..16 for '+(medium?'reflected medium '+medium.name:'media budgets'));
    else fail('rayMedia','requires rayMaterials:true, reflectionLayers in 1..16 and positive rayTriangles');
  }
  // Other invalid depths already have a diagnostic on the offending literal.
  if(d.k==='cinema'&&o.rayOverlap===true&&(!Object.hasOwn(o,'rayMediumDepth')||
      (d.intFields.has('rayMediumDepth')&&o.rayMediumDepth===1)))
    fail('rayOverlap','requires rayMediumDepth in 2..8',undefined,note('rayMediumDepth','rayMediumDepth allows only one medium here'));
  if(d.k==='cinema'&&o.rayEnvironment===true&&(!Object.hasOwn(o,'rayMaterials')||o.rayMaterials===false))
    fail('rayEnvironment','requires rayMaterials:true and positive rayTriangles');
  if(d.k==='cinema'&&o.rayHitCache===true){
    if(o.rayMaterials!==true)fail('rayHitCache','requires rayMaterials:true');
    else if(o.reflectionBounces>1||o.reflectionLayers||o.rayRoughSamples||o.rayMediumDepth)
      fail('rayHitCache','requires one reflection segment without layers, rough samples or nested media');
  }
  if(d.k==='cinema'&&o.rayCloudGaps===true&&o.rayCloud!==true)
    fail('rayCloudGaps','requires rayCloud:true');
  if(d.k==='cinema'&&o.rayCloud===true&&o.rayMaterials!==true)
    fail('rayCloud','requires rayMaterials:true and a cloud declaration');
  if(o.rayMaterials&&o.rayTriangles===0)fail('rayTriangles','must be positive with rayMaterials');
  if(o.gamut&&!['srgb','display-p3'].includes(o.gamut))fail('gamut','expects srgb or display-p3');
  if(o.curve&&!['aces','linear','reinhard'].includes(o.curve))fail('curve','expects aces, linear or reinhard');
  for(const k of ['rotations','scales'])if(o[k]&&!o.mesh)fail(k,'requires a mesh');
  if(o.contactLimit&&!(o.collision>0))fail('contactLimit','requires a positive collision distance');
  if(o.contactLimit&&o.positions)fail('contactLimit','needs simulated positions; use std/contacts for a custom storage integrator');
  if(o.radii&&o.mesh)fail('radii','applies to points only');
  if(o.field&&(!Array.isArray(o.dims)||o.dims.some(n=>!Number.isInteger(n)||n<1)))fail('dims','requires three positive integers');
  if(Array.isArray(o.fieldExtent)&&o.fieldExtent.some(v=>v<=0))fail('fieldExtent','must be positive');
  if(Array.isArray(o.color)&&o.color.length===4&&(o.color[3]<0||o.color[3]>1))fail('color','alpha must be in [0,1]');
  if(o.emitter==='surface'&&!o.surface)fail('surface','needs a triangle list');
  if(o.emitter&&!['box','sphere','point','ring','surface'].includes(o.emitter))fail('emitter','is not a supported emitter');
  if(o.pauseKey&&!/^(Space|Key[A-Z]|Digit[0-9])$/.test(o.pauseKey))fail('pauseKey','expects a physical key code');
  if((o.baseId??1)+(o.count??100000)>4294967296)fail('baseId','overflows the point ID space');
  return o;
}
