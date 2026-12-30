# UnoriWorldLang 使用手册 · 从任务找到零件

**定位材质编译与首帧开销**　先用 `node wl.mjs inspect main.wl --render-plan --viewport 1920x1080 --compact` 查规模，用 `--focus 材质名` 替换 `--compact` 查看网格批次、纹理和相关入口。首视图候选与实际 GPU 工作量分开核验，见[材质依赖查询](RENDER-PLAN.zh-CN.md)。

**场景反射**　写 `cinema {reflection:"scene",reflectionLayers:2}` 可让编译器根据实际放置推导材质与介质开关。层数、采样数、三角形数等预算仍由作者控制。`node wl.mjs catalog 场景反射` 查用法，`node wl.mjs inspect examples/breakwater-intent/main.wl` 的 `rayPlan` 显示推导结果、可达材质和光路。需要单独调强度时沿用数字写法。见[参数说明](CINEMA-INTENT.zh-CN.md)和[光路选择](RAY-PLAN.zh-CN.md)。

**镜中水面**　水底不可见时使用 `material Water medium deep`，打开 `rayMaterials`、`rayMedia` 和 `reflectionLayers`，要天空照明时加 `rayEnvironment:true`。`coverage` 控制孔，`foam` 控制泡沫。让镜面参与反射时去掉 `unlit:true`。W0310 会指出直接返回的自发光表面中冲突的反射设置。见[《岬灯》](../examples/breakwater/main.wl)和[使用说明](DEEP.zh-CN.md)。

**半透与镂空**　玻璃图案用 `Medium.coverage` 控制四个样本中哪些穿过介质。染色用 `absorption` 配合 `thickness`，均匀混合用 `blend`。镜中玻璃打开 `rayMedia:true` 和 `rayMaterials:true`，`reflectionLayers` 计入穿孔，封闭体出入各一层。见[镜中光阑](../acceptance/07/mirror-perforated.wl)和[蝶影](../examples/lattice/main.wl)。

**静态镜面与动态着色**　只有一段镜面反射，机位和网格较稳定时可试用 [`rayHitCache:true`](HIT-CACHE.zh-CN.md)。4K 额外占约 253 MiB。层、粗糙多采样或次级顶点程序不能同时启用。

**反射 GPU 点云**　在主文件声明 `cloud`，设置 `cinema {reflection:1.0,rayMaterials:true,rayCloud:true}`，用有索引网格的镜面接收反射。把空间邻近的点放在连续槽位可减少次级光线检测，普通透明混合需要保留绘制顺序。运行 `node wl.mjs catalog 点云反射` 或查看[镜中点云](../acceptance/07/mirror-cloud.wl)和[《潮汐》](../examples/orbits/main.wl)。

**稀疏点云**　如果大量点的槽位交错、包围盒覆盖中央空区，又不能改变透明顺序，可在已开启点云反射时试用 `rayCloudGaps:true`。仅适用于纯点，默认关闭。按空间有序的轨道可能更慢，参见[两组对照](CLOUD-GAPS.zh-CN.md)。

**定位类型错误**　`node wl.mjs check main.wl --json` 对向量和 `f32` 的加减法错误 `E0217` 给出标量所在范围和 `suggestion`。行列从 1 开始，结束位置不包含在范围中。先核对源码片段与 `suggestion.original` 相同。若想对每个分量加减同一个数，可用 `suggestion.replacement` 替换这一段，再运行检查。例如 `c+belt*mist*0.16` 中 `c` 为 `vec3` 时，建议替换右侧为 `vec3(belt*mist*0.16)`。编译器保留原文件和显式转换规则。

创作分章节演示时，先读 [创作 Skill](../.agents/skills/worldlang-story/SKILL.md) 和 [演示参考](story/API.md)。公开端口见 [宿主协议](story/HOST.md)。先用 catalog 确认签名，再用 refs 确定局部影响，check 与 contract 验证修复，web --release --verify --gpu-check 交付离线 HTML。纯矢量作品无需 WebGPU。

适合让编程智能体在已有仓库里新建或修改一个交互场景。开发机需要 Node.js 22 或更高版本。接收者只需要用支持 WebGPU 的浏览器打开 HTML。

**视图语句**　用 `node wl.mjs catalog view.sun --json` 查必填字段和默认值。日光强度为零时仍要传入 `dir`。用 `catalog view` 一次查看 camera、sun、light、fog、grade 和 reflection。`catalog light` 查询标准库，`catalog view.light` 查询局部灯光语句。

**沿线摆放与运动**　用 `node wl.mjs catalog 路线 --json` 找到 `std/route`。只写一条 XZ 中线，几何、相机、移动物体、小地图都可从它取样。输入四个相邻控制点，参数从 0 到 1 走过中间两点。单位为米，局部负 Z 朝前，偏移正数靠右。

