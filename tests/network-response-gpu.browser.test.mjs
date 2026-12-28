import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';

const lanes=67;
const source=`
use phys from "std/fermat"
// The second derivative must carry the imported guard through this
// user function even if negative thickness would disappear under squaring.
@potential fn segment(x:f32,n:f32,d:f32)->f32{return phys.path(x,n,d)}
network path(u:f32,v:f32,n:f32,d:f32,e:f32){
  fixed a=u
  fixed b=v
  node seam
  potential first(a,seam)=phys.path(1.5*n,d)
  potential second(seam,b)=segment(1.125*n,e)
  solve seam,first
}
@equation fn harden(dx:f32,k:f32,trim:f32)->f32{return dx*(dx*dx+k)+trim}
network support(base:f32,anchor:f32,k:f32,trim:f32,q:f32){
  fixed ground=base
  fixed rail=anchor
  node x
  response spring(x,ground)=harden(k,trim)
  link guide(x,rail)=0.5
  inject x=q
  solve x,spring
}

storage rays:[vec4;${lanes}]
compute measure(i,step,_dt) tick -> rays {
  let lane=i+step*19
  let u=f32(lane%13-6)/8.0
  let r=f32(1+lane%5)/8.0
  let s=f32(1+lane%7)/8.0
  let n=f32(8+lane%9)/8.0
  let signX=f32(lane%3-1)
  let v=u+signX*(3.0*r+4.0*s)
  let b=path(u,v,if lane%17==0 {-n} else {n},4.0*r,if lane%17==1 {if lane%2==0 {-3.0*s} else {0.0}} else {3.0*s})
  return vec4(b.seam,b.first,b.residual,f32(b.status))
}

storage springs:[vec4;${lanes}]
compute deform(i,step,_dt) tick -> springs {
  let lane=i+step*19
  let base=f32(lane%9-4)/4.0
  let anchor=f32(lane%7-3)/4.0
  let trim=f32(lane%5-2)/8.0
  let q=f32(lane%23-11)/4.0
  let k=f32(1+lane%11)/4.0
  let b=support(base,anchor,k,trim,q)
  return vec4(b.x,b.spring,b.residual,f32(b.status))
}
`;

test('WebGPU response laws: moving Snell interfaces, invalid geometry and a custom nonlinear support',async t=>{
  const run=await harness(t);
  await run(source,async(page,read)=>{
    const info=await page.ev('wl.renderer.info');
    assert.equal(info.fallback,false,'a hardware WebGPU adapter is required');
    let optical=0,invalid=0,elastic=0,maxError=0,maxResidual=0;
    function check(record,position,current,label){
      const [x,f,residual,status]=record;
      assert.equal(status,0,label);
      const error=Math.max(Math.abs(x-position),Math.abs(f-current));
      assert.ok(error<3e-5,label+' error '+error);
      assert.ok(residual>=0&&residual<2e-5,label+' residual '+residual);
      maxError=Math.max(maxError,error);maxResidual=Math.max(maxResidual,residual);
    }
    for(let step=0;step<3;step++){
      await page.ev('wl.world.compute.tick(1/60);0');
      const rays=await read('rays'),springs=await read('springs');
      assert.equal(rays.length,4*lanes);assert.equal(springs.length,4*lanes);
      for(let i=0;i<lanes;i++){
        const j=i+step*19,where='step '+step+' lane '+i;
        const ray=rays.slice(i*4,i*4+4);
        if(j%17<2){
          assert.deepEqual(ray,[0,0,0,2],where);
          invalid++;
        }else{
          // Two 3-4-5 triangles. sin(theta) is respectively 3/5 and
          // 4/5, so the conserved magnitude is 1.5n*3/5 = 1.125n*4/5.
          const u=(j%13-6)/8,r=(1+j%5)/8,n=(8+j%9)/8,sign=j%3-1;
          check(ray,u+sign*3*r,-sign*.9*n,'ray '+where);
          optical++;
        }
        // z=x-base. Inverting z^3+a*z=b by the hyperbolic triple-angle
        // identity gives the unique solution for positive a.
        const base=(j%9-4)/4,anchor=(j%7-3)/4,trim=(j%5-2)/8,q=(j%23-11)/4;
        const a=(1+j%11)/4+.5,b=q-trim+.5*(anchor-base);
        const z=2*Math.sqrt(a/3)*Math.sinh(Math.asinh(.5*b*(3/a)**1.5)/3);
        check(springs.slice(i*4,i*4+4),base+z,q-.5*(base+z-anchor),'spring '+where);
        elastic++;
      }
    }
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    const record={source:createHash('sha256').update(source).digest('hex'),info,
      optical,invalid,elastic,maxError,maxResidual};
    t.diagnostic(JSON.stringify(record));
    if(process.env.WL_NETWORK_RESPONSE_GPU_REPORT)
      writeFileSync(process.env.WL_NETWORK_RESPONSE_GPU_REPORT,JSON.stringify(record,null,2)+'\n');
  });
});
