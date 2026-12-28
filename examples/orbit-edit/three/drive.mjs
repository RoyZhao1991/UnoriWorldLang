// Babylon controller. Solve the periodic nonlinear spring balance in f32.
// The state stores angular position, d(torque)/dx, torque error, status
// and the update count. No WorldLang code or generated shaders are used.
export function drive(phase,k,fifth){
  const f=Math.fround,pi=f(Math.PI),tol=f(5e-7);
  const turns=f(phase/pi),load=f(turns-2*Math.floor(f(turns+1)/2));
  const torque=f(f(1+k)*load);
  let x=load;
  for(let i=0;i<=8;i++){
    // Differentiate x * (1 + k * power) with the selected even power.
    const square=f(x*x);
    const power=fifth?f(square*square):square;
    const gradient=fifth?f(4*x*square):f(2*x);
    const stiffness=f(1+f(k*power));
    const value=f(f(x*stiffness)-torque);
    const derivative=f(stiffness+f(x*f(k*gradient)));
    const delta=f(value/derivative);
    if(Math.abs(value)<=tol&&Math.abs(delta)<=tol){
      return [f(phase+f(pi*f(x-load))),derivative,value,0,i];
    }
    x=f(x-delta);
  }
  throw Error('drive did not converge');
}

// Keep the original Babylon material, mesh, textures, and render passes.
// The original scene's first uniform component is its shared shaft angle.
export function connect(scene,solve){
  const render=scene.draw;
  const pose=[0,0,0,0];
  scene.draw=state=>{
    scene.motion=solve(state[0],state[6],state[7]);
    pose[0]=scene.motion[0];
    pose[1]=state[1];pose[2]=state[2];pose[3]=state[3];
    render(pose);
  };
  return scene;
}
