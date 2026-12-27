# UnoriWorldLang 使用手册 · 从任务找到零件

适合让编程智能体在已有仓库里新建或修改一个交互场景。开发机需要 Node.js 22 或更高版本。接收者只需要用支持 WebGPU 的浏览器打开 HTML。

**最短路径**　先查用途，再读取命中的声明。找到零件后，只加载相关示例。下面的命令在仓库根目录运行。

```sh
node wl.mjs catalog
node wl.mjs catalog 装配约束 --json
node wl.mjs catalog kit.frame
node wl.mjs catalog stock.Post --json
node wl.mjs catalog 间接光 --json
node wl.mjs catalog field.source
node wl.mjs catalog field.reflector --json
node wl.mjs catalog 折射率 --json
node wl.mjs catalog optic.transmission
node wl.mjs inspect examples/nightport/main.wl
```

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
