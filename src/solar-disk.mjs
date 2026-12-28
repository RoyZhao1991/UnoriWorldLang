// Uniform radiance over a spherical cap. Integrate in (cos theta, phi),
// with the axial irradiance held fixed as the angular diameter varies.
// Both refracted and straight parts of a connection use the same ray.
// An emitter sample and a root-search seed are different dimensions.
export const solarNodes=16;
// Blend complete disk estimates to preserve cancellation between rings.
// Both tangent frames are well conditioned throughout this overlap.
export const solarCharts=Object.freeze([.875,.925]);

export function diskQuadrature(){
  const n=solarNodes/2,table=[];
  for(const side of [-1,1]){
    // Two equal-weight Gaussian nodes in the cosine coordinate.
    const u=.5+side*.5/Math.sqrt(3);
    for(let i=0;i<n;i++){
      const phi=(i+side*.25)*2*Math.PI/n;
      table.push([Math.cos(phi),Math.sin(phi),u]);
    }
  }
  return table;
}

export function diskLighting(charts){
  // A convex combination of two complete rules is bounded by their
  // estimates for any integrand. Each retains its own 16-node footprint.
  const prepare=charts?`let latitude=abs(axisSun.z);
        let part=smoothstep(${charts[0]},${charts[1]},latitude);
        let blend=solarChartActive&&tangentSun>0.&&part>0.&&part<1.;
        let count=select(lightCount,${2*solarNodes}u,blend);
        `:'';
  const choose=charts?`let second=lightIndex>=${solarNodes}u;
          let diskWeight=sampleWeight*select(1.,select(1.-part,part,second),blend);
          `:'';
  const samples=diskQuadrature().map(p=>'vec3f('+p.map(x=>x.toFixed(12)).join(',')+')');
  // F[25].x = tan(angular diameter / 2). Computing 1-cos from
  // sin²/(1+cos) keeps even a very narrow solar disk distinguishable.
  return `let tangentSun=select(0.,F[25].x,solarDiskActive);
        let axisSun=F[8].xyz;
        let cosEdge=inverseSqrt(1.+tangentSun*tangentSun);
        let sinEdge=tangentSun*cosEdge;
        let capHeight=sinEdge*sinEdge/(1.+cosEdge);
        let lightCount=select(1u,${solarNodes}u,tangentSun>0.);
        let ${charts?'sampleWeight':'diskWeight'}=2./(f32(lightCount)*(1.+cosEdge));
        ${prepare}let poleSun=select(vec3f(0.,0.,1.),vec3f(0.,1.,0.),${charts?'!blend&&latitude>.9':'abs(axisSun.z)>.9'});
        let eastSun=unit(cross(poleSun,axisSun));
        let northSun=cross(axisSun,eastSun);${charts?`
        let eastY=unit(cross(vec3f(0.,1.,0.),axisSun));
        let northY=cross(axisSun,eastY);`:''}
        let diskPattern=array<vec3f,${solarNodes}>(${samples.join(',')});
        for(var lightIndex=0u;lightIndex<${charts?'count':'lightCount'};lightIndex++){
          ${choose}var sun=axisSun;
          if(tangentSun>0.){
            let node=diskPattern[${charts?`lightIndex%${solarNodes}u`:'lightIndex'}];
            let offset=node.z*capHeight;
            let radius=sqrt(offset*(2.-offset));${charts?`
            let east=select(eastSun,eastY,second);
            let north=select(northSun,northY,second);`:''}
            sun=unit((1.-offset)*axisSun+radius*(${charts?'east':'eastSun'}*node.x+${charts?'north':'northSun'}*node.y));
          }
        `;
}

// Near a simple fold the map transverse to a regular direction is
// y = s*t + k*t²/2. The two singular densities are locally integrable.
// Estimate |distance to the fold| = s²/(2|k|). One angular element
// occupies pi*r²/N, equivalent to width w=pi*r/(2N) across a diameter.
// Within six widths, replace t^(-1/2) by a nonnegative cubic P(t) with
// P(0)=0, P(1)=1, P'(1)=-1/2, integral(0,1)=2. This preserves the mass
// of an isolated quadratic fold and joins the original density smoothly.
// The shader already divides by the Jacobian, so apply P(t)*sqrt(t).
// This is a local model. It cannot recover roots that were never found.
export const foldDensity=Object.freeze([17.5,-31.5,15]);
export function diskFootprint(charts){
  const [a,b,c]=foldDensity;
  return `override solarDiskActive:bool=true;${charts?'\noverride solarChartActive:bool=true;':''}
fn solarCell(x:vec3f,d:vec3f,u:vec3f,v:vec3f,g:array<vec3f,2>,area:f32,
    path:ptr<function,SolarPath>)->f32{
  let radius=F[25].x;
  if(!solarDiskActive||radius<=0.){return 1.;}
  let flip=dot(g[0],g[0])<dot(g[1],g[1]);
  let a=select(g[0],g[1],flip);
  let b=select(g[1],g[0],flip);
  let major=length(a);
  let s=area/major;
  let out=(*path).outDir;
  let weak=unit(cross(out,a));
  let tangent=select(v,u,flip)-select(u,v,flip)*(dot(b,a)/dot(a,a));
  let h=.00390625;
  let lo=rayProbe(x,unit(d-h*tangent),path);
  let hi=rayProbe(x,unit(d+h*tangent),path);
  if(dot(lo,hi)<.9){return 1.;}
  let k=abs(dot(weak,(hi-out)+(lo-out)))/(h*h);
  let edge=inverseSqrt(1.+radius*radius);
  let w=radius*edge*(1.5707963268/${solarNodes}.);
  let span=2.*k*(6.*w);
  if(s*s>=span){return 1.;}
  let t=(s*s)/span;
  return sqrt(t)*t*(${a}+t*(${c.toFixed(1)}*t-${-b}));
}
`;
}
