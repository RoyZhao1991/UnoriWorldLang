// Shared camera path for the frame and geometry benchmarks.
export function at(i,view) {
  const a=view==='city' ? 0 : -1.128, d=view==='orbit' ? Math.sin(i*0.023) : 0;
  const s=wl.prog.meta.state, set=(k,v)=>wl.prog.f32.set(v,s['main.'+k].addr>>2);
  const u=Math.max(i,0)/Math.max(1,window.routeFrames-1);
  const [x,z,yaw,pitch]=({
    city:[0.19,9.88,0,-0.041],
    stall:[1.9,-1.7,-1.59,-0.053],
    canopy:[0,4,0,0.55],
    bridge:[0,-8.8,0,0.19],
    gate:[0,-33,0,0.1],
    route:[Math.sin(u*10)*0.8,9.88-45*u,Math.sin(15*u)*0.88,0.125+0.23*Math.sin(u*20)]
  })[view]??[1.61,4.09+d*0.32,a+0.18*d,-0.224+0.062*d];
  set('here',[x,0,z]);
  set('heading',[yaw]);
  set('pitch',[pitch]);
  wl.prog.i32[s['main.hud'].addr>>2]=0;
  wl.step(1);
}
