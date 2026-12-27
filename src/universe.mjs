import {createLineage} from '../runtime/lineage.js';
// World feature contracts. These use the same inert literal syntax as presentation.
export function worldOptions(d,diags) {
  const fail=(s,msg)=>diags.error('E0260',d.spans.get(s)??d.sp,d.k+(s?'.'+s:'')+' '+msg);
  const o=d.value;
  if(!o||typeof o!=='object'||Array.isArray(o)||d.file){ fail('','expects an inline record');return {}; }
  const rules={
    cinema:{rayTriangles:[0,131072],gi:[0,1],reflection:[0,1],contact:[0,1],scatter:[0,1],shutter:[0,2],focus:[.001,62000],aperture:[0,48],flare:[0,2],taa:[0,.98],exposure:[-12,12],contrast:[.25,4],saturation:[0,3],oit:'boolean'},
    universe:{pointSource:'string',records:'records',adaptive:'boolean',budgetMB:[1,8192],pauseKey:'string',inspect:'boolean'},
    cloud:{segments:[1,4],count:[1,1048576],seed:[0,4294967295],baseId:[1,4294967295],positions:'string',colors:'string',rotations:'string',scales:'string',radii:'string',data:'string',flags:'string',field:'string',dims:3,fieldOrigin:3,fieldExtent:3,fieldGain:[-1e6,1e6],emitter:'string',origin:3,extent:3,velocity:3,gravity:3,flow:3,color:4,
      surface:9,target:3,loop:'boolean',stagger:[0,1],delay:[0,1e9],restitution:[0,1],stiffness:[0,1e6],lodNear:[0,1e8],lodFar:[0,1e8],lodDensity:[0,1],additive:'boolean',frequency:[0,1e8],
      life:[0,1e9],radius:[.001,8192],spread:[0,1e8],attract:[-1e8,1e8],vortex:[-1e8,1e8],noise:[0,1e8],drag:[0,1e8],density:[0,1],trail:[0,1e6],collision:[0,1e8],mesh:9,scale:[.00001,1e9],spin:[-1e6,1e6]}
  }[d.k];
  for(const [k,v] of Object.entries(o)){
    const t=rules[k];
    if(!Object.hasOwn(rules,k))fail(k,'is unknown');
    else if(t==='records'){try{createLineage(v);}catch(e){fail(k,e.message);}}
    else if(typeof t==='number'){
      if(!Array.isArray(v)||!v.every(Number.isFinite)||!(t===9?v.length>0&&v.length%9===0:v.length===t||k==='color'&&v.length===3)) fail(k,'expects a numeric tuple or triangle list of width '+t);
    }else if(typeof t==='string'){
      if(typeof v!==t||v==='')fail(k,'expects '+t);
    }else if(!Number.isFinite(v)||v<t[0]||v>t[1]||(['count','baseId','seed','segments','rayTriangles'].includes(k)&&!Number.isInteger(v)))fail(k,'must be in '+t.join('..'));
  }
  for(const k of ['rotations','scales'])if(o[k]&&!o.mesh)fail(k,'requires a mesh');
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
