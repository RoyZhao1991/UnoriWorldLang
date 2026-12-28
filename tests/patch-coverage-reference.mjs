// Geometry-only reference for the courtyard's indexed Branch draw. It does
// not use the renderer, GPU, shader instrumentation or a captured answer.
// The view matrix and baked mesh come from the same WL program as the draw.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ROOT} from './util.mjs';

const width=1280,height=720;
// Conventional 4x sample pattern in sixteenths of a pixel, top-left origin.
// It is an explicit assumption of this reference, not a promise that every
// adapter uses these positions or this sample order.
const offsets=[[6,2],[14,6],[2,10],[10,14]];
export function coveragePoints(moved=false){
  return moved?[[22,198],[214,442]]:[
    [28,145],[32,157],[27,146],[25,148],[24,149],[23,150],[23,151],[25,151],[37,157],
    [45,162],[36,157],[39,157],[29,144],[29,153]
  ];
}

function load(){
  const c=compile(join(ROOT,'examples/courtyard/main.wl'),{portable:false});
  const mod=new WebAssembly.Module(c.wasm);
  const section=k=>WebAssembly.Module.customSections(mod,'world.'+k)[0];
  const Index=c.meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  return {c,vertices:new Float32Array(section('vertices')),indices:new Index(section('indices'))};
}

function orient(a,b,x,y){return (b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);}
function length(a,b){return Math.hypot(b.x-a.x,b.y-a.y);}
function project(matrix,point){
  const row=i=>Math.fround(matrix[i]*point[0]+matrix[i+1]*point[1]+matrix[i+2]*point[2]+matrix[i+3]);
  const w=row(12),z=row(8)/w;
  // Only X/Y viewport clipping is immaterial at the interior samples.
  assert.ok(w>0&&z>0&&z<=1,'unexpected near-plane clipping');
  return {x:width*(1+row(0)/w)/2,y:height*(1-row(4)/w)/2,z,invW:1/w};
}

// Reverse-Z is affine in screen space. View depth is the reciprocal
// of interpolated 1/w at the fragment centre, even when only one sample
// was covered. These predictions do not use any measured pixel values.
export function sampleDepths(scene,query){
  const {x,y,groups}=query;
  return offsets.map(([dx,dy],i)=>{
    const hit=groups.find(g=>g.mask&(1<<i));
    if(!hit)return null;
    const {a,b,c,area}=scene.triangles.find(t=>t.batch===hit.batch&&t.face===hit.face);
    const interpolate=(k,X,Y)=>(orient(b,c,X,Y)*a[k]+orient(c,a,X,Y)*b[k]+orient(a,b,X,Y)*c[k])/area;
    return {device:interpolate('z',x+dx/16,y+dy/16),view:1/interpolate('invW',x+.5,y+.5)};
  });
}

let baked;
export function courtyardScene(moved=false){
  assert.equal(typeof moved,'boolean');
  const {c,vertices,indices}=baked??=load();
  const p=instantiate(c),{i32,f32,meta}=p;
  const at=k=>meta.layout[k].addr/4;
  p.init();
  for(let i=0;i<60;i++)p.tick();
  const keys=moved?['Space','KeyM','KeyM','KeyG','KeyM','KeyM','KeyL','KeyL']:['Space','KeyG','KeyM','KeyM','KeyG'];
  for(const k of keys){p.key(k,1);p.key(k,0);p.tick();p.view(0,width,height);}
  if(moved){
    const unit=height/2;
    p.pointer(1,-140/unit,60/unit,0,0,0);
    p.pointer(0,160/unit,-130/unit,300/unit,-190/unit,0);
    p.pointer(2,160/unit,-130/unit,0,0,0);
    p.tick();p.tick();p.view(0,width,height);
  }
  const matrix=f32.subarray(at('frame'),at('frame')+16);
  const triangles=[],draws=[];
  for(const [batch,{mesh:id,mat}] of meta.batches.entries()){
    const mesh=meta.meshes[id];
    // The procedural trunk uses a separate GPU surface. Branch is split
    // into several indexed pages, each with its own local triangle IDs.
    if(mesh.grids||meta.materials[mat].name!=='Bark')continue;
    for(let lod=0;lod<mesh.lods.length;lod++){
      const slot=batch*meta.lodLevels+lod,count=i32[at('count')+slot];
      if(!count)continue;
      const visible=i32[at('first')+slot],instance=i32[at('visible')+visible];
      const base=at('insts')+16*instance;
      // Fail closed if an edit introduces rotation, scale or morphing.
      assert.equal(count,1);assert.equal(lod,0);assert.equal(f32[at('morph')+visible],0);
      assert.deepEqual(Array.from(f32.subarray(base+4,base+11)),[0,0,0,1,1,1,1]);
      const [start,n]=mesh.lods[lod];
      draws.push({id,batch,visible,instance,start,n});
      const projected=[];
      function vertex(j){
        const k=mesh.base+indices[start+j];
        return projected[k]??=project(matrix,[0,1,2].map(d=>Math.fround(vertices[8*k+d]+f32[base+d])));
      }
      for(let i=0;i<n;i+=3){
        const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
        // Front-facing triangles have negative signed area after y inversion.
        const area=orient(a,b,c.x,c.y);
        if(area<0)triangles.push({a,b,c,area,batch,face:i/3});
      }
    }
  }
  assert.ok(draws.length&&triangles.length);
  return {state:p.hash(),width,height,draws,triangles};
}

// See also the sample-position assumption above. Report proximity to edges
// rather than silently relying on a particular fixed-point rounding or a
// top-left tie rule. The 1/256 px guard flags sensitive queries, not a
// tolerance on the mask or on any colour/depth value. Ties in f32 depth
// are ambiguous as well. A null face means no indexed Branch coverage,
// never a claim that another material did not draw at that position.
export function coverageAt(scene,x,y){
  assert.ok(Number.isInteger(x)&&x>=0&&x<scene.width);
  assert.ok(Number.isInteger(y)&&y>=0&&y<scene.height);
  const groups=new Map(),guard=1/256;
  let uncertain=false,clearance=Infinity;
  const faces=offsets.map(([dx,dy],sample)=>{
    const X=x+dx/16,Y=y+dy/16;
    let best=null,depth=-Infinity;
    for(const t of scene.triangles){
      const {a,b,c,area}=t;
      const u=orient(b,c,X,Y),v=orient(c,a,X,Y),w=orient(a,b,X,Y);
      const margin=Math.min(-u/length(b,c),-v/length(c,a),-w/length(a,b));
      clearance=Math.min(clearance,Math.abs(margin));
      if(margin<0)continue;
      const z=Math.fround((u*a.z+v*b.z+w*c.z)/area);
      if(z===depth)uncertain=true;
      if(z>depth){depth=z;best=t;}
    }
    if(!best)return null;
    const {batch,face}=best;
    if(!groups.has(best))groups.set(best,{batch,face,mask:0});
    groups.get(best).mask|=1<<sample;
    return face;
  });
  const rows=[...groups.values()].sort((a,b)=>a.mask-b.mask);
  const masks=rows.map(g=>g.mask);
  return {x,y,faces,masks,groups:rows,uncertain:uncertain||clearance<=guard,clearance};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  for(const moved of [false,true]){
    const scene=courtyardScene(moved);
    const points=coveragePoints(moved).map(([x,y])=>coverageAt(scene,x,y));
    console.log(JSON.stringify({moved,state:scene.state,draws:scene.draws,points}));
  }
}
