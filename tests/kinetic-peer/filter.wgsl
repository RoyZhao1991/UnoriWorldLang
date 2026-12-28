varying coords:vec2f;
var contactMap:texture_2d<f32>;
var contactMapSampler:sampler;
@fragment fn main(input:FragmentInputs)->FragmentOutputs{
  let center=textureLoad(contactMap,vec2i(input.position.xy),0).rg;
  let spacing=(4./3.)/vec2f(textureDimensions(contactMap));
  let sigma=1./(.02+.04*center.y);
  var weight=4.0004;
  var sum=weight*center.x;
  for(var i=0;i<9;i++){
    if(i==4){continue;}
    let p=vec2f(f32(i%3-1),f32(i/3-1));
    let tap=textureSampleLevel(contactMap,contactMapSampler,input.coords+p*spacing,0.).rg;
    let edge=exp(-abs(tap.y-center.y)*sigma)+.0001;
    let k=edge*((2.+abs(p.x))*(2.+abs(p.y)));
    sum+=tap.x*k;
    weight+=k;
  }
  fragmentOutputs.color=vec4f(sum/weight,center.y,0.,1.);
}
