# UnoriWorldLang reference

For the optional top-level presentation declaration, see the [syntax, types, defaults, units, contracts and migration guide](story/API.md) and [player protocol](story/HOST.md). Ordinary programs keep their existing entry points.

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


# 演示语言与标准库　协议 1

核心表达式、模块、事件、阶段、绘图、相机和几何见 [语言手册](../LANGUAGE.md)。新增的顶层声明只允许在主文件出现一次。它可独立构成作品，也可与原有世界和绘制共存。没有此声明的旧程序不打包演示层。

```wl
program "小试" {}
input chapter:i32=0
presentation {
  theme:"light",brand:"实验室",accent:#007161,autoplay:false,
  controls:{chapter:{bind:"index"},level:{type:"i32",min:0,max:100,value:20,unit:"%"}},
  chapters:[
    {id:"opening",title:"观察结果",duration:8s,body:"当前水平 {values.level}%",
     nodes:[{kind:"control",id:"slider",control:"level",label:"试着拖动"}]},
    {id:"conclusion",title:"复核",duration:4s,wait:true,
     nodes:[{kind:"action",id:"reset",action:"reset",label:"恢复"}]}
  ],
  contracts:[{id:"restore",before:{"values.level":20},steps:[
    {action:"save",key:"origin"},{action:"set",changes:{level:40},after:{"values.level":40}},
    {action:"restore",key:"origin",after:{"values.level":20}}
  ]}]
}
```

也可用 `presentation from "story.json"` 引用本地 JSON。路径相对于主文件。内联语法由记录、数组、JSON 转义的双引号字符串、数字、布尔值、null 与六位颜色组成。字段名可省略引号。对象之间优先用逗号，数组里的换行不作分隔。长整数和精确小数用字符串。稳定标识以英文字母或下划线开头，后接英文、数字、下划线或短横线。重复标识只允许在不同章节复用同一种对象。对章节和对象的引用在构建期检查，错误从 E0110 语法或 E0270 声明诊断开始排查。

## 作品和对象

|字段|含义与边界|
|---|---|
|version、lang、theme|作品版本默认 1，语言默认 zh-CN，主题为 light 或 dark。brand、subtitle 显示于顶部。accent、foreground 和 background 指定颜色，font 指定字体族。|
|fonts|本地数组。每项 src、family、weight。构建时内嵌，子集和许可见 [排版说明](../TYPOGRAPHY.md)。|
|controls|以名字为键。已有 input 自动采用其 Wasm 类型。独立值提供 type 与 value，支持 bool、i32、f32、vec2 至 vec4、text。min、max 含边界，choices 限定取值，unit 用于写入校验，readonly 禁止宿主写入，label 和 step 用于显示和步长。精确类型使用 ledger.params。|
|bind|仅限输入。index 绑定从零开始的章节索引，paused 绑定布尔值。time、elapsed、simulation 为以秒计的全局、章内和固定步时间。progress 为 0 至 1。aspect 是宽高比。绑定值由时钟维护。|
|objects|三维或逻辑对象的公开清单。id、kind、parent、controls、position、anchor、visible。声明层级关联，三维几何在 part 和 mount 内执行父子变换。操作目标须经 controls 指向实际输入。|
|tracks|每项包含 control、keys、mode 和 clock。采样为 [非负秒,值] 的有序数组。线性 linear 为默认，另有 smooth 与 step。整数和布尔用 step。时钟可选 story 或 simulation。|
|ledger|内嵌对象或本地 JSON 文件名。定义列、主键、来源、版本、公式和参数，参看 [精确数据](../LEDGER.md)。|
|media|内嵌媒体数组，见下文。空数组也启用现场音频。|
|extension|默认关闭。true 允许宿主装入隔离、无导入的矢量 Wasm 组件。|
|toolbar、autoplay、loop|默认分别为 true、false、false。工具栏提供目录、位置、前后、连续播放与全屏。方向键与空格操作，F 键全屏。|

