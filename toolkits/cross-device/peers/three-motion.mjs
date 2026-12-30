// Three controller. Explicit f32 state also rounds the keyboard updates.
// The periodic spring is strictly monotone for both positive stiffnesses.
export function threeMotion(scene,continuous){
  const x=new Float32Array([0,0,.48,1,1,1,0,1,0,0,0]);
  const input={
    KeyR(){x[5]*=-1;},Space(){x[4]=1-x[4];},
    KeyT(){x[2]=Math.fround(1.42)-x[2];},KeyL(){x[3]=1.25-x[3];},
    ArrowRight(){x[1]+=.25;},ArrowLeft(){x[1]-=.25;}
  };
  const float=Math.fround,period=float(Math.PI),tick=float(1/60);
  const render=scene.draw,params=new Float32Array(4);
  scene.draw=key=>{
    if(key)input[key]();
    x[1]+=continuous?float(tick*.375):0;
    x[0]+=x[4]*x[5]*tick;
    const phase=float(x[0]/period),stiff=x[2];
    const reference=float(phase-2*Math.floor(.5*float(1+phase)));
    let q=reference;
    for(let n=0;;n++){
      const gain=float(1+float(float(q*q)*stiff));
      x[8]=float(q*gain)-float(reference*float(1+stiff));
      x[7]=gain+float(float(float(q+q)*stiff)*q);
      const change=float(x[8]/x[7]);
      if(Math.max(Math.abs(x[8]),Math.abs(change))<=float(5e-7)){
        x[10]=n;
        x[6]=x[0]+float(float(q-reference)*period);
        break;
      }
      if(n===8)throw Error('Torsion iteration limit');
      q=float(q-change);
    }
    params[0]=x[6];params[1]=x[1];params[2]=x[2];params[3]=x[3];
    render(params);
  };
  scene.state=()=>Array.from(x);
  return scene;
}
