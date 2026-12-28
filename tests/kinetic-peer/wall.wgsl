uniform cameraX:vec4f;
uniform cameraY:vec4f;
uniform cameraZ:vec4f;
varying coords:vec2f;
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  let screen=input.coords*vec2f(2.,-2.)+vec2f(-1.,1.);
  let d=normalize(uniforms.cameraZ.xyz+uniforms.cameraX.xyz*screen.x+uniforms.cameraY.xyz*screen.y);
  let wall=studio(d)*.28;
  let mirror=floorTile(d)+studio(vec3f(d.x,-d.y,d.z))*.078;
  fragmentOutputs.fragData0=vec4f(mix(mirror,wall,smoothstep(-.18,-.1,d.y)),1.);
  fragmentOutputs.fragData1=vec4f(62016.,0.,0.,0.);
}