每章需要 id、title。duration 最短 0.001 秒，最长 86400 秒，默认 10 秒。kicker、body、label、focus 分别指定引题、说明、导航短名和焦点对象。layout 取 column、row、grid、split、hero、feature 或 stage。feature 为视觉主体留出右侧，cover 放大标题。stage 把主体交给 .wl 绘制。响应式布局用 columns 和 narrow 指定宽窄屏列数。可换章时用 set 写入一批初始值，clearFilter 清筛选，wait 在末尾等待操作，next 指定目标章，when:{control,equals,then} 满足时覆盖 next。cues 依时序填写 {id,at,set}。显式跳转按目标章入口和游标取样，模拟状态保留，精确还原用书签。

## 节点记录

nodes 是数组，每项有 id 和 kind。if 写状态路径，equals 指定可见条件。tone 可选 accent、note、primary 等。支持字符串中模板 `{values.x}`、`{totals.profit}`、`{outputs.signal}`。普通节点随属性或章节变更刷新。高频运动使用语言绘制和时钟驱动，不逐帧重建 DOM。

|kind|字段|
|---|---|
|group|layout 为 row、grid 或列，支持嵌套 nodes、columns、narrow。|
|text、label|text 和 level，标题可用 2 或 3，size 以 em 计。rich、vertical、motion、flow 或 path 见排版示例 examples/typebook。label 加 position，空间投影标注见 examples/callout。|
|metric|label、path 或 value、unit、note。原始金额和精确字符串保持一致。|
|comparison|field 指定合计字段，显示基准、目标和差额。labels 可改 base、target、delta。需先创建平行分支。|
|action|label、action 及宿主命令字段。actions 顺序执行至首次拒绝。active 加 equals 可显示选中态。动作组的每项独立提交，需要原子性的值放在同一 changes。|
|control|control 指向参数。布尔用开关，文本用文本框，数字用滑块。min、max、step 可局部覆盖。|
|chart|type、rows、series、unit、title。可用 fields 从合计中选指标，或用 group、measure、drill 关联层级。点击选择，双击或回车下钻。可用 select:{field:"value",control:"demand"} 将值和选择同时提交，见 examples/linked。映射到 i32 或 f32 的十进制字符串只用于几何投影。20 种映射和事件见 [图表](../CHARTS.md)。|
|list、source、image|items 和 ordered，或 label、text、url，或本地 src。链接仅在明确点击时打开。|

## 媒体、验证和迁移

media 的 id 互异。kind 为 ambient、voice、effect 或 caption。start 和 end 按秒表示左闭右开区间。可给 chapter 使用局部游标。音频 src 可为 WAV、MP3 或 Ogg。volume 在 0 到 1，loop 可重复播放。text 作为字幕。浏览器负责解码和输出，播放器按叙事时钟纠偏。浏览器可能要求点击才能发声，公开端口可查 blocked。严格采样同步须使用专门音频系统。测试实际口径在 tests/media.browser.test.mjs。

contracts 数组每项由 id、before、invariant、steps 和 after 组成。断言是路径与精确值的映射，支持 `"$unchanged"`、`{equalsPath:"totals.profit"}` 和 events 字符串数组。step 可给 action、ticks、before、after 和 expect。invariant 在每个采样步检查。静态诊断、IR 等价、样本行为与视觉分别报告。缺失路径或无断言记为未知，失败返回源位置、期待值、实际值和首个失败步的回放前缀。

旧作品可保留原有渲染和输入，先在主文件加入声明，再将章节、速度等状态拆为 input。命名端口在 release 保留，内部地址和调试工具不可用。首轮改造可先选 stage 保留原画面，避免导航与旧按键冲突。演示版需要在浏览器内运行，终端 exec 仅运行原 Wasm 仿真，完整回放用 contract 或发布版测试。
