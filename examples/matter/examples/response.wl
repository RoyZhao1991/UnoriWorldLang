// Pure simulation. Run with "wl exec examples/response.wl --ticks 60".
use r from "std/response"
material Ice from "冰"
material Copper from "铜"
material Pine from "松木"
material Wax from "蜡"
state transition:vec4=vec4(0.0)
state heatFlow:vec4=vec4(0.0)
state wet:vec4=vec4(0.0)
state pressure:vec4=vec4(0.0)
state wood:r.State=r.State{kg:1.0,joules:0.0}
state softened:r.Beam=r.Beam{}
on start{
 let a=r.sample(Ice_law,-10.0,1.0,0.0)
 let h=r.heat(a,188000.0,1.0)
 let b=r.phase(Ice_law,h,0.101325)
 let c=r.phase(Ice_law,r.heat(h,-188000.0,1.0),0.101325)
 let d=r.phase(Ice_law,r.heat(h,208800.0,1.0),0.101325)
 transition=vec4(b.celsius,b.liquid,c.celsius,d.celsius)
 let metal=r.sample(Copper_law,361.0,0.4,0.0)
 let wax=r.sample(Wax_law,22.0,0.31,0.0)
 let q=r.exchange(Copper_law,metal,Wax_law,wax,0.23,0.006,180.0)
 heatFlow=vec4(metal.joules+wax.joules,q.first.joules+q.second.joules,q.transfer,r.phase(Wax_law,q.second,0.101325).liquid)
 let compressed=r.phase(Ice_law,h,10.101325)
 let cool=r.phase(Wax_law,wax,0.101325)
 pressure=vec4(compressed.celsius,compressed.liquid,r.strain(Wax_law,cool,3.0),r.strain(Wax_law,cool,0.1))
 wood=r.sample(Pine_law,550.0,1.0,0.24)
}
on tick(dt){
 wood=r.react(Pine_law,wood,15.0,1.0,61000.0,10.0,0.0,dt)
 wet=vec4(wood.water,wood.vapor,wood.consumed,r.remaining(wood))
 let samplePhase=r.Phase{celsius:185.0,liquid:0.0}
 softened=r.flex(Pine_law,softened,1.108,0.208,0.014,800.0,8.0,0.72,0.35,samplePhase,dt)
}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
