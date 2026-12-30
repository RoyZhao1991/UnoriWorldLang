// Each browser page receives only its engine's controller. The Babylon
// implementation uses its existing standalone drive, exclusively.
export function babylonMotion(view,spring,moving){
  const f=Math.fround,dt=f(1/60),step=f(.375*dt);
  let angle=0,azimuth=0,range=f(.48),power=1,run=true,sign=1;
  let solution=[0,1,0,0,0];
  const material=view.draw,uniform=new Float32Array(4);
  view.draw=k=>{
    switch(k){
      case 'KeyL':power=f(1.25-power);break;
      case 'KeyT':range=f(f(1.42)-range);break;
      case 'KeyR':sign=-sign;break;
      case 'Space':run=!run;break;
      case 'ArrowRight':azimuth=f(azimuth+.25);break;
      case 'ArrowLeft':azimuth=f(azimuth-.25);break;
    }
    if(moving)azimuth=f(azimuth+step);
    if(run)angle=f(angle+sign*dt);
    solution=spring(angle,range);
    uniform.set([solution[0],azimuth,range,power]);
    material(uniform);
  };
  view.state=()=>[angle,azimuth,range,power,+run,sign,...solution];
  return view;
}

// Babylon controller. Solve the periodic nonlinear spring balance in f32.
// The state stores angular position, d(torque)/dx, torque error, status
// and the update count. No WorldLang code or generated shaders are used.
export function drive(phase,k){
  const f=Math.fround,pi=f(Math.PI),tol=f(5e-7);
  const turns=f(phase/pi),load=f(turns-2*Math.floor(f(turns+1)/2));
  const torque=f(f(1+k)*load);
  let x=load;
  for(let i=0;i<=8;i++){
    const stiffness=f(1+f(k*f(x*x)));
    const value=f(f(x*stiffness)-torque);
    const derivative=f(stiffness+f(x*f(k*f(2*x))));
    const delta=f(value/derivative);
    if(Math.abs(value)<=tol&&Math.abs(delta)<=tol){
      return [f(phase+f(pi*f(x-load))),derivative,value,0,i];
    }
    x=f(x-delta);
  }
  throw Error('drive did not converge');
}
