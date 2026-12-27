# UnoriWorldLang reference

UnoriWorldLang (`.wl`) describes a real-time 3D world: its geometry, materials, simulation, input, camera work and time.
One source compiles to one self-contained WebAssembly file holding the logic, the generated WGSL shaders, mesh data, parametric surface functions, detail levels, and the spatial index.

## A complete program

The test suite compiles and runs this block.

```wl
program "Bouncing ball" { tick_rate: 120hz, triangles: 200000, draws: 50 }

use noise from "std/noise"

const FLOOR: f32 = 0.0
state height: f32 = 4.0
state speed: f32 = 0.0
state hits: i32 = 0
event Bounced(force: f32)

on tick(dt) {
  speed -= 9.8 * dt
  height += speed * dt
  if height < FLOOR + 0.5 && speed < 0.0 {
    height = FLOOR + 0.5
    emit Bounced(-speed)
    speed = -speed * 0.8
  }
}
on key "Space" down { speed = 6.0 }
on Bounced(force) { if force > 0.5 { hits += 1 } }

mesh Ball {
  let n = 16
  for j in 0..n + 1 { for i in 0..n + 1 {
    let a = f32(i) / f32(n) * TAU
    let b = f32(j) / f32(n) * PI
    vert(vec3(sin(b) * cos(a), cos(b), sin(b) * sin(a)) * 0.5)
  } }
  for j in 0..n { for i in 0..n { let k = j * (n + 1) + i; quad(k, k + 1, k + n + 2, k + n + 1) } }
}
mesh Slab { let a = vert(vec3(-5.0, 0.0, -5.0)); vert(vec3(-5.0, 0.0, 5.0)); vert(vec3(5.0, 0.0, 5.0)); vert(vec3(5.0, 0.0, -5.0)); quad(a, a + 1, a + 2, a + 3) }

material Paint {
  surface(f) { return Surface { albedo: f.tint.xyz * (0.7 + 0.3 * noise.value3(f.local * 9.0)), normal: f.normal, rough: 0.4 } }
}
timeline orbit: 10s { track angle: f32 linear { 0s => 0deg
    10s => 360deg } }

world { place Slab with Paint at translate(vec3(0.0)) tint vec4(#6f8f5a, 1.0) }

on view(_alpha) {
  let a = orbit.angle(now() % orbit.duration)
  camera { eye: vec3(sin(a) * 8.0, 4.0, cos(a) * 8.0), look: vec3(0.0, 1.0, 0.0), fov: 45deg }
  sun { dir: vec3(0.4, 1.0, 0.3), color: vec3(3.0, 2.8, 2.5) }
  draw Ball with Paint at translate(vec3(0.0, height, 0.0)) tint vec4(#e0663a, 1.0)
  text(vec2(24.0, 24.0), 20.0, vec4(1.0), LEFT, "Bounces {hits}")
}
```

## Drawing vector content

`on view` can draw a retained SVG overlay. Use `hud_size()` for its logical width and height. The height is 720 units. The origin is the upper left, positive y points down, and the width follows the stage. Set `aspect: 1.7777778` in `program` for a fixed 16:9 stage that fits inside the window. Without it the stage fills the viewport.

| Operation | Geometry |
|---|---|
| `text(pos, size, color, align, string)` | Text at the top edge, aligned by `LEFT`, `CENTER` or `RIGHT` |
| `rect(pos, size, color, radius)` | Filled rectangle with optional rounding via the last argument |
| `circle(center, radius, color)` | Filled circle |
| `line(a, b, width, color)` | Stroked segment |
| `curve(a, b, c, d, width, color)` | Cubic Bézier from a to d with controls b and c |
| `radial(center, radius, inner, outer)` | Circle with a radial transition between two colours |

Positions and sizes of rectangles are `vec2`, colours are RGBA `vec4`, radii and widths are `f32`. Shapes follow drawing order. The command buffer holds 8,192 words per frame. Text uses system fonts, so glyph selection can vary between platforms.

Pointer coordinates use the stage centre and half-height as the unit. Positive y points up. On the 16:9 stage, convert to drawing coordinates with `vec2(640.0 + p.x * 360.0, 360.0 - p.y * 360.0)`. The [binary stars example](../examples/binary/main.wl) includes a draggable slider, a projected orbit and keyboard controls.


# UnoriWorldLang 使用手册 · 从任务找到零件

适合让编程智能体在已有仓库里新建或修改一个交互场景。开发机需要 Node.js 22 或更高版本。接收者只需要用支持 WebGPU 的浏览器打开 HTML。

**沿线摆放与运动**　用 `node wl.mjs catalog 路线 --json` 找到 `std/route`。只写一条 XZ 中线，几何、相机、移动物体、小地图都可从它取样。输入四个相邻控制点，参数从 0 到 1 走过中间两点。单位为米，局部负 Z 朝前，偏移正数靠右。

```wl
use path from "std/route"
// a、b、c、d 是连续的 vec2 控制点。以下写在函数里。
let f=path.segment(a,b,c,d,u)
let marker=path.pose(f,3.0,0.0)
let eye=path.point(f,-1.0,2.2)
let du=path.advance(f,lateral,speed*dt)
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
mesh R