# 模拟场、粒子与透光表面

按需要的运动选择模块。水、热气和粒子既可以分别使用，也可以通过位置、速度、密度和脉冲交换数据。渲染器只接收材质、几何和场数据。场景里的对象名称不参与渲染路径选择。

| 需要的行为 | 起点 | 调整顺序 |
| --- | --- | --- |
| 大范围重复波纹 | `std/waves` | 先设波长、方向和波陡，再调法线和介质 |
| 撞击、尾流、边界反弹 | `std/basin` | 用尺寸确定格距，水深决定波速，阻尼决定消散时间 |
| 自定义边界或外力 | `std/flow` | 提供自己的高度和通量数组，按子步更新 |
| 相邻液滴交换动量 | `std/basin` 内置 `std/film` | 默认启用。只在自建粒子求解器时直接使用 `film` |
| 受力运动的离散物体 | `std/particles` | 设置初速度、加速度、周围流速、阻力与回收条件 |
| 连续热流、烟尘或有燃料的气体 | `std/plume` | 先调注入、平流和浮力，再调光学厚度和发光 |
| 自己计算的二维场 | `sample_field` | 准备一行接一行的 vec4 数组和编译期列数 |

## 一份模拟，两种视图

下面的独立程序不加载外部资产。改变 NX 和 NZ，网格与材质采样会一起更新。水面位移上界应覆盖外力造成的最大振幅。

```wl
use pond from "std/basin" with {NX:81,NZ:49,DX:0.075,DEPTH:0.42,DAMPING:1.4}
use waves from "std/waves"
mesh SurfaceGrid {waves.patchXZ(pond.SIZE,pond.NX-1,pond.NZ-1,6,2.4,0.3)}
material Liquid medium deep {
  displace(v){
    return vec3(0.0,pond.read(v.uv).x*waves.envelope(v.uv,0.08),0.0)
  }
  surface(f){
    let a=pond.read(f.uv)*waves.envelope(f.uv,0.08)
    return waves.coupled(Medium{normal:f.normal,rough:0.12},a)
  }
}
world{place SurfaceGrid with Liquid at translate(vec3(0.0))}
on start{pond.push(vec2(0.15,0.0),0.41,0.58,vec2(0.0),0.3)}
on tick(dt){pond.advance(dt)}
on view(_a){camera{eye:vec3(0.0,2.1,3.9),look:vec3(0.0)}}
```

- `with {...}` 在编译期创建独立实例。即使数值相同，两个显式实例也有各自的状态。普通导入沿用共享语义。可用 `with {}` 独立采用默认值。配置只接受已标注的数值常量，类型必须匹配。
- 水域中心位于局部原点，边长为 `(NX-1, NZ-1) * DX`，以米为单位。把世界坐标转换到局部平面后调用 `push(位置, 半径, 冲量, 水平推力, 泡沫)`。每个固定步汇总全部冲量，再调用一次 `advance(dt)`。CPU 用 `height` 查询高度。两个方向的坡度与高度、泡沫一起保存在四个通道里。模拟采用封闭边界的线性浅水模型，长波速度约为 √(9.81 × 水深)。过细的格距会增加子步次数。
- 着色器用归一化 UV 读 `sample_field(数组,列数,uv)`。列数至少 2，数组长度必须整除列数且至少两行。越界钳制，内部双线性插值。只向 GPU 传送着色器实际引用的场。每格 16 字节，避免把求解器的临时数组暴露成显示场。
- 叠加大尺度风浪时，位移和材质使用同一套时钟、风向和尺度。物体落水也应检查合成后的高度。可见底面用有限介质，层顺序与倒影见[透光介质](MEDIA.md)。
- 粒子流按活跃数量遍历。每次调用 `step(i,dt,加速度,环境速度,阻力)` 返回更新后的粒子。池满时 `spawn` 返回 false。删除时用末尾元素填补空缺，倒序处理可避免重复推进。当作连续两帧的身份标识时请使用自己的 tag，槽位会复用。
- 气体网格的 `inject` 依次接收归一化中心、半径、速度和三通道的密度、相对热量、燃料。随后调用 `advance(dt,背景流速,浮力,消散,冷却,燃烧率)`。材质用 `read` 读密度、相对热量、燃料和反应速率。CPU 可用 `probe` 查最近单元驱动光源。没有燃料也可以输送普通烟尘。火光颜色是相对热量的近似映射。
- 从面积小的网格开始。水域的网格分辨率、热气的网格分辨率、光学分层数和粒子容量互相独立。水体大幅翻卷、任意视角的三维火焰仍需更完整的求解器。

