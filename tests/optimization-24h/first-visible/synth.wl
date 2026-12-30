use s from "std/stock"
input scroll: f32 = 0.0
mesh Strip {
 for j in 0..46 { for i in 0..46 {
   let x=f32(i)/45.0-0.5
   let y=f32(j)/45.0-0.5
   let k=vert(vec3(x,y,0.025*sin(8.0*x)*cos(3.0*y)))
   if i>0 && j>0 {quad(k-47,k-46,k,k-1)}
 } }
}
material Mat0 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0135135,0.2,0.25)}} }
material Mat1 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0270270,0.2,0.25)}} }
material Mat2 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0405405,0.2,0.25)}} }
material Mat3 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0540541,0.2,0.25)}} }
material Mat4 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0675676,0.2,0.25)}} }
material Mat5 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0810811,0.2,0.25)}} }
material Mat6 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.0945946,0.2,0.25)}} }
material Mat7 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1081081,0.2,0.25)}} }
material Mat8 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1216216,0.2,0.25)}} }
material Mat9 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1351351,0.2,0.25)}} }
material Mat10 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1486486,0.2,0.25)}} }
material Mat11 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1621622,0.2,0.25)}} }
material Mat12 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1756757,0.2,0.25)}} }
material Mat13 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.1891892,0.2,0.25)}} }
material Mat14 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2027027,0.2,0.25)}} }
material Mat15 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2162162,0.2,0.25)}} }
material Mat16 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2297297,0.2,0.25)}} }
material Mat17 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2432432,0.2,0.25)}} }
material Mat18 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2567568,0.2,0.25)}} }
material Mat19 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2702703,0.2,0.25)}} }
material Mat20 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2837838,0.2,0.25)}} }
material Mat21 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.2972973,0.2,0.25)}} }
material Mat22 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3108108,0.2,0.25)}} }
material Mat23 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3243243,0.2,0.25)}} }
material Mat24 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3378378,0.2,0.25)}} }
material Mat25 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3513514,0.2,0.25)}} }
material Mat26 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3648649,0.2,0.25)}} }
material Mat27 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3783784,0.2,0.25)}} }
material Mat28 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.3918919,0.2,0.25)}} }
material Mat29 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4054054,0.2,0.25)}} }
material Mat30 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4189189,0.2,0.25)}} }
material Mat31 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4324324,0.2,0.25)}} }
material Mat32 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4459459,0.2,0.25)}} }
material Mat33 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4594595,0.2,0.25)}} }
material Mat34 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4729730,0.2,0.25)}} }
material Mat35 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.4864865,0.2,0.25)}} }
material Mat36 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5000000,0.2,0.25)}} }
material Mat37 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5135135,0.2,0.25)}} }
material Mat38 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5270270,0.2,0.25)}} }
material Mat39 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5405405,0.2,0.25)}} }
material Mat40 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5540541,0.2,0.25)}} }
material Mat41 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5675676,0.2,0.25)}} }
material Mat42 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5810811,0.2,0.25)}} }
material Mat43 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.5945946,0.2,0.25)}} }
material Mat44 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6081081,0.2,0.25)}} }
material Mat45 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6216216,0.2,0.25)}} }
material Mat46 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6351351,0.2,0.25)}} }
material Mat47 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6486486,0.2,0.25)}} }
material Mat48 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6621622,0.2,0.25)}} }
material Mat49 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6756757,0.2,0.25)}} }
material Mat50 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.6891892,0.2,0.25)}} }
material Mat51 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7027027,0.2,0.25)}} }
material Mat52 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7162162,0.2,0.25)}} }
material Mat53 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7297297,0.2,0.25)}} }
material Mat54 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7432432,0.2,0.25)}} }
material Mat55 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7567568,0.2,0.25)}} }
material Mat56 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7702703,0.2,0.25)}} }
material Mat57 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7837838,0.2,0.25)}} }
material Mat58 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.7972973,0.2,0.25)}} }
material Mat59 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8108108,0.2,0.25)}} }
material Mat60 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8243243,0.2,0.25)}} }
material Mat61 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8378378,0.2,0.25)}} }
material Mat62 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8513514,0.2,0.25)}} }
material Mat63 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8648649,0.2,0.25)}} }
material Mat64 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8783784,0.2,0.25)}} }
material Mat65 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.8918919,0.2,0.25)}} }
material Mat66 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9054054,0.2,0.25)}} }
material Mat67 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9189189,0.2,0.25)}} }
material Mat68 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9324324,0.2,0.25)}} }
material Mat69 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9459459,0.2,0.25)}} }
material Mat70 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9594595,0.2,0.25)}} }
material Mat71 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9729730,0.2,0.25)}} }
material Mat72 { surface(f){return Surface{normal:f.normal,albedo:vec3(0.9864865,0.2,0.25)}} }
world {
 place Strip with Mat0 at translate(vec3(0.0,1.0,0.0))
 place s.Block with Mat1 at translate(vec3(2.0,1.0,0.0))
 place s.Block with Mat2 at translate(vec3(4.0,1.0,0.0))
 place s.Block with Mat3 at translate(vec3(6.0,1.0,0.0))
 place s.Block with Mat4 at translate(vec3(8.0,1.0,0.0))
 place s.Block with Mat5 at translate(vec3(10.0,1.0,0.0))
 place s.Block with Mat6 at translate(vec3(12.0,1.0,0.0))
 place s.Block with Mat7 at translate(vec3(14.0,1.0,0.0))
 place s.Block with Mat8 at translate(vec3(16.0,1.0,0.0))
 place s.Block with Mat9 at translate(vec3(18.0,1.0,0.0))
 place s.Block with Mat10 at translate(vec3(20.0,1.0,0.0))
 place s.Block with Mat11 at translate(vec3(22.0,1.0,0.0))
 place s.Block with Mat12 at translate(vec3(24.0,1.0,0.0))
 place s.Block with Mat13 at translate(vec3(26.0,1.0,0.0))
 place s.Block with Mat14 at translate(vec3(28.0,1.0,0.0))
 place s.Block with Mat15 at translate(vec3(30.0,1.0,0.0))
 place s.Block with Mat16 at translate(vec3(32.0,1.0,0.0))
 place s.Block with Mat17 at translate(vec3(34.0,1.0,0.0))
 place s.Block with Mat18 at translate(vec3(36.0,1.0,0.0))
 place s.Block with Mat19 at translate(vec3(38.0,1.0,0.0))
 place s.Block with Mat20 at translate(vec3(40.0,1.0,0.0))
 place s.Block with Mat21 at translate(vec3(42.0,1.0,0.0))
 place s.Block with Mat22 at translate(vec3(44.0,1.0,0.0))
 place s.Block with Mat23 at translate(vec3(46.0,1.0,0.0))
 place s.Block with Mat24 at translate(vec3(48.0,1.0,0.0))
 place s.Block with Mat25 at translate(vec3(50.0,1.0,0.0))
 place s.Block with Mat26 at translate(vec3(52.0,1.0,0.0))
 place s.Block with Mat27 at translate(vec3(54.0,1.0,0.0))
 place s.Block with Mat28 at translate(vec3(56.0,1.0,0.0))
 place s.Block with Mat29 at translate(vec3(58.0,1.0,0.0))
 place s.Block with Mat30 at translate(vec3(60.0,1.0,0.0))
 place s.Block with Mat31 at translate(vec3(62.0,1.0,0.0))
 place s.Block with Mat32 at translate(vec3(64.0,1.0,0.0))
 place s.Block with Mat33 at translate(vec3(66.0,1.0,0.0))
 place s.Block with Mat34 at translate(vec3(68.0,1.0,0.0))
 place s.Block with Mat35 at translate(vec3(70.0,1.0,0.0))
 place s.Block with Mat36 at translate(vec3(72.0,1.0,0.0))
 place s.Block with Mat37 at translate(vec3(74.0,1.0,0.0))
 place s.Block with Mat38 at translate(vec3(76.0,1.0,0.0))
 place s.Block with Mat39 at translate(vec3(78.0,1.0,0.0))
 place s.Block with Mat40 at translate(vec3(80.0,1.0,0.0))
 place s.Block with Mat41 at translate(vec3(82.0,1.0,0.0))
 place s.Block with Mat42 at translate(vec3(84.0,1.0,0.0))
 place s.Block with Mat43 at translate(vec3(86.0,1.0,0.0))
 place s.Block with Mat44 at translate(vec3(88.0,1.0,0.0))
 place s.Block with Mat45 at translate(vec3(90.0,1.0,0.0))
 place s.Block with Mat46 at translate(vec3(92.0,1.0,0.0))
 place s.Block with Mat47 at translate(vec3(94.0,1.0,0.0))
 place s.Block with Mat48 at translate(vec3(96.0,1.0,0.0))
 place s.Block with Mat49 at translate(vec3(98.0,1.0,0.0))
 place s.Block with Mat50 at translate(vec3(100.0,1.0,0.0))
 place s.Block with Mat51 at translate(vec3(102.0,1.0,0.0))
 place s.Block with Mat52 at translate(vec3(104.0,1.0,0.0))
 place s.Block with Mat53 at translate(vec3(106.0,1.0,0.0))
 place s.Block with Mat54 at translate(vec3(108.0,1.0,0.0))
 place s.Block with Mat55 at translate(vec3(110.0,1.0,0.0))
 place s.Block with Mat56 at translate(vec3(112.0,1.0,0.0))
 place s.Block with Mat57 at translate(vec3(114.0,1.0,0.0))
 place s.Block with Mat58 at translate(vec3(116.0,1.0,0.0))
 place s.Block with Mat59 at translate(vec3(118.0,1.0,0.0))
 place s.Block with Mat60 at translate(vec3(120.0,1.0,0.0))
 place s.Block with Mat61 at translate(vec3(122.0,1.0,0.0))
 place s.Block with Mat62 at translate(vec3(124.0,1.0,0.0))
 place s.Block with Mat63 at translate(vec3(126.0,1.0,0.0))
 place s.Block with Mat64 at translate(vec3(128.0,1.0,0.0))
 place s.Block with Mat65 at translate(vec3(130.0,1.0,0.0))
 place s.Block with Mat66 at translate(vec3(132.0,1.0,0.0))
 place s.Block with Mat67 at translate(vec3(134.0,1.0,0.0))
 place s.Block with Mat68 at translate(vec3(136.0,1.0,0.0))
 place s.Block with Mat69 at translate(vec3(138.0,1.0,0.0))
 place s.Block with Mat70 at translate(vec3(140.0,1.0,0.0))
 place s.Block with Mat71 at translate(vec3(142.0,1.0,0.0))
 place s.Block with Mat72 at translate(vec3(144.0,1.0,0.0))
 place s.Block with s.Brushed at translate(vec3(146.0,1.0,0.0))
 place s.Block with s.Lamp at translate(vec3(148.0,1.0,0.0))
 place s.Panel with Mat0 at translate(vec3(12.0,2.0,0.0))
}
on view(_a) {
 camera {eye:vec3(scroll,2.0,6.0),look:vec3(scroll,1.0,0.0)}
 sun {dir:vec3(0.3,0.9,0.2),color:vec3(1.0)}
 reflection {height:0.0}
}