```wl
use path from "std/route"
fn follow(a:vec2,b:vec2,c:vec2,d:vec2,u:f32,lateral:f32,speed:f32,dt:f32)->f32{
let f=path.segment(a,b,c,d,u)
let marker=path.pose(f,3.0,0.0)
let eye=path.point(f,-1.0,2.2)
let du=path.advance(f,lateral,speed*dt)
return du
}
on view(_alpha){}
```

小步推进时给参数加 `du`，跨段保留小数部分并移动控制点窗口。闭合线路可直接复用 [course.wl](../examples/wake/course.wl) 的 `at`。曲率右转为正，侧向加速度可用 `f.curvature*speed*speed` 估计。使偏移量小于当地曲率半径。切线退化时前进量为零，检查重复点和急折返。见[逐浪的完整构建与调参](../examples/wake/README.md)。

**雾团与粒子**　用 `node wl.mjs catalog mist.Region --json` 查体积区域参数。先定中心和全尺寸，再调覆盖率和浓度。用 `mist.mask` 控制普通粒子分布，用 `mist.render` 让空间中的雾参与散射。见[雾团与粒子分布](VOLUME.md)。

**受力、流体与造型**　用 `node wl.mjs catalog motion --json` 查惯量、冲量和引导权重，用 `node wl.mjs catalog basin.Liquid --json` 查流速、频率、浑浊度与默认值。文字轮廓由 `wl outline` 预编译。见[配置与边界](FLOW.md)及[水滴、刚体、光点共用示例](../examples/confluence/main.wl)。

**最短路径**　先查用途，再读取命中的声明。找到零件后，只加载相关示例。下面的命令在仓库根目录运行。

```sh
node wl.mjs catalog
node wl.mjs catalog pbr --json
node wl.mjs catalog 装配约束 --json
node wl.mjs catalog kit.frame
node wl.mjs catalog stock.Post --json
node wl.mjs catalog 间接光 --json
node wl.mjs catalog field.source
node wl.mjs catalog field.reflector --json
node wl.mjs catalog 折射率 --json
node wl.mjs catalog optic.transmission
node wl.mjs catalog medium --json
node wl.mjs catalog waves --json
node wl.mjs inspect examples/nightport/main.wl
```

需要连续扰动、粒子、气体或热源时，先读[模拟场与粒子](FLOW.md)。用不同的模块实例独立管理网格、时钟和容量。

需要看见水底、折射或透光厚度时，先读[透光介质与波浪](MEDIA.md)。有可见底面使用 `medium`，只有在水底颜色已经完全衰减时才使用 `medium deep`。薄水膜仍放在基底表面。

要表现锈蚀、木纹、腐朽、潮湿或粗糙塑料，先读[真实材质与贴图](MATERIALS.md)。`catalog pbr --json` 提供输入格式、坐标约定和可调整的起始值。先选物理尺度与分区，再调光，避免把灯光画进颜色图。

无搜索词时只返回模块清单。每项都有 `id`、`description`、`stage`、`use` 和 `example`。查模块或关键词时增加 `exports`，内含公开声明的名字、种类、参数签名和源码行号。目录从本地解析器读取声明，禁止猜测参数顺序。查无结果时 JSON 为 `[]`，退出码为 1。仅列创作库，核心数学与语言内建项见[语言参考](LANGUAGE.md)。

`inspect` 返回 JSON。先读 `geometry.backingBytes`、`indexPages`、`formulaLevels` 和 `lighting` 下的 `cells`、`staticBytes`、`transferBytes`、`reflectors`。这些是编译产物的规模。核对屏幕上真正使用的几何量，再读运行时的 `wl.renderer.geometry`。只在需要逐零件坐标时使用 `--parts`。

## 一份内容，放在屏幕上或场景里

先判断它是否要被场景挡住。跟随视口的提示直接在 `on view` 中画，纯矢量页面无需 GPU。店内屏幕、仪表、包装图案等随物体移动，用具名 `texture` 和 UV。相同内容共用名字，独立内容分开定义。只覆盖需要保色的材质，保留其余对象的光照、后处理和透视。

```wl
use s from "std/stock"
texture Badge[256,128] mipmap {
  rect(vec2(0.0),vec2(256.0,128.0),vec4(0.05,0.21,0.27,1.0),6.0)
  text(vec2(16.0,38.0),24.0,vec4(1.0),LEFT,"TIDE")
}
material Face display blend {
  surface(f) {
    let c=sample2d(Badge,f.uv)
    return Surface{albedo:c.xyz,normal:f.normal,opacity:c.w}
  }
}
world {place s.Panel with Face at Transform{scale:vec3(2.0,1.0,1.0)}}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
```

