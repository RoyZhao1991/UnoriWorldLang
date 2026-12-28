fn grade(sourceHDR:texture_2d<f32>,distanceMap:texture_2d<f32>,aoMap:texture_2d<f32>,aoMapSampler:sampler,coords:vec2f,pixelCenter:vec2f)->vec4f{
  let at=vec2i(pixelCenter);
  let pair=textureLoad(distanceMap,at,0).rg;
  let depth=pair.x+pair.y;
  var c=textureLoad(sourceHDR,at,0).rgb;
  if(depth<150.){
    let uv=coords;
    let t=fract(uv*vec2f(textureDimensions(aoMap))-.5);
    let distance=textureGather(1,aoMap,aoMapSampler,uv);
    let bilinear=vec4f(1.-t.x,t.x,t.x,1.-t.x)*vec4f(t.y,t.y,1.-t.y,1.-t.y);
    let edge=exp(-abs(distance-depth)/(.04*depth+.02));
    let w=(bilinear+.001)*(edge+.0001);
    c*=dot(textureGather(0,aoMap,aoMapSampler,uv),w/dot(w,vec4f(1.)));
  }
  c=c/(1.+c);
  let s=select(1.055*pow(c,vec3f(1./2.4))-.055,c*12.92,c<vec3f(.0031308));
  let dither=fract(52.9829189*fract(dot(pixelCenter,vec2f(.06711056,.00583715))));
  return vec4f(s+(dither-.5)/255.,1.);
}