## 用一份参数控制水面、接触与光学

写一次 `pond.Liquid`。模拟、顶点位移和光学用同一时钟、同一份参数。XZ 是水平面，Y 轴向上。网格以原点为中心，传入世界坐标，模型保持单位缩放。最短的运动接线如下。完整例子见[合流](../examples/confluence/main.wl)。

```wl
use m from "std/motion"
use pond from "std/basin" with {NX:97,NZ:65,DX:0.08,DEPTH:0.75,SPRAY:192}
use spray from "std/spray"
const W:pond.Liquid=pond.Liquid{current:vec2(0.12,0.0),frequency:0.74,turbidity:0.6}
state body:m.Body=m.REST
state timeS:f32=0.0
on start{body=m.sphere(vec3(0.0,1.6,0.0),0.25,540.0)}
on tick(dt){
  timeS+=dt
  body=pond.floatSphere(body,0.25,timeS,dt,W)
  pond.simulate(timeS,dt,W)
}
```

- `current` 是背景流速（米/秒）。它输送泡沫、风浪相位并参与阻力。浅水扰动仍按线性通量求解，封闭边界不引入净水量。独立设置 `wind` 的方向。主波频率 `frequency` 单位为 Hz，零表示关闭风浪，仍响应撞击。波长按深水色散关系 g/(2πf²) 换算。`steepness` 控制波陡。
- `density` 是液体密度（千克/立方米）。`drag` 控制阻力，`splash` 控制卷气和飞溅强度，零值关闭接触发射，保留排水。`SPRAY` 是每个水域编译时的独立容量，池满时跳过多余发射。视觉粒子不充当额外流体质量。
- `absorption` 和 `scattering` 是每米 RGB 吸收和散射系数。`turbidity` 乘到散射系数上，零值仍保留吸收和界面反光。低浑浊度可用于清澈近岸水，高值用于泥沙水。`level` 设置静水位，倒影平面也要跟随。用 `pond.offset(v,t,W)` 驱动网格，用 `pond.optics(f,t,W)` 驱动 medium。用 `pond.waterline(p.xz,t,W)` 估算水位，水平 Gerstner 位移未做逆映射。
- 球用半径，箱体用完整三轴尺寸。密度按质量除以外部体积计算，空心物体要计入空腔。刚体有三轴惯量、方向和角速度。多物体先各自推进，最后只调用一次 `simulate`，不再调用 `advance`。它还会推进并回收飞溅、处理落回液面的动量。保留纯网格接口供旧程序使用。
- 自己控制轨迹时，用 `pond.sweep(上帧中心,本帧中心,半径,体积权重,t,dt,W)`。连续外形用 `pond.section(上帧中心,本帧中心,水平轴方向,vec2(竖直半轴,横向半轴),片段长度,t,dt,W)`。模型和探针共用同一形变。自定义受力用 `contact` 返回的体积、排水体积变化和冲量，`motion.apply` 按力臂累加，`motion.integrate` 每个刚体只积分一次。冲量除以时间步得到平均力。
- `on view` 中按下面的方式画飞溅。薄膜、卷边与分离的飞滴共用一次接触。喷口、雨滴等其他发射器也可独立调用 `spray.Drop`。贴水泡沫由 `pond.optics` 读取。不要把物体接触和喷口呼气绑在同一计时器上。

```wl
for i in 0..pond.count(){
  let d=pond.drop(i)
  let y=pond.sprayY(d,timeS,W,spray.breakTime(d.radius))
  mount spray.Splash(d.pos,d.velocity,d.radius,d.age,y)
}
let eye=vec3(0.0,1.0,5.0)
camera{eye:eye,look:vec3(0.0)}
for i in 0..pond.mistCount(){
  mount spray.Reentry(pond.mistAt(i,timeS,W),eye)
}
```