- `std/stock.Panel` 朝 +Z，UV 左上为原点。把模型的不同面分到不同材质，同一个网格重复放置时可以换材质。受光印花用普通材质的 `albedo`，霓虹光晕用 `glow`，需要保色的图像用 `display`。需要光照附近物体时另设光源。
- `texture Poster from "poster.png" srgb smooth clamp` 嵌入静态图。`texture Feed[960,540]` 声明外部画面，由宿主推帧。程序绘制的画布可复用函数，例如[潮位仪](../examples/gauge/dial.wl)同时服务于[透明页面](../examples/gauge/main.wl)和[潮汐放映社](../examples/tides/main.wl)。
- 用逻辑尺寸排版矢量画布。普通网格上的绘制纹理会参考可见实例的投影自动提高栅格精度。多个实例复用最高需求，最高四倍，单边最多 4096 像素。全场景共享额外 8,388,608 个底层像素预算。`nearest`、图片、视频和没有可用 UV 尺度的表面保持原尺寸。斜看、缩小时选 `mipmap`，引擎会请求 2 倍各向异性过滤。频繁更新且接近原尺寸时先用默认双线性。只要整数帧号变化时才更新的动画，可用 `floor(t*24.0)/24.0` 量化局部时钟，其他输入也必须稳定才能命中绘制缓存。
- 静态招牌直接写成固定的绘制指令，避免读取无关的时间、状态或镜头。编译器会检查调用到的辅助函数，固定画面只在分配纹理时绘制。做仪表时，把固定标题和变化的数值拆成两条 `text`，给数字留足宽度。圆角底板的前景尽量留在实色区内，触及透明边缘时引擎会自动改用原生画布。
- 仪表刻线、折线图与小圆点直接用 `line`、`rect`、`circle` 表达，保留浮点坐标和真实线宽。设备绘制会计算像素覆盖率。动画时逐帧取整会让细线跳动，叠画细线会改变亮度。
- 外部画面可以先声明，首帧到达且物体可见时才会分配完整纹理。换源或断开时调用 `wl.textures.clear(name)`，下一帧自动释放旧图和各级缩略图。再次送入时提供完整画面，无需手动发送大块透明像素。
- 看 `wl.renderer.output` 和 `wl.textures.stats` 判断路径、精度及上传量。外部 RGBA、画布、位图若能准确提供变化范围，调用 `wl.textures.update(name, source, {x, y, width, height})`。移动元素要覆盖新旧位置，包含阴影和抗锯齿边缘。RGBA 的多处变更若相距很远，可在同一帧内分次报送小矩形，运行时自动合并邻近区域。画布需涵盖到实际绘制时为止的全部变化。传入完整图像，矩形使用左上角为原点的整数像素坐标。换源或变化范围未知时省略矩形。暂停、把物体移出视锥、再拖回视野，检查上传和颜色。按[宿主接口](WEB.md)接入批量数据，勿硬编码内存地址。

用同一条镜头路线验收。静止画面放大后字糊，先查 `wl.textures.stats` 中的 `scale` 和原始素材类型。只在推近时跳，逐帧对照密度改变、未到达的几何页与相邻误差。只有动画卡顿时，拆开测 CPU 提交、纹理拷贝和队列等待。参见[同机位对照与复现命令](MOTION.md)。

## 近看轮廓，远看性能

先定半径和可接受的最大弦高误差，二者使用同一长度单位。用 `node wl.mjs catalog form.circleSteps` 查签名，`node wl.mjs inspect examples/nightport/main.wl --parts` 看装配开销。下例若以米计，半径 24 cm，外轮廓误差不超过 0.4 mm。这个约束针对原始圆周，远景的屏幕误差由运行时另行控制。

```wl
use form from "std/form"
mesh Rim {
  let n=form.circleSteps(0.24,0.0004)
  form.band(0.0,0.24,0.055,0.024,n)
}
material Metal {
  surface(f) { return Surface { albedo:#6386a0, normal:f.normal, metal:0.78, rough:0.26 } }
}
world { place Rim with Metal at translate(vec3(0.0)) }
on view(_a) { camera { eye:vec3(0.0,0.24,0.84), look:vec3(0.0) } }
```

静态不透明大网格可自动按局部区域选精度。使用共享索引连接相邻截面，保留必要的锐边，别给整栋建筑统一套最小误差。玻璃与可动件独立装配。细节层只会简化已有形状，门缝、孔洞和倒角仍需建模。检查近景、斜视、远景和往返移动。网页可加 `--stream`，离线分享保留默认单文件。[切换实验和复现步骤](REGIONS.md)

## 按工作选入口

