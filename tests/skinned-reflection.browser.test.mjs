import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';

const file=new URL('../acceptance/07/skinned-reflection.wl',import.meta.url);
const rig=JSON.parse(readFileSync(new URL('../examples/imported/mesh2.wlrig',import.meta.url),'utf8'));
const w=320,h=180,rest=[0,0,0],long=[0,0,1],bent=[0,.84,1],left=[.63,.84,1],right=[-.61,-.74,.42];
const inputs=([turn,bend,extend])=>({animate:false,turn,bend,extend});

// This fixture has one bone per vertex, one X hinge and a Z pivot.
// Use the source mesh directly, without the compiled section, pose solver,
// ray collector or BVH. Rasterize into the virtual camera behind the panel.
function reference([turn,bend,extend]){
  const C=Math.cos(turn),S=Math.sin(turn),c=Math.cos(bend),s=Math.sin(bend);
  const pivot=rig.joints[1].pivot[1];
  const delta=new Map(rig.targets[0].deltas.map(([i,,dy])=>[i,dy]));
  const vertices=rig.weights.map(([[joint]],j)=>{
    let [x,y,z]=rig.positions.slice(3*j,3*j+3);
    let [nx,ny,nz]=rig.normals.slice(3*j,3*j+3);
    const local=y;
    y+=extend*(delta.get(j)??0);
    if(joint===1){
      [y,z]=[pivot+c*(y-pivot)-s*z,s*(y-pivot)+c*z];
      [ny,nz]=[c*ny-s*nz,s*ny+c*nz];
    }
    // Camera at z=2, mirror at zero, origin bias .004, object at z=10.
    const invZ=1/(11.996+1.25*z);
    return {x:w/2+810*invZ*1.25*(C*x-S*y),y:h/2-810*invZ*(1.25*(S*x+C*y)-1.08),
      invZ,local,nx:C*nx-S*ny,ny:S*nx+C*ny,nz};
  });
  const depth=new Float64Array(w*h),rgb=new Float64Array(3*w*h),stable=new Uint8Array(w*h);
  const edge=(a,b,x,y)=>(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);
  for(let i=0;i<rig.indices.length;i+=3){
    const [a,b,d]=rig.indices.slice(i,i+3).map(id=>vertices[id]);
    const area=edge(a,b,d.x,d.y);
    if(Math.abs(area)<1e-9)continue;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let A=edge(b,d,x+.5,y+.5)/area,B=edge(d,a,x+.5,y+.5)/area,D=1-A-B;
      const margin=Math.min(A,B,D);
      if(margin<0)continue;
      A*=a.invZ;B*=b.invZ;D*=d.invZ;
      const k=y*w+x,z=A+B+D;
      if(z<depth[k])continue;
      depth[k]=z;stable[k]=Number(margin>.035);
      const blend=name=>(A*a[name]+B*b[name]+D*d[name])/z;
      const nx=blend('nx'),ny=blend('ny'),nz=blend('nz');
      rgb[3*k]=.45+.37*ny/Math.hypot(nx,ny,nz);
      rgb[3*k+1]=.11+.5*blend('local');
      rgb[3*k+2]=.95;
    }
  }
  return {depth,rgb,stable};
}

const linear=n=>n<=10?n/(255*12.92):((n/255+.055)/1.055)**2.4;
function compare(t,pose,image,release){
  const {depth,rgb,stable}=reference(pose);
  let expected=0,overlap=0,union=0,channels=0,error=0,outliers=0;
  for(let k=0;k<w*h;k++){
    const hit=image[4*k+2]>170;
    if(depth[k])expected++;
    if(hit||depth[k])union++;
    if(!hit||!depth[k])continue;
    overlap++;
    if(!stable[k]||release)continue;
    for(let j=0;j<3;j++){
      const diff=Math.abs(linear(image[4*k+j])-rgb[3*k+j]);
      error+=diff;channels++;
      if(diff>.015)outliers++;
    }
  }
  const iou=overlap/union;
  t.diagnostic(JSON.stringify({release,pose,expected,iou,channels,outliers,meanError:channels?error/channels:null}));
  assert.ok(expected>1300&&iou>.995,'mirror silhouette differs from projected posed mesh');
  if(!release){
    assert.ok(channels>2800);
    assert.ok(outliers/channels<.001&&error/channels<.003,'normal and bind-space material channels');
  }
}

test('07.03 independent mirror projections distinguish morph, hinge and pivot edits',()=>{
  let prev;
  for(const pose of [rest,long,bent,left,right]){
    const {depth,stable}=reference(pose);
    assert.ok(stable.reduce((n,v)=>n+v,0)>1000);
    if(prev)assert.ok(depth.reduce((n,v,i)=>n+Number(Boolean(v)!==Boolean(prev[i])),0)>300);
    prev=depth;
  }
});

test('07.03 a culled skinned Surface follows WL pose and morph edits, rebuilds once per change and replays',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    let builds;
    const frame=async(pose,changed=true)=>{
      await p.ev(`wl.io.write(${JSON.stringify(inputs(pose))});wl.step(1)`);
      const a=await p.pixels();
      const info=await p.ev('({visible:wl.stats().views[0].instances,triangles:wl.world.cinema.stats.rayTriangles,builds:wl.world.cinema.stats.rayBuilds,errors:wl.renderer.errors})');
      assert.deepEqual(info.errors,[]);
      assert.equal(info.visible,1,'only the panel is in the primary visibility list');
      assert.equal(info.triangles,22,'two mirror faces plus the 20 off-camera faces');
      if(builds!==undefined)assert.equal(info.builds,builds+Number(changed));
      builds=info.builds;
      compare(t,pose,a,false);
      return a;
    };
    const initial=await frame(rest);
    assert.deepEqual(await frame(rest,false),initial);
    await frame(long);
    await frame(bent);
    const turned=await frame(left);
    await frame(right);
    assert.deepEqual(await frame(left),turned);
    assert.deepEqual(await frame(rest),initial);
  });
});

test('07.03 offline release reflects skinned poses through public WL ports and screenshots',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.equal(await p.ev('!wl.prog && document.getElementById("trap").hidden'),true);
    for(const pose of [rest,long,bent,right,rest]){
      await p.ev(`wl.io.write(${JSON.stringify(inputs(pose))})`);
      assert.ok(await p.until(`wl.io.read().applied.every((v,k)=>Math.abs(v-${JSON.stringify(pose)}[k])<1e-5)`));
      await p.ev('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
      const frame=png(await p.shot());
      assert.deepEqual([frame.width,frame.height],[w,h]);
      compare(t,pose,frame.rgba,true);
    }
  },true);
});