### 落水、细法线和空气透视

- 已有相机时复用它的眼睛位置。回落事件用独立的只读列表，每帧传入同一个模拟时钟。每次回落共用一个落点、时间和速度。飞滴走重力抛物线，细雾随液面漂移并逐渐稀释。两者不占用主飞滴名额，暂停时都停止。只做物理模拟可以略去视图代码。
- 外部发射器在每步更新位置后调用一次 `pond.land(d.pos,d.velocity,d.radius,timeS,dt,W)`。返回真时从发射器移除该滴。不要同时调用 `push`，也不要对水域自己发射的飞滴再调用它。步内只估算一次交点。二次飞滴复用一次实例，回到局部液面后消失，雾团使用受光的透明面片。两者不再施力，不做独立微滴碰撞、蒸发或体积流体求解。
- `pond.optics` 把重力波、较短的风浪、交叉细波和毛细纹组合起来。波峰处收弱短波，波谷恢复，局部冲击可重新加强细纹。分辨率以下的斜率能量转入高光展宽。仅在自建模拟时直接用 `waves.layeredXZ(f,wind,period,steep,rough,shift,local)`。period 是米，shift 是二维位移，local.x 为归一化相对高度，local.y 为局部扰动强度。
- 远岸到水面的雾使用场景已有的 `fog` 和太阳。调整 density 和 falloff 即可。自由表面的远景过渡使用未解析波浪斜率估算附加光程。反射中的天空使用接触点高度，已捕获的物体沿用原有大气透视。关闭高度雾时不添加颜色。

### 调水花时一次只改一个量

先保留默认值。用 `node wl.mjs catalog spray --json` 查询参数、下限和建议。需要控制外观时，将已有的导入改成 `use spray from "std/spray" with {COHESION:0.86,BREAKUP:1.15,AERATION:0.75}`。参数作用于该模块实例，不改变碰撞、飞行、回落或水量。以米、秒为单位。

| 想改变的效果 | 调整入口 |
| --- | --- |
| 让水膜更早收回 | 减小 `COHESION`。1 表示持续时间为 `0.082 + √(半径³ / 0.000073)` 秒，0 仅画分离的飞滴 |
| 让薄处更早出现破口 | 增大 `BREAKUP`。0 可保留整片膜，附着时长保持独立 |
| 减少白沫、保留折射 | 减小 `AERATION`。浑浊度单独设 `Liquid.turbidity` |
| 让相邻的新生飞滴更趋于一起运动 | 调 `Liquid.coupling`，以每秒为单位。默认 12，减至 0 关闭速度交换，保留入水与回落 |
| 调整实际发射强度 | 改 `Liquid.splash`。`SPRAY` 分别限制主滴和回落雾的数量 |
| 调整回落总量 | `Liquid.atomization` 默认 1，设成 0 只留涟漪和泡沫。很小或低速的水滴自然只产生水面响应 |
| 单独调雾或飞滴 | `use spray from "std/spray" with {MIST:0.65,REBOUND:1.0}`。两个倍率默认 1，0 分别关闭，物理结果不变 |
| 自定义悬浮微粒 | 透明材质用 `Surface{normal:f.normal,particle:true,albedo:vec3(0.9),phase:0.35,opacity:0.2}`。主光、环境和有限光源跟随场景，逆光用正的 `phase`，各向同性用 0，允许范围 −0.95 到 0.95 |
| 自定义有缺口的透明介质 | 在 `Medium` 中设置 `coverage`。0 保留后方颜色和深度，1 完全覆盖，4 倍多重采样分成五档。连续透明度请用厚度和吸收系数 |

悬浮微粒采用单次散射。`opacity` 表示投影消光率，可用 `1.0-exp(-opticalDepth)` 从光学厚度换算。不要同时开 `unlit`，它优先于散射。微粒忽略实心表面的镜面和涂层参数。要模拟自发光，再单独给 `glow`。普通表面沿用原路径。没有声明微粒的作品不会带入微粒着色函数。