| 工作 | 模块 | 调用范围和约定 |
|---|---|---|
| 直接架设支撑、灯条、面板 | [std/stock](../lib/stock.wl) | `mount` 安装 Plate、Post、Neon、Strut。Block 与 Pipe 可单独指定材质。Post 沿 Y，Strut 用两端点 |
| 定制开口框、轴套、弧梁、弯管 | [std/parts](../lib/parts.wl) | 在 `mesh` 中生成一次。frame 面朝 +Z，hub 从局部 Z=0 向 +Z，bow 沿 X 起拱，pipe 的引导轴不能平行于切向 |
| 切面、倒角、封盖、旋转体 | [std/form](../lib/form.wl) | 按相同顶点数连接截面，凸口才用 cap。封闭面从外侧看是逆时针 |
| 对齐、局部坐标与辅助轴 | [std/space](../lib/space.wl) | `mate(socket,plug)` 解出安装变换。`axes`、`grid` 仅在绘制阶段调用 |
| 约束、间隙、阵列排布 | [std/joint](../lib/joint.wl) | 仅在构建阶段。先用 fit 解一个基准，再用 check 核对独立基准。slot 计算中心位置 |
| 平滑过渡、波浪、折线、星形 | [std/profile](../lib/profile.wl) | `fair` 匹配两端的位置、一阶和二阶导数。尖角用 `spans` 保留分界 |
| 半透明薄片、清漆、导体 | [std/optics](../lib/optics.wl) | 介质用 ior，金属用 conductor，吸收用 transmission。单位见下文 |
| 泛光、遮挡与邻近表面染色 | [std/light](../lib/light.wl) | 在 `world` 中声明一个体积，然后放光源盒、吸光墙和反射盘。盒子使用中心和半尺寸，盘使用中心、朝向和半径 |
| 拉丝、接缝、潮湿、橱窗纵深 | [std/finish](../lib/finish.wl) | 材质输入按局部坐标系给出。recess 是平面视差近似，侧面可见时应另做真实几何 |
| 可复现的材质和实例差异 | [std/noise](../lib/noise.wl) | 位置或稳定编号作为输入。相同输入可重建相同细节 |
| 随机事件序列 | [std/random](../lib/random.wl) | 在模拟阶段设种子并推进状态。绘制阶段读取结果 |

## 让光照跟随装配

先分清哪盏灯会动。会动的车灯、手电和需要精确高光的灯保留在 `on view`。灯箱、橱窗和吊顶的柔光可交给 `std/light`。发光表面负责让物体看起来亮，光源盒负责把颜色传给周围的物体。相同光能只放一次。把两个中心都从同一安装点推导，改尺寸时才不会错位。

下面的程序把红色光源放在白色方块前面。`field.wall` 会遮挡静态和反射盘的间接光，不会生成可见几何。去掉这一行可以看到颜色的差异。

```wl
use field from "std/light"
use stock from "std/stock"
material White { surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}} }
world {
  field.volume(vec3(-3.0),vec3(3.0),0.25)
  field.source(vec3(0.0,0.0,1.87),vec3(0.5,0.5,0.09),vec3(4.0,0.0,0.0))
  field.wall(vec3(0.0,0.0,1.5),vec3(3.0,3.0,0.1))
  place stock.Block with White at translate(vec3(0.0))
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera {eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
  sun {dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
}
```

1. 先框住真正需要染色的区域。每轴格数为 `ceil((hi-lo)/cell)+2`，含两侧黑色边界。单轴最多 256，总格数最多 524,288，每格 4 字节。超预算先缩小范围，再调整格距。格距也会影响传播半径。
2. 在循环里复用安装坐标。最多 1,024 个光源盒与墙，合计覆盖格数计重叠不超过 8,388,608。用非负的线性 RGB。检查盒子是否穿墙，墙和光源同格时墙优先。
3. 小于格距的接触细节用 `finish.footprint(接收面局部偏移,半径)` 乘到材质遮蔽上。湿地法线用 `finish.waterFilm(平面XZ,观察距离,秒,湿度)`，湿度取 0 到 1。清漆只给有涂层的材料。
4. 用 `node wl.mjs web main.wl --verify --gpu-check -o index.html` 检查。移动相机看光源离开画面后受光面是否还亮，检查墙后和体积边界是否漏光。动态遮挡仍需实时阴影。

示例与边界检查见[离线渲染测试](../tests/lighting.browser.test.mjs)和[夜港实测](LIGHT.md)。

## 把材质和动态光写成可校验的数值

场景不需要体积光束或雨丝时，省略 `fog` 的 `shafts` 或 `rain` 字段。固定为零的表达式也可以由编译器消去。需要天气变化时把强度写成动态参数，引擎会保留相应能力。

把只改变颜色、高光或图案的动画写进 `surface`。只有轮廓需要变化时才写 `displace`，并在网格中声明 `displaced` 边界。把颜色和形变放在不同的 `uniform` 中。需要让一组物体独立变色时，用 `draw … tint` 传每个实例的颜色，在 `surface` 中读取 `f.tint`。编译器会追踪位移函数及其调用的辅助函数读取的参数。相机、几何、光照投影等条件不变时，只改颜色可复用阴影和深度。要让形变跟随暂停或拖动进度，用可停止的时间参数，避免在位移里直接读取 `v.time`。

先确定基材和长度单位，再添加涂层。下面的薄片厚 4 毫米，距离用米，三个吸收系数用每米。调厚度、视角和灯光，检查颜色变化。把 `coat_rough` 调高可让清漆高光变宽。`opacity` 是近似的标量混合，无法逐通道折射背景。

