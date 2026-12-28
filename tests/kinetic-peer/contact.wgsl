varying coords:vec2f;
uniform cameraX:vec4f;
uniform cameraY:vec4f;
uniform cameraZ:vec4f;
var distanceMap:texture_2d<f32>;
fn depthAt(x:vec2i)->f32{
  let pair=textureLoad(distanceMap,x,0).rg;
  return pair.x+pair.y;
}
@fragment fn main(input:FragmentInputs)->FragmentOutputs{
  let size=vec2f(textureDimensions(distanceMap));
  let center=floor(input.coords*size);
  let pixel=vec2i(center);
  let depth=depthAt(pixel);
  var factor=1.;
  if(depth<150.){
    let ndc=((center+.5)/size)*vec2f(2.,-2.)+vec2f(-1.,1.);
    let h=uniforms.cameraX.xyz;
    let v=uniforms.cameraY.xyz;
    let direction=uniforms.cameraZ.xyz+h*ndc.x+v*ndc.y;
    let dx=(2./size.x)*h;
    let dy=(-2./size.y)*v;
    let limit=vec2i(size)-1;
    // Select one-sided finite differences on the same surface at discontinuities.
    let x0=depthAt(max(pixel-vec2i(1,0),vec2i(0)));
    let x1=depthAt(min(pixel+vec2i(1,0),limit));
    let y0=depthAt(max(pixel-vec2i(0,1),vec2i(0)));
    let y1=depthAt(min(pixel+vec2i(0,1),limit));
    let right=abs(x1-depth)<abs(x0-depth);
    let top=abs(y0-depth)<abs(y1-depth);
    let u=dx*select(x0,x1,right)+direction*select(depth-x0,x1-depth,right);
    let w=direction*select(depth-y1,y0-depth,top)-dy*select(y1,y0,top);
    let normal=normalize(cross(u,w));
    let radius=clamp(.06*depth,.35,1.6);
    let scale=size.y*min(.15,.5*(radius/(depth*length(v))));
    let jitter=fract(52.9829189*fract(dot(input.position.xy,vec2f(.06711056,.00583715))))*6.2831853;
    let a=scale*vec2f(cos(jitter),sin(jitter));
    let b=scale*vec2f(-sin(jitter),cos(jitter));
    var sum=0.;
    let cutoff=1./(1.2*radius);
    for(var i=0;i<10;i++){
      let sampleXY=clamp(center+round(a*offsets[i].x+b*offsets[i].y),vec2f(0.),size-1.);
      let z=depthAt(vec2i(sampleXY));
      let shift=sampleXY-center;
      let delta=direction*(z-depth)+(dx*shift.x+dy*shift.y)*z;
      let q=dot(delta,delta);
      let inv=inverseSqrt(max(q,1e-8));
      let visibility=1.-smoothstep(0.,1.,q*inv*cutoff-1./3.);
      sum+=max(0.,dot(normal,delta)*inv-.12)*visibility;
    }
    factor=mix(clamp(1.-sum*.2,0.,1.),1.,smoothstep(90.,150.,depth));
  }
  fragmentOutputs.color=vec4f(factor,min(depth,60000.),0.,1.);
}