贴附位置由瞬时速度回推，属于视觉近似。快速变向或有强外力时，可直接将真实接触处的液面高度传入 `Splash`。仅需浅水计算时只引入 `std/basin`，不会打包液滴网格和透光材质。

### 用几何目标约束自然运动

`motion.guide(p,target,drift,accel,weight,rate,dt)` 返回位置和速度。目标是本步末的位置，drift 是目标速度。权重 0 保留自由运动，0 到 1 之间用临界阻尼弹簧跟随目标，1 锁定目标。解除时保留当前速度。目标可以从曲线、文字、网格采样或实时输入获得。形状函数不绑定材质。参看合流的水和光点两种绘制。

```sh
node wl.mjs outline "山海" --font "serif" --count 1200 -o mark.wl
node wl.mjs catalog basin.Liquid --json
node wl.mjs catalog motion --json
```

作者端命令使用本机 Chrome 的字体渲染，运行作品时不需要原始字体或浏览器自动化。核对所用字体的授权和缺字情况。`use path from "mark.wl"` 后遍历 `0..path.COUNT`，`path.point(i,t*8.0)` 返回沿各自轮廓移动的点，坐标居中且总高度为 1。`path.next(i)` 只在本轮廓内绕回，避免跨笔画连线。闭合路径可直接调用 `src/outline.mjs` 的 distribute 和 outlineModule。

### 适用范围

水平自由液面采用浅水网格和风浪谱。球冠排水、多点箱体、分段外形、速度驱动的薄膜破裂均为实时近似。水面不能翻卷形成空腔，网格深度决定波速，没有水底碰撞、刚体间碰撞或多相流求解。静止探针和受限水域之外的运动需自行设置适当边界。热气和火焰仍使用独立的热流模块。所有例子都可以离线运行。

## 找到可用接口

用 `node wl.mjs catalog basin --json` 查看参数默认值、最小值和调用签名。其他查询可换成 `plume`、`particles`、`sample_field`、`medium`、`waves`。

[综合示例](../examples/inlet/main.wl) · [求解器测试](../tests/flow.test.mjs) · [GPU 回读测试](../tests/transport.browser.test.mjs)

### 从岸上潜入水下

用同一份 `Liquid` 同时驱动视点、水面和碰撞。下例可独立编译。调低 `eye.y` 可穿过水面。镜头的浑浊度跟随液体，界面元素仍保色。

```wl
use pool from "std/basin"
use waves from "std/waves"
const W:pool.Liquid=pool.Liquid{frequency:0.6,turbidity:0.8}
state t:f32=0.0
uniform clock:f32=0.0
mesh Sheet{waves.patchXZ(pool.SIZE,pool.NX-1,pool.NZ-1,9,8.0,0.5)}
material Boundary medium two_sided{
  displace(v){return pool.offset(v,clock,W)}
  surface(f){return pool.optics(f,clock,W)}
}
world{place Sheet with Boundary at translate(vec3(0.0))}
on tick(dt){t+=dt;pool.simulate(t,dt,W)}
on view(a){
  clock=t
  let eye=vec3(0.0,0.8*cos(t),2.4)
  camera{eye:eye,look:vec3(0.0),immersion:pool.immersion(eye,t,W)}
}
```

