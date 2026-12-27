// V06: a machine and its fictional budget. No graph implementation in the original scene.
use gear from "../mechanism/assembly.wl"
use studio from "../shared/studio.wl"
program "演示者工作台　/　联动讲解" {aspect:1.7777778,frame_ms:16.6}
input zoom:f32=1.0
input azimuth:f32=0.0
input explode:f32=0.0
input isolate:i32=0
input chapter:i32=0
output spin:f32=0.0
output front:vec3=vec3(0.0)
presentation {
  theme:"dark",brand:"北岸制造　/　现场讲解",subtitle:"实验数据　·　万元",ledger:"../annual/ledger.json",
  extension:true,media:[],
  controls:{chapter:{bind:"index"},zoom:{min:0.8,max:2.2,unit:"x",label:"镜头倍率"},azimuth:{min:-1.1,max:1.1,unit:"rad"},
    explode:{min:0,max:1,label:"打开前盖"},isolate:{min:0,max:3,choices:[0,1,2,3],label:"取件序号，1 前盖，2 主动轮，3 从动轮"}},
  objects:[
    {id:"cameraRig",kind:"camera",controls:["zoom","azimuth"]},
    {id:"assembly",kind:"assembly",controls:["explode"]},
    {id:"cover",kind:"part",parent:"assembly",controls:["isolate"]},
    {id:"driver",kind:"part",parent:"assembly",controls:["isolate"]},
    {id:"follower",kind:"part",parent:"assembly",controls:["isolate"]}],
  chapters:[
    {id:"product",layout:"feature",title:"从产品到经营",kicker:"01   /   结构与传动",duration:18,focus:"assembly",
     body:"打开前盖，观察两个齿轮如何反向啮合。取出主动轮后，可以单独查看齿形。",
     nodes:[
      {id:"camera",kind:"control",label:"镜头倍率",control:"zoom",step:0.01},
      {id:"open",kind:"control",label:"打开前盖",control:"explode",step:0.01},
      {id:"parts",kind:"group",layout:"row",nodes:[
        {id:"extract",kind:"action",label:"取出主动轮",action:"set",changes:{explode:1,isolate:2}},
        {id:"return",kind:"action",label:"重新装配",action:"reset"},
        {id:"budget",kind:"action",tone:"primary",label:"切换到预算",action:"next"}]}]},
    {id:"finance",layout:"column",kicker:"02   /   预算推演",title:"如果明年成本增加，利润会怎样？",duration:16,
     set:{rise:"0",settled:false},body:"年初预算收入 {totals.revenue} 万元，成本 {totals.baseCost} 万元。调整涨幅或保留原案进行对照。",
     nodes:[
       {id:"values",kind:"group",layout:"row",nodes:[
         {id:"original",kind:"metric",label:"预算利润",path:"totals.baseProfit",unit:"万元"},
         {id:"profit",kind:"metric",label:"调整后利润",path:"totals.profit",unit:"万元",tone:"accent"},
         {id:"delta",kind:"metric",label:"相对原案",path:"totals.delta",unit:"万元"}]},
       {id:"rate",kind:"control",label:"成本涨幅",control:"rise",min:-10,max:50},
       {id:"variants",kind:"comparison",field:"profit",if:"branch",equals:"scenario"},
       {id:"actions",kind:"group",layout:"row",nodes:[
         {id:"branch",kind:"action",label:"创建对照",actions:[{action:"save",key:"before"},{action:"set",changes:{rise:"0"}},{action:"fork",key:"scenario"},{action:"set",changes:{rise:"20"}}]},
         {id:"undo",kind:"action",label:"返回原讲解",action:"reset"},
         {id:"unload",kind:"action",label:"撤回扩展",action:"rollback"}]}]}
  ]
}
sky(d,lighting){
  if lighting{return studio.backdrop(d,true)}
  return mix(#061124,#123953,smoothstep(-0.64,0.29,d.y))
}
on tick(dt){spin+=0.16*dt;front=gear.A+vec3(2.18*explode,0.0,0.36+1.6*explode)}
on view(_alpha){
  let z=zoom
  let cameraTurn=yaw(azimuth+0.35)*axis_angle(vec3(1.0,0.0,0.0),-0.22)
  let center=cameraTurn*vec3(-2.12/z,0.0,0.0)
  camera{eye:center+cameraTurn*vec3(0.0,0.0,9.0/z),look:center,near:0.025,range:34.0,fov:33deg}
  sun{dir:normalize(vec3(0.24,0.74,0.42)),color:vec3(1.94,1.74,1.65),ambient:0.72,shadow_range:12.0}
  grade{bloom:0.06,vignette:0.22,exposure:1.0}
  if chapter==0{
    mount gear.Housing()
    mount gear.Cover(#bed2e2) at translate(front+if isolate==1{vec3(-1.26,0.53,0.1)}else{vec3(0.0)})
    let a=if isolate==2{vec3(0.19,0.44,1.68)}else{vec3(0.0)}
    let b=if isolate==3{vec3(-0.11,0.54,1.7)}else{vec3(0.0)}
    mount gear.Wheel(true,#efac65,#c08956) at transform(gear.A+a,axis_angle(vec3(0.0,0.0,1.0),spin),vec3(1.0))
    mount gear.Wheel(false,#9ce5ed,#689bc3) at transform(gear.B+b,axis_angle(vec3(0.0,0.0,1.0),-spin*34.0/22.0+PI/22.0),vec3(1.0))
  }
}