```wl
use optic from "std/optics"
use field from "std/light"
use stock from "std/stock"
material Enamel {
  surface(f) {
    let d=optic.path(0.004,dot(f.view,f.normal),1.52)
    let t=optic.transmission(vec3(210.0,90.0,19.0),2.0*d)
    return Surface{albedo:t*0.66,normal:f.normal,ior:1.52,rough:0.36,clearcoat:0.82,coat_rough:0.18}
  }
}
state seconds:f32=0.0
world {
  field.volume(vec3(-3.0),vec3(3.0),0.2)
  field.reflector(vec3(0.0,1.9,0.0),vec3(0.0,-1.0,0.0),1.3,vec3(0.82,0.54,0.35))
  place stock.Block with Enamel at translate(vec3(0.0))
}
on tick(dt){seconds=seconds+dt}
on view(_a) {
  camera {eye:vec3(1.5,1.0,3.0),look:vec3(0.0)}
  light {at:vec3(sin(seconds),0.9,1.2),radius:4.0,color:vec3(2.7)}
}
```

- **先检查几何。** 主视图、三层阴影和镜像会共同决定索引几何的驻留范围。复用同一网格，按装配边界划分超大部件。屏幕误差参数 `lod_px` 控制细节，分页自动完成。查看 `wl.renderer.geometry` 的 `active`、`capacity`、`uploaded` 和 `rebuilds`，记录正常行走与突然转向后各自的变化。短暂切镜会保留缓存。若当前几何长期小于容量的三分之一，超过 256 KiB 的缓冲区会在 120 帧后收缩。参数曲面另看 `wl.renderer.patches`。曲面有硬折痕时，先用 `spans` 明确分段数。引擎在换级前把位置、法线和 UV 一起过渡到父网格，折痕两侧仍然独立。相邻的两块独立曲面需自行保证公共边一致。
- **再检查光路。** `field.reflector` 代表一块已有墙面、地板或顶棚。圆盘朝向灯和接收面，颜色为线性反射率，半径与物体同单位。每个体积最多四个，避免重叠重复计光。动态灯变化时更新一次漫反射，固定墙体参与遮挡。检查关灯是否回到原色、转动法线后背面是否漏光。运动物体不能实时改变该遮挡场。
- **最后检查材质。** 空气到水的 `ior` 可先取 1.333，普通玻璃可先取 1.5。用 `optic.dielectric(1.5)` 应得到约 0.04。导体用 `optic.conductor(eta,k)` 算法向反射率，赋给 `albedo` 并设置 `metal:1.0`。金属常数来自选用材料的 RGB 近似。避免对导体再次套用玻璃公式。
- **排查启动。** 开发预览改动后刷新。检查 `wl.navigationMs` 和 `wl.load`，分别定位页面、程序解码、图形管线与首帧。分享时直接发送 `wl web` 生成的离线文件，避免让接收者重新编译源码。

## 五分钟做一件可检查的物体

[仪表源文件](../examples/fixture/main.wl)仅使用标准库，包含可移动视角、外框、弧形提手、两颗旋钮和 13 根发光刻度。先复现原件，再改尺寸。

```sh
node wl.mjs check examples/fixture/main.wl --json
node wl.mjs inspect examples/fixture/main.wl --parts
node wl.mjs web examples/fixture/main.wl --verify --gpu-check -o instrument.html
```

下面这一段可以单独保存为 `stand.wl`。两个端点和支座使用同一坐标系。改变跨度后，面板和支柱自动跟随。

```wl
use stock from "std/stock"
use joint from "std/joint"
part Stand(half:f32) {
  mount stock.Plate(vec3(0.0,0.54,0.0),vec3(half,0.04,0.23),#7895aa)
  for i in 0..2 {
    let x=joint.slot(i,2,2.0*half,0.1,0.2)
    mount stock.Post(vec3(x,0.25,0.0),0.25,0.05,#ae8450)
  }
}
world { mount Stand(0.6) }
on view(_a) { camera { eye:vec3(1.1,1.2,2.1),look:vec3(0.0,0.29,0.0) } }
```

将 `Stand(0.6)` 改为 `Stand(0.15)`，两个直径 0.1、净距至少 0.2 的支柱无法装入 0.3 宽的面板。`wl check` 只检查类型、阶段与着色器链接。`wl build`、`wl inspect` 或 `wl web` 执行装配，报告 `array does not fit the usable span`。保留失败条件，修正模型尺寸。

## 交给 AI 的建模约定

1. **先定尺度和接口。** 约定一单位一米，Y 朝上，局部 +Z 朝向观察者。标明原点、接触面和留空区。半尺寸参数填完整尺寸的一半。一个参数驱动外形、配件和约束。
2. **区分骨架和表面。** 会改变轮廓、遮住后物、投影或独立移动的部件做成立体几何。拉丝、纸纹、小污渍等交给材质。大面积重复面按物体编号改变颜色和布局。
3. **先装配再细化。** `joint.fit` 用孔径减销径，两端公差包含边界。刚性基准要求单位缩放和单位四元数。`joint.check` 角度填弧度或带 `deg` 的字面量。它只核对指定基准。任意网格碰撞需要另行检查。可动件先在构建期验尺寸，再用 `on view` 更新位姿。
4. **保持曲率。** 对齐相邻 `fair` 端点、导数方向和大小。若共享参数的两个区间长度分别为 h₁ 和 h₂，传给各段的一阶导数要乘各自 h，二阶导数要乘 h²。曲面接缝需要沿整条边满足条件。独立网格的公共边还要统一采样位置。弧梁挂点可以直接调用 `kit.bowHeight`。
5. **用误差预算决定细分。** 重复件用同一 mesh，优先把固定实例放进 world。画面变慢时，先对比移动和静止视角，再定位阴影、反射、主绘制及后处理。网格误差来自采样估计。保留锐边和细小结构需要近看、侧看并做移动检查。
6. **分层验证。** `--verify` 检查[受支持的编译优化](IR.md)。`--gpu-check` 用实际浏览器检查首帧。另做断网、交互、重启、近景和低性能设备复核。不得用剔除交互和降低分辨率来证明同画质提速。