- 相机在水面上方时恢复空气路径。在下方时，按像素深度计算视点至首个表面之间的吸收和散射。看向水面时由折射率决定透射锥和全反射。自定义有限介质用 `Medium.boundary` 指出分界面。仅用 `medium deep` 不会采样背面景物。
- `pool.immersion` 适用于连续水平水域。有限水域应在视点处于其水平范围内时调用，离开后传默认 `Immersion{}`。单视点一次只支持一种包围介质。近裁剪面切过波面、屏幕外物体和多层嵌套的边界仍为近似。
- 只要判断某个点是否碰到水，用 `pool.submerged(p,t,W)`。在解析波包络外会跳过三条波的三角函数求值。需要真实接触高度时用 `pool.waterline(p.xz,t,W)`。
- 水下运动物体用 `sweep`。输入前后两帧的世界坐标，关节和柔性部件取实际运动点。体积权重用于避免重叠采样。每步先提交全部接触，再调用一次 `simulate`。流速相同时没有水平阻力，离水面越远，压力和剪切对表面的影响越小。完全浸没不会产生飞溅。自由刚体还需将冲量交回积分器，给定轨迹仅受单向驱动。
- `spray.bubbleCover(半径,空气体积分数,光程)` 估计泡群的光学覆盖。细小断丝共用水膜的形变与光照，独立飞滴按三维质点积分。大面积水域使用二维高度场，局部飞滴在稀疏三维网格交换速度，水膜用连续曲面和材质重建。没有对整个水体做三维压力投影。

### 先看接触，再开飞溅

单独校验接触时，给刚体指定真实尺寸、质量、姿态和初速度。球按浸入球冠的体积变化产生冲量。箱体沿局部轴自动分区，按每块代表的体积分配质量和受力面积。液面按排水变化、波速和可交换的动量生成局部压力波，风浪细节随局部坡度偏移。先看近处下陷、周边隆起和外传波，再调视觉效果。此处采用浅水网格和近似采样，高速破碎、翻卷及封闭气穴仍有局限。

- 要完全关闭发射，设 `Liquid.splash` 为 0。已经离开的水滴仍会运动到回落。
- 要用完全相同的轨迹对照画面，保持 `simulate` 和 `Liquid` 不变。先省去飞溅绘制循环，将 `var water=pond.optics(f,timeS,W)` 的 `water.foam` 设为 0.0，再返回 `water`。
- 恢复 `foam` 后，用 `mount spray.Sheet(d.pos,d.velocity,d.radius,d.age,y)` 单看附着膜和液丝。要加回分离水滴，将 `Sheet` 换成 `Splash`，两者不要重复挂载。
- 示例「合流」按 2 重播刚体入水，空格暂停，F 分层查看，L 对照附加灯光，S 切换慢速。

## 水膜破裂与相邻粒子

沿用 `pool.simulate(t,dt,W)` 和 `mount spray.Splash(d.pos,d.velocity,d.radius,d.age,y)` 即可。接触、膜、飞滴共用同一条轨迹。已有作品无需再导入模块或加绘制循环。按以下顺序调参，一次只动一项。

1. 先检查接触范围、相对入水速度与水面排量。水体没有起伏时，增加飞滴数量不会改变入水冲量。
2. 薄膜保持太久时减小 `COHESION`。要保持附着时间但提前开孔，增大 `BREAKUP`。设为 0 时关闭内部开孔和随滴，外缘仍会起伏。拉伸的薄膜会沿自身坐标打开孔洞，余下的厚边形成细丝。
3. 逆光下先调 `AERATION`，再看主光方向与遮挡。含气量影响散射，`Liquid.turbidity` 控制水体内的散射，两者独立。
4. 仅当相邻飞滴速度差太大时再调 `coupling`。它也会影响局部压缩修正。需要美术引导的轨迹可以关掉耦合，或者直接把自己的位置和速度传给 `Splash`。

`node wl.mjs catalog film --json` 返回自建求解器的调用说明。每步一次 `film.clear()`，然后对所有参与的粒子调用 `film.scatter(p / cell, velocity, mass)`。位置以同一格长归一化，质量为正。一次 `film.project(dt, coupling)` 后，使用投影前的相同位置和速度取 `film.delta(p / cell, velocity)`，加回速度。重复投影无效。每步参与粒子数不得超过 `CAPACITY`。标准水域模块自动使用 `SPRAY` 容量，限制作用于新生粒子，0.095 至 0.16 秒渐退。每个粒子最多涉及四个节点，无需分配整个三维水域。

主滴和随滴按体积比分配半径，按体积比沿相反方向偏移，保持质心。两滴在视觉上分开，物理积分与回落冲量仍然按一个质点处理。微观分裂不提供独立的碰撞体。破口为材质覆盖，不能用来做网格布尔运算或提取液体体积。
