// Emit the residual and its two derivatives from the very same polynomial.
// The chart index covers forward images, independent of query count or scene.
export function inverseKernel({degree,records,capacity,count,bins,nx,ny,domain,nativeWidth}){
  const rows=[];
  const dims=nativeWidth===2?2:4;
  const pair=(u,v)=>'vec2f('+[u,v].map(x=>String(Math.fround(x))+'f').join(',')+')';
  const encode=nativeWidth?`
    var value=hits[j];
    if(j<n){
      let cell0=owner(u32(value.x));
      let unit=(cell0+.5*(1.+value.yz))/vec2f(${nx}.,${ny}.);
      let position=mix(${pair(domain[0],domain[2])},${pair(domain[1],domain[3])},unit);
      value=vec4f(position,value.w,1.);
    }
    dst[off+1u+j]=value;`:'dst[off+1u+j]=hits[j];';
  function term(j,i){
    const n=j*(degree+1)+i-1;
    return n<0?'vec2f(0.)':'atlas[b+'+(5+(n>>1))+'u].'+(n%2?'zw':'xy');
  }
  for(let j=degree;j>=0;j--){
    rows.push('  a='+term(j,degree)+'; da=vec2f(0.);');
    for(let i=degree-1;i>=0;i--)
      rows.push('  da=da*z.x+a; a=a*z.x+'+term(j,i)+';');
    rows.push('  dy=dy*z.y+v; v=v*z.y+a; dx=dx*z.y+da;');
  }
  return `@group(0) @binding(1) var<storage,read_write> dst:array<vec4f>;
@group(0) @binding(2) var<storage,read> atlas:array<vec4f>;
@group(0) @binding(3) var<storage,read> targets:array<vec${dims}f>;
fn owner(t:u32)->vec2f{return vec2f(f32(t%${nx}u),f32(t/${nx}u));}
struct Jet { r:vec2f, dx:vec2f, dy:vec2f }
fn evaluate(b:u32,z:vec2f,p:vec2f)->Jet{
  var a=vec2f(0.); var da=a; var v=a; var dx=a; var dy=a;
${rows.join('\n')}
  return Jet(v-p,dx,dy);
}
fn normInf(z:vec2f)->f32{return max(abs(z.x),abs(z.y));}
fn wedge(a:vec2f,b:vec2f)->f32{return a.x*b.y-a.y*b.x;}
fn startPoint(j:u32)->vec2f{
  let seeds=array<vec2f,9>(vec2f(0.),vec2f(-1.,-1.),vec2f(1.,1.),vec2f(1.,-1.),
     vec2f(-1.,1.),vec2f(0.,-1.),vec2f(0.,1.),vec2f(-1.,0.),vec2f(1.,0.));
  return seeds[j];
}
@compute @workgroup_size(64) fn run(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=${count}u){return;}
  let off=id.x*${capacity+1}u;
  let p=${dims===2?'vec4f(targets[id.x],0.,0.)':'targets[id.x]'};
  ${nativeWidth===4?'let queryPoint=p.xy+p.zw; ':''}let domain=atlas[0];
  let cell=vec2u(clamp((${nativeWidth===4?'queryPoint':'p.xy'}-domain.xy)*domain.zw,vec2f(0.),vec2f(${bins-1}.)));
  let range=vec2u(atlas[1u+cell.x+cell.y*${bins}u].xy);
  var n=0u; var overflow=0u;var attempts=0u;var critical=0u;
  var hits:array<vec4f,${capacity}>;
  var radii:array<f32,${capacity}>;
  for(var k=0u;k<range.y;k++){
    let slot=range.x+k;
    let tile=u32(atlas[slot/4u][slot%4u]);
    let b=u32(atlas[1u].z)+tile*${records}u;
    let ext=atlas[b];
    if(any(${nativeWidth===4?'queryPoint':'p.xy'}<ext.xz)||any(${nativeWidth===4?'queryPoint':'p.xy'}>ext.yw)){continue;}
    let center=atlas[b+1u];
    // Round the high displacement before applying the low anchor. These
    // bounds follow from the forward-image test and cannot clip a valid p.
    let high=clamp(p.xy-center.xy,ext.xz-center.xy,ext.yw-center.xy);
    let local=high+(p.zw-center.zw);
    let chart=atlas[b+2u];
    let inverseRows=atlas[b+3u];
    let limits=atlas[b+4u];
    if(limits.x>0.){
      let a=inverseRows.xz*local.x;
      let d=inverseRows.yw*local.y;
      let rounding=.000004*(abs(a)+abs(d)+limits.xy);
      if(any(abs(a+d)>limits.xy+rounding)){continue;}
    }
    let regular=chart.z!=0.;
    let first=n;
    var covered=false;
    // On a regular halo the original interval Jacobian proves that
    // there is at most one root. An injective cell may own the same
    // solution as its neighbor, even if both rounded iterates lie inside.
    if(regular){
      let current=owner(tile);
      for(var h=0u;h<n;h++){
        let prior=hits[h];
        let relative=prior.yz+2.*(owner(u32(prior.x))-current);
        if(normInf(relative)<1.0009765625 && (prior.w>0.)==(chart.z>0.)){
          covered=true;break;
        }
      }
    }
    if(covered){continue;}
    if(!regular){critical++;}
    for(var j=0u;j<9u;j++){
      var z=startPoint(j);
      attempts++;
      for(var iter=0u;iter<32u;iter++){
        let f=evaluate(b,z,local);
        let det=wedge(f.dx,f.dy);
        if(!(abs(det)>1.e-32)){break;}
        let diff=vec2f(wedge(f.r,f.dy),wedge(f.dx,f.r))/det;
        // Bound movement by local inverse conditioning and curvature.
        // A weak axis may oscillate by multiple ulps after the residual
        // reaches the rounding floor. Return an actual evaluated point.
        let c=max(abs(f.dy.x)+abs(f.dy.y),abs(f.dx.x)+abs(f.dx.y));
        let radius=.75*abs(det)/max(1.e-30,c*chart.w);
        let floorR=2.4e-7*max(normInf(local),max(normInf(f.dx),normInf(f.dy)));
        let settled=iter>=4u && normInf(diff)<min(.002*radius,1.e-4) && normInf(f.r)<floorR;
        if(settled || (normInf(diff)<2.e-6 && normInf(f.r)<1.e-6*max(normInf(local),max(normInf(f.dx),normInf(f.dy))))){
          if(regular){
            let pos=owner(tile);
            if(any(z<select(vec2f(-1.000016),vec2f(-1.),pos==vec2f(0.))) ||
               any(z>select(vec2f(1.000016),vec2f(1.),limits.zw>vec2f(0.)))){break;}
          }else if(any(abs(z)>vec2f(1.)) ||
             (z.x==1.&&limits.z==0.) || (z.y==1.&&limits.w==0.)){break;}
          // The inverse row norm and a bound on the polynomial Hessian
          // give a local separation scale. Never join across orientation.
          var duplicate=false;
          // When the new chart is critical there may be other solutions.
          // Check the reverse inclusion against previous regular halos
          // per candidate, without suppressing the rest of this chart.
          if(!regular && normInf(z)>.998){
            for(var h=0u;h<first;h++){
              let old=hits[h];
              let other=u32(old.x);
              let neighbor=z+2.*(owner(tile)-owner(other));
              if(normInf(neighbor)<1.0009765625 && (old.w>0.)==(det>0.)){
                let orientation=atlas[u32(atlas[1u].z)+other*${records}u+2u].z;
                if(orientation*det>0.){duplicate=true;break;}
              }
            }
          }
          for(var h=first;h<n;h++){
            let old=hits[h];
            if((old.w>0.)==(det>0.) && normInf(old.yz-z)<min(radius,radii[h])){duplicate=true;break;}
          }
          if(!duplicate){
            if(n<${capacity}u){
              hits[n]=vec4f(f32(tile),z,det/(chart.x*chart.y));
              radii[n]=radius;n++;
            }else{overflow++;}
          }
          break;
        }
        // A nearly singular inverse may oscillate at the evaluation floor.
        // Dampen only there and permit more refinement under the same
        // residual and step bounds. Unsettled far points do not qualify.
        if(iter>=15u && (regular || normInf(f.r)>floorR)){break;}
        let next=z-select(diff,diff*.5,iter>=8u && normInf(f.r)<floorR);
        if(normInf(next)<1.4){z=next;continue;}
        if(regular||iter>0u){break;}
        // The undamped step can leave a critical chart even when that
        // chart contains several roots. Correct the observable component
        // first, retaining the seed along the nearly singular direction.
        let scale=dot(f.dx,f.dx)+dot(f.dy,f.dy);
        z-=vec2f(dot(f.dx,f.r),dot(f.dy,f.r))/scale;
        if(!(normInf(z)<1.4)){break;}
      }
      if(regular&&n>first){break;}
    }
  }
  dst[off]=vec4f(f32(n),f32(overflow),f32(attempts),f32(critical));
  for(var j=0u;j<${capacity}u;j++){${encode}}
}`;
}