[夜港多视角对照](STREET.md) · [更细的装配示例](ASSEMBLY.md) · [完整语言参考](LANGUAGE.md)

## 骨骼、形变与材质

1. 先判断运动改变的是整体、关节还是局部轮廓。整体用实例变换，连杆或骨架用 `pose`，局部形变用 `morph`。数据字段见[语言参考](LANGUAGE.md#skinned-geometry-and-sparse-shape-targets)。数值检查时固定单位、坐标轴、相机和时间。骨骼局部坐标要先转换到模型静止坐标系。
2. 先记录基准几何，再独立测外壳厚度与关节姿态。控制沿法线的间距，避免对同一部位反复扩张。用不同姿态检查轮廓、接缝、穿透和脚底位置。用 `pad` 给出保守的最大形变边界。
3. 按物理表面选 `std/finish`。织物使用 textile，注塑使用 molded，罩漆使用 lacquer。保持相同几何与灯光分别观察高光宽度、边缘和细节衰减。材质由创作者指定。
4. [可选人体工具包](../toolkits/gnm/README.md)只参与创作。相同角色的体型可以在编译前确定，常用表情可以先合成，再由作品驱动权重。保留原始参数和数据许可，发布前核对所用资源。机械部件不依赖此工具包。

### 分层表面与纤维方向

1. 用 `node wl.mjs catalog Surface --json` 查询字段、单位、默认值和边界。先选裸金属、电介质或涂层，再定反射宽度 `rough`、磨损分布和局部起伏。十六进制颜色会解码到线性空间。不要给所有物体加清漆。
2. `height` 表示底层微起伏。以米为单位时，0.0002 表示 0.2 毫米。外层可单独设置 `coat_normal` 或 `coat_height`。需要改变轮廓与投影的细节用几何表达。比像素小的起伏应按 `f.pixelSpan` 衰减。
3. 拉丝或编织可用 `grain:f.local.x` 指定沿局部 X 增长的连续坐标，也可以直接给世界空间方向 `tangent`。正的 `anisotropy` 沿此方向拉长高光，负值沿垂直方向。退化方向按各向同性处理。
4. 复用材质时保留整份返回值。只改需要的字段，避免在重建结构时漏掉底层纹理。W0303 提示常量越界，W0304 提示可静态识别的部分复制。可用同一几何、同一颜色和移动光源核对反射差异。

### 让几何、纹理和反射各自取向

- 沿曲线弯折的材料用 `form.arcTube`。它输出以米为单位的 `f.uv`，U 沿弧线，V 绕截面。需要固定在模型上的平面投影可用 `f.local.xy`，跨物体连续的投影可用 `f.world.xz`。
- `finish.axes(f.uv,30deg)` 独立旋转纹理坐标。高光方向取另一个连续坐标的梯度，例如 `s.grain=f.uv.x`。避免先对 grain 取余。显式设置的非零 tangent 优先。
- 闭环接缝用 `form.loopTube` 配合 `finish.winding`。给出两个方向的一圈尺寸和目标间距，函数会选择最接近的整数圈数。角度及间距会有小幅偏差。用 `node wl.mjs run examples/grain/main.wl` 分别切换纹理和高光。
- 已知吸收系数和厚度时用 `finish.layer`，单位分别为每米和米。只有透光率时用 `finish.glaze(base, 1.0, 0.21, vec3(0.8, 0.4, 1.0), 2.0)`。这里给出一层基准厚度的线性 RGB 单程透光率，排除界面反光。两倍厚度下单程透光率变为 `(0.64, 0.16, 1.0)`。引擎处理入射和出射的路径。保留底层法线、起伏和纹理方向。两种接口设置的是同一层，后一次会替换前一次。
- 让相机移动，灯和物体固定。看同一世界位置时，高光和倒影随视线移动，投影由遮挡物和光源决定。用 `wl catalog Surface` 查询单位。先写出基材，再用 `finish.glaze` 加清漆，最后用 `finish.film` 加液膜。要保留所有层就复制整个 Surface，避免重建时漏字段。
- 同画质比较时显式写 `universe {adaptive:false}`，另外核对实际画布尺寸和渲染比例。只写相机视角无法固定分辨率。
- 用 `wl catalog reflectionBranches` 和 `wl catalog rayEnvironment` 查多次分光与环境光。需要两次玻璃反射时可从 `reflectionBounces:3,reflectionLayers:1,reflectionBranches:2` 开始。分支数按整个像素计数，层数按每段计数。先让三路目标分别只出红、绿、蓝，再改为等亮白色核对能量。环境光可独立开启，使用 `sun` 的 ambient 系数。参考 [两次分光](../acceptance/07/mirror-branches.wl) 与 [镜中环境](../acceptance/07/mirror-environment.wl)。
- 如果颜色、吸收系数或位移已在 `compute` 中生成，声明 `storage dye:[vec4;257]`，在材质或顶点函数直接写 `dye[i].xyz`。需要平滑过渡时用 `mix(dye[i],dye[i+1],u)`。主画面和镜中图像都能使用最新值。只有 CPU 确实需要这份结果时再加 `readback`。多路输入触发 `W0308` 时检查目标设备限制，或将同长度的标量合成向量。见[绯织](../examples/silkfall/main.wl)。
- 要让画外物体随模拟变化，声明 `state dye:[vec4;6]=[vec4(0.0);6]`，在 `surface(f)` 中用 `sample_field(dye,3,f.uv).xyz` 取 3 列 2 行的颜色。按行写入，坐标夹至 [0,1] 后双线性插值。在 `rayMaterials:true` 下镜中材质、介质和顶点程序会自动读取同一份状态。位移、插值属性、颜色各用独立数组，就能单改颜色而跳过顶点计算。参考 [三个场的交互验证](../acceptance/07/mirror-field.wl)。
- 用 `label_mask("山|海",i,f.uv,0.0)` 从字形列表中选择一层。在 `surface` 里把覆盖率混入颜色，或驱动 `two_sided` 的 `opacity`。反射材质自动使用同一份字形纹理。系统字体不同会改变字形。参见[《山海》](../acceptance/07/mirror-label.wl)。
- 需要在镜中看到受光的浮尘时，用[网格材质](../acceptance/07/mirror-particle.wl)返回 `Surface{normal:f.normal,albedo:vec3(0.8),particle:true,phase:0.35}`。启用 `rayMaterials:true`。薄片声明 `blend two_sided`，并设置 `reflectionLayers`。改变 `phase` 正负值可切换前向和后向散射。`cloud` 不会自动转成反射几何。
- 两层打孔板的孔位需要重合时，用 [`material Screen two_sided`](../acceptance/07/mirror-masks.wl) 并返回带 `opacity` 的 `Surface`。镜中启用 `rayMaterials:true` 和 `reflectionLayers`。两层 50% 覆盖仍透过一半背景。需要半透明染色时用 `blend`，两层 50% 会透过四分之一。
- 镜中玻璃可按平行薄板处理时，设置 `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:1,reflectionBounces:2}`。用 `material Glass medium` 返回 `Medium{normal:f.normal,ior:1.5,rough:0.0,thickness:1.0,absorption:vec3(0.85,0.2,0.03)}`。正厚度控制光程，零厚度会一直追到下一个表面。移走玻璃检查底图，再设折射率为 1 且吸收为零验证同色。镜中玻璃与 blend 共用层数。见 [独立程序](../acceptance/07/mirror-medium.wl) 和 [适用范围](RAY-INSTANCES.md#镜中介质)。
- 需要磨砂玻璃或多方向的局部光泽反射时，先选 `rayRoughSamples:16`，用 `Medium.rough` 或 `Surface.rough` 改变粗糙度。闭合玻璃可以只给一个面设置粗糙度。先把粗糙度置零核对几何，再改变玻璃与靶面的距离，检查细节衰减。采样数是编译期常量，粗糙度可以在画面中逐点和逐帧变化。见[磨砂光路](../acceptance/07/mirror-frost.wl)与[性能和适用范围](FROST.zh-CN.md)。
- 镜中要穿过[嵌套玻璃](../acceptance/07/mirror-volumes.wl)时，给上面的 `cinema` 加 `rayMediumDepth:2`，把 `reflectionLayers` 改为 4。每个实体单独放置一个三角面绕序和法线均朝外的封闭网格，用 `material Glass medium two_sided` 返回 `Medium{normal:f.normal,boundary:true,ior:1.5,rough:0.0}`。在示例中按 1 或 2 分别移走外壳和内芯，空格清除染色。两个实体前后分离时，深度可降为 1，进出仍共占四层。此设置只影响次级光路。
- 要从镜中看到穿过雾箱的光束，设置 `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayMediumDepth:1,rayScatterSteps:8}`。沿用上面的封闭网格和 `boundary:true`，把折射率设为 1，在 `Medium` 里给出 `scattering:vec3(0.3),phase:0.0`。让聚光灯照进箱内。步数用 1 至 32 的整数字面量，省略时只算消光。薄片始终只算消光。运行 `node wl.mjs run acceptance/07/mirror-scatter.wl`，按空格在相同消光下切换散射和纯吸收，按 B 移动挡片。见[镜中单次体积散射](RAY-INSTANCES.md#镜中单次体积散射)和[实测](SCATTER.zh-CN.md)。
- 如果[镜面本身在玻璃内](../acceptance/07/mirror-origin.wl)，加 `rayOriginSolids:2`。探针从偏移后的镜面起点向眼睛方向延伸，越过眼睛、灯和遮挡物。沿途可能构成封闭边界的每个放置占一个名额，包括未包围起点的候选。两个嵌套外壳外没有其他候选时，用 `rayMediumDepth:2,rayOriginSolids:2,reflectionLayers:2` 即可透出。候选过多或包含层数超限都使该光路变黑。详见[实测](ORIGIN.zh-CN.md)和[《环流》源码](../examples/gyre/main.wl)。
- [两块玻璃互相穿过](../acceptance/07/mirror-overlap.wl)时，保留 `rayMediumDepth:2` 和 `reflectionLayers:4`，增加 `rayOverlap:true`。按每条光线的进入顺序，最后进入且尚未离开的实体决定折射率、消光和启用的散射参数。先入 A 再入 B 时，如果先出 A，仍留在 B 内，此时不再折射，依然消耗一层穿越预算。不要依赖放置顺序。避免共面边界。
- 若一个镜中目标只发光，可在每条返回路径直接写 `return Surface{normal:f.normal,unlit:true,glow:rgb}`。当全部可达的次级非介质材质都满足条件时，编译器自动移除次级光照分支。会受光的材质需要保留真实的光照属性。
- 用[直角棱镜](../acceptance/07/mirror-prism.wl)检查全反射。按 J 降低折射率，按 K 提高折射率，观察后方蓝色条纹和侧面橙环。全反射保留当前介质，用掉一个反射段，不占分光名额。若转向后目标消失，先检查 `reflectionBounces` 是否至少为 2。见[适用条件](RAY-INSTANCES.md#镜中封闭介质)。
- 需要从镜面看到另一个镜面后的目标时，可用 `cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,reflectionLayers:1}`。每段允许穿过一张薄片。先用白色金属镜、黑天光及自发光目标检查光路，再逐项加入灯光和材质。将段数改为 1 验证第二段目标确实消失。参见 [三段镜面](../acceptance/07/mirror-chain.wl)、[薄片顺序](../acceptance/07/mirror-layers.wl) 和 [折光仪](../examples/periscope/main.wl)。
- 平面镜需要真实角色、遮挡和姿势时，在 `on view` 写 `reflection{normal:vec3(0.0,0.0,1.0),height:0.0}`。把镜面模型放到与之匹配的 Z=0 平面，正面朝 +Z。镜面材质用 `mirror:1.0,metal:1.0,rough:0.0`。声明常量 `mirror:1.0,rough:0.0` 时反射图跟随主视图分辨率。其他情况默认半宽半高。每个视图一个平面，不递归。第一人称也要画出角色模型，镜子只能反射场景中存在的几何。
- 光滑曲面使用 `scene_reflection:1.0`，按当前帧追踪最强反射方向。画外光板可在 `on view` 用 `reflection_box(center,halfExtent,radiance)` 或 `reflection_sphere(center,radius,radiance)`，总共最多 16 个，每帧重新声明。它们仅为未命中的方向提供近似反射，不照亮场景。其它方向由环境补齐。需要完整镜像时用上面的平面镜。
- 轮廓要起伏，使用 `finish.ridgeOffset(p,n,axis,pitch,amplitude)` 加到曲面坐标，或从 `displace` 返回并声明位移界限。更细的纹路用 `finish.ridges(base,p,axis,pitch,amplitude,f.pixelSpan)`。方向沿纹路的横截面，周期和振幅与坐标同单位，法线为单位向量。不要在已带解析法线的曲面上再加同频斜率。可运行 `node wl.mjs run examples/lamina/main.wl`，拖动相机，空格关掉画外光板作对照。
- 用 `kit.pinnae` 生成有空隙的羽状薄片，声明 `material Fronds two_sided` 让两面都可见，只建一次几何。用 `finish.leaf` 指定叶脉、粗糙度和透光。改变轮廓靠几何，表面压纹用 height。

```wl
use finish from "std/finish"
use form from "std/form"
mesh Bend {
  form.arcTube(vec3(0.0),vec3(0.48,0.0,0.0),vec3(0.0,0.32,0.0),0.0,PI,0.062,0.0003)
}
material Fabric {
  surface(f) {
    let chart=finish.axes(f.uv,30deg)
    var s=finish.twill(chart,f.normal,f.pixelSpan,0.006,#526783,0.0)
    s.grain=f.uv.x
    s.ao=0.92
    return finish.layer(s,0.63,0.2,vec3(90.0,40.0,20.0),0.0006)
  }
}
world { place Bend with Fabric at translate(vec3(0.0)) }
on view(_a) {
  camera { eye:vec3(0.0,0.25,1.33),look:vec3(0.0,0.16,0.0) }
  sun { dir:vec3(1.0,1.0,2.0) }
}
```
