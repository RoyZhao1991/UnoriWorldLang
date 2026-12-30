# UnoriWorldLang

## WorldLang v0.12.0-alpha.2 · 阶段预发布版

[下载开发包](https://github.com/RoyZhao1991/UnoriWorldLang/releases/download/v0.12.0-alpha.2/WorldLang-0.12.0-alpha.2-SDK.zip) · [下载离线体验包](https://github.com/RoyZhao1991/UnoriWorldLang/releases/download/v0.12.0-alpha.2/WorldLang-0.12.0-alpha.2.zip) · [版本说明](releases/README.md) · [文件校验](https://github.com/RoyZhao1991/UnoriWorldLang/releases/tag/v0.12.0-alpha.2)

解压开发包后，用 Node.js 22+ 执行 `node wl.mjs web examples/equation-orbit/main.wl --verify --release -o orbit.html` 即可导出《弦环》。只想体验的话，完整解压离线包，用支持硬件 WebGPU 的 Chrome 或 Edge 打开 `index.html`，即可试用六个交互演示。本版对应引擎 `a7e98f4`，跨设备一致性、多光路焦散和稳定 4K 帧时仍待验。

[增量开发与同改验收](docs/INCREMENTAL.zh-CN.md) · [《弦环》](examples/orbit-domains/world/main.wl) · [频段均衡实验](examples/signal-gain/main.wl) · [方程追溯](docs/EQUATION-TRACE.zh-CN.md) · [三方实测](docs/PEERS-NEXT.zh-CN.md)

[百万三角形拾取实测](docs/PICK-ENGINES.zh-CN.md) · [独立 WL 程序](acceptance/09/09.01.wl) · [计数诊断与修复](docs/COUNT-REPAIR.zh-CN.md)

[掠射角精度校正候选](docs/GRAZING.zh-CN.md) · [场景反射简写](examples/breakwater-intent/main.wl) · [参数推导](docs/CINEMA-INTENT.zh-CN.md) · [光路选择](docs/RAY-PLAN.zh-CN.md) · [光学公式复用](docs/SHARED-OPTICS.zh-CN.md) · [架构与同画质复核](docs/ARCHITECTURE.zh-CN.md)

[《岬灯》源码](examples/breakwater/main.wl) · [《潮线》源码](acceptance/07/mirror-deep.wl) · [镜中深水、程序诊断与实测](docs/DEEP.zh-CN.md)

[《蝶影》源码](examples/lattice/main.wl) · [《镜中光阑》源码](acceptance/07/mirror-perforated.wl) · [介质覆盖与折射接缝](docs/PERFORATION.zh-CN.md) · [《昼针》源码](acceptance/07/mirror-cache.wl) · [首交点缓存与使用代价](docs/HIT-CACHE.zh-CN.md)

[《潮汐》源码](examples/orbits/main.wl) · [镜中点云验收](acceptance/07/mirror-cloud.wl) · [GPU 点云反射与逐阶段实测](docs/CLOUD-RAYS.zh-CN.md) · [镜中粒子分组灯表](docs/MOTE-PATH.zh-CN.md) · [稀疏点云与空区剔除](docs/CLOUD-GAPS.zh-CN.md)

[《山海》源码](acceptance/07/mirror-label.wl) · [镜中题签及字形复用](docs/LABEL.zh-CN.md)

[《鳞光》源码](examples/motes/main.wl) · [镜中粒子与百周期实测](docs/PARTICLE.zh-CN.md) · [动态实例三引擎对照](docs/DYNAMIC-TINT.zh-CN.md)

[镜中裁切源码](acceptance/07/mirror-masks.wl) · [四样本覆盖与单次遍历实测](docs/MASKS.zh-CN.md)

[《绯织》源码](examples/silkfall/main.wl) · [镜中光谱](acceptance/07/mirror-storage.wl) · [镜中游标](acceptance/07/mirror-storage-motion.wl) · [GPU 直读与性能实测](docs/STORAGE.zh-CN.md) · [几何数据与绘制命令实验](docs/DIRECT-DELIVERY.zh-CN.md)

[《潮镜》源码](examples/tideglass/main.wl) · [镜中网格](acceptance/07/mirror-field.wl) · [动态网格与光束实测](docs/BEAM.zh-CN.md) · [动态四色六组优化](docs/CHROMA-PROBES.zh-CN.md)

[《灯阙》源码](examples/lantern/main.wl) · [镜中光束实验](acceptance/07/mirror-scatter.wl) · [体积散射与光束加速](docs/SCATTER.zh-CN.md) · [GPU 计时与慢帧](docs/TIMERS.zh-CN.md)

[《环流》源码](examples/gyre/main.wl) · [镜内介质实验](acceptance/07/mirror-origin.wl) · [起点介质、光路加速与逐帧诊断](docs/ORIGIN.zh-CN.md)

[交叠玻璃程序](acceptance/07/mirror-overlap.wl) · [镜中介质与编译器光照优化实测](docs/OVERLAP.zh-CN.md)

[《雾帘》源码](examples/veil/main.wl) · [磨砂光路实验](acceptance/07/mirror-frost.wl) · [粗糙反射和折射实测](docs/FROST.zh-CN.md)

[《凝光》源码](examples/lucid/main.wl) · [嵌套玻璃](acceptance/07/mirror-volumes.wl) · [临界角实验](acceptance/07/mirror-prism.wl) · [嵌套介质与全反射实测](docs/VOLUMES.zh-CN.md)

[《星仪》源码](examples/syzygy/main.wl) · [多次分光和环境光](docs/RAY-INSTANCES.md#多次分光与环境光) · [光学、性能与稳定性实测](docs/BRANCHES.zh-CN.md) · [70 项复核](docs/PROGRESS70.zh-CN.md)

[《日晷》源码](examples/solstice/main.wl) · [镜中玻璃](docs/RAY-INSTANCES.md#镜中介质) · [光学复核与延迟光照实测](docs/PRISM.zh-CN.md)

[《折光仪》源码](examples/periscope/main.wl) · [多段镜面与薄层](docs/RAY-INSTANCES.md#多段镜面与薄片) · [画面与性能实测](docs/MIRROR-RESULTS.zh-CN.md)

[《回环》运行与操作](examples/filament/README.md) · [完整 .wl 源码](examples/filament/main.wl) · [次级光线材质](docs/RAY-INSTANCES.md) · [动态骨骼反射](docs/RAY-SKIN.md) · [快照验证](docs/BUDGET-VALIDATION.md)

[70 项语言能力复核](docs/PROGRESS70.zh-CN.md) · [同画质性能实测](docs/PERFORMANCE.zh-CN.md) · [综合粒子作品](examples/continuum/README.md) · [AI 编程试用](docs/AI-TRIALS.zh-CN.md) · [历史基线](docs/LANGUAGE70.zh-CN.md) · [原始实现记录](docs/WORLD70.zh-CN.md) · [GPU 计算与粒子](docs/UNIVERSE.md) · [空间与镜头](docs/SPATIAL.md) · [渲染与光学](docs/CINEMA.md) · [Shader 研究](docs/SHADERS.md)

[北京数据集团演示](examples/beijing/index.html) · [研发与验收](docs/story/ACCEPTANCE.md) · [需求追踪](docs/story/TRACE.md) · [演示语言](docs/story/API.md) · [创作 Skill](.agents/skills/worldlang-story/SKILL.md) · [现场协议](docs/story/HOST.md) · [经营推演](examples/annual/main.wl)

[English](README.md) · [语言参考](docs/LANGUAGE.md) · [实测报告](REPORT.md) · [Apache-2.0](LICENSE)

**UnoriWorldLang 是一门为 AI 创作三维交互世界而设计的编程语言。** 用 `.wl` 描述场景、材质、运动和交互，编译器将它们打包成一个使用 WebAssembly 和 WebGPU 的 HTML 文件。接收者用浏览器就能离线演示和交互，无需安装沧循、登录账号、连接服务器或调用模型。

[下载《双星之舞》· 79 KiB](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/binary/index.html) · [阅读示例源码](examples/binary/main.wl) · [了解编译流程](docs/LANGUAGE.md#compiler-pipeline)

将示例保存为 HTML 文件，用浏览器打开。拖动质量比滑块，观察两颗星的轨道如何变化。这个矢量示例无需 WebGPU，下面的三维作品需要 WebGPU。

### 材质与动作交互预览

[打开 Mira](examples/motion/index.html) · [角色制作工具包](toolkits/gnm/README.md) · [骨骼与形变格式](docs/LANGUAGE.md#skinned-geometry-and-sparse-shape-targets)

保存 HTML 后可在支持 WebGPU 的浏览器离线打开。拖动镜头、切换动作、查看骨骼，或在同一灯光下比较织物和注塑材质。人物制作工具使用[独立授权的 Google 模型](toolkits/gnm/NOTICE)。底层骨骼、蒙皮、形变也支持机械装配等非人形对象。

![Mira 交互页实机截图](evidence/mira.png)

### 推近、行走与细节过渡 · 0.11

[下载《夜港》](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [下载《潮汐放映社》](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/tides/index.html) · [同机位画面对比](docs/motion.html) · [实测报告](docs/MOTION.md) · [数据](evidence/motion-11.json)

走近橱窗看斜面上的小字，再沿街观察车身和店铺的轮廓。两部作品沿用 0.10 的场景源码。编译器估算不同距离下能看见哪些细节，分析画布里哪些内容会改变。运行时调整矢量绘制密度，复用字形，让局部网格逐渐过渡。

在 M4 上以 1080p 测《夜港》，720 组相邻帧的渲染误差变化均值下降 46%。实时行走时每帧 CPU 平均耗时下降 27%，帧率保持约 60 帧，沿街路线 GPU 耗时中位数增加 1.8%。《潮汐放映社》正面近景平均像素误差下降 55%，同机位 GPU 耗时中位数下降 14%。下载仓库后打开 `docs/motion.html`，可拖动分隔线逐处对比。

### 把二维动画放进三维场景 · 0.10

[下载《潮汐放映社》](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/tides/index.html) · [下载透明潮位仪](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/gauge/index.html) · [示例源码](examples/tides/main.wl) · [实测与局限](docs/TARGETS.md)

![把二维动画放进三维场景 · 0.10](evidence/tides-10.png)

橱窗里两台屏幕共享一幅动态海景。右上角的潮位仪独立刷新，同一份绘图代码还能单独做成透明组件。拖动环视，滚轮缩放，空格暂停，G 切换玻璃，H 隐藏提示，R 复位。两个示例都可以在支持 WebGPU 的浏览器中离线打开。

在 M4 上，1024 × 1024 动态卡片的 GPU 主命令耗时中位数由 0.558 ms 降到 0.089 ms，计入上传和队列等待后总体耗时基本持平。包含玻璃、灯光和三块屏幕的完整橱窗在 1280 × 720 下，GPU 主命令耗时中位数为 1.178 ms。

### 局部精度和渐进过渡 · 0.9

[六机位对照](docs/regions.html) · [实测与局限](docs/REGIONS.md) · [离线和分包用法](docs/WEB.md)

静态不透明大网格可分区细化，退远时顶点逐渐贴合下一层表面。`wl web` 默认仍是单文件离线页，部署到服务器时可加 `--stream` 按需加载。

夜港首屏实测只请求了 44 个细节包中的 1 个。固定镜头跨档时，最大突变从 6,287 像素降到 314。移动镜头下，残差变化的 P95 上升 4.8%。M4 上 GPU 中位耗时增加 2.1%，P95 下降 0.8%。

### 按需几何与动态反射光 · 0.8

[![夜港的车漆、玻璃和金属轮辐近景](evidence/close-08.png)](docs/NEXT.md)

[下载夜港离线页](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [六机位对照页](docs/next.html) · [性能和限制](docs/NEXT.md) · [AI 使用手册](docs/AI-GUIDE.md)

主视图、阴影和镜像共享按需上传的几何页。最多四块固定反射面可响应移动光源的一次漫反射。用 `node wl.mjs catalog 折射率 --json` 查找金属、薄片、透明涂层的数学函数，`node wl.mjs inspect examples/nightport/main.wl` 查看几何和光场开销。

Apple M4 上与 0.7 同条件对照，1080p 八机位每版 4,608 帧，GPU 中位耗时下降 9.2%，P95 下降 6.2%。另测近景每版 1,728 帧，P95 下降 13.4%。店面机位中位耗时增加 0.9%。Chrome 离线页首帧中位数从 524 降至 482 毫秒。首帧的索引几何显存分配减少 55.6%，跨机位累计上传量增加。

### 光照与材质 · 0.7

[![夜港主街的光照、材质和路面积水](evidence/street-07.png)](docs/LIGHT.md)

[下载交互夜港](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [五组画面对照与性能报告](docs/LIGHT.md) · [AI 使用手册](docs/AI-GUIDE.md)

编译器把固定光源和墙体的影响存入三维光场。移动物体也能在经过街角时接收到橱窗的颜色。清漆、拉丝、水膜和接触暗部可以分别使用。输入 `node wl.mjs catalog 间接光 --json` 查看声明和用例。

Apple M4 实测 1080p，每版 4,608 帧。主视图几何量保持一致，GPU 中位耗时从 2.639 降至 2.473 ms，P95 从 6.338 降至 6.286 ms。车旁近景 P95 上升 11.7%。离线页增加 158.6 KiB。仅换引擎、保留旧场景时中位耗时降低 3.1%。

### 按用途找零件 · 0.6

[![夜港的桥梁、商铺与港区](evidence/bridge-06.png)](docs/STREET.md)

[AI 使用手册](docs/AI-GUIDE.md) · [五个机位与实测性能](docs/STREET.md) · [查看独立仪表示例](examples/fixture/main.wl) · [下载新版夜港](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html)

在项目根目录运行 `node wl.mjs catalog` 查看模块。用 `node wl.mjs catalog 装配约束 --json` 获取真实签名和示例。店铺雨棚、过街桥和仪表提手复用同一个弧梁生成器，挂点沿同一条曲线定位。刚性接口的孔轴间隙、双端安装偏差和阵列净距在构建时检查。

### 用部件装配世界 · 0.5

[![夜港的街道、招牌、灯笼和跑车](evidence/nightport-gt.png)](docs/ASSEMBLY.md)

一份轮组装配四次得到底盘。把同一款车装进街道，在展台上又能将它拆开。商店也遵循这套规则，从灯罩、灯帽和吊点，到整排店面。`part` 定义局部结构，`mount` 连接子件。编译器为静态街景算好位置，活动件在 WebAssembly 中更新。

[打开装配指南与测量](docs/ASSEMBLY.md) · [下载整车展台](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/atelier/index.html) · [下载双级叶轮](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/impeller/index.html)

用支持 WebGPU 的浏览器打开下载的 HTML。两个展台均可按 **E** 拆装，按空格切换转动，拖动环视，滚轮缩放。整车可按 **C** 换漆色，按 **7 / 8 / 9** 检查灯组、车尾和轮组。

[![拆解状态的两级叶轮](evidence/impeller.png)](examples/impeller/main.wl)

### 夜港 · 潮汐信使 · 0.9

[![水母光影、霓虹灯牌与雨后街道的实时三维画面](evidence/bridge-09.png)](examples/nightport/main.wl)

[下载单文件离线游戏](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/nightport/index.html) · [查看场景与控制代码](examples/nightport/main.wl) · [0.4 版历史数据](docs/NIGHTPORT.md)

沿街依次接入三座信标。**WASD** 移动，拖动鼠标观察，**Shift** 冲刺，靠近后按 **E** 接入。**H** 隐藏界面，**G** 显示首座信标的局部坐标轴，**R** 重新开始。可用 `npm run nightport` 本地开发。

三维文字、灯光范围筛选、深度与遮蔽复用都在通用渲染器里。场景使用样条断面、装配部件、参数曲面与程序化材质。游戏逻辑和场景美术写在 `.wl` 中。

### 听雨 · 0.3

[![月下水榭、花窗和拱桥](evidence/courtyard.png)](examples/courtyard/main.wl)

[下载离线三维场景](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/courtyard/index.html) · [画面对照与实测](docs/RENDERING.md) · [查看曲面公式](examples/courtyard/main.wl)

用支持 WebGPU 的浏览器打开。拖动改变视角，按 **G** 显示坐标轴和网格，**L** 控灯，**M** 切换水面倒影，**空格** 暂停，**H** 切换标题，**R** 复位。开发时可用 `npm run rain` 预览。

`patch` 让模型直接用公式描述曲面。GPU 按视角生成需要的网格，已生成的网格可以重用。在一台 M4 上以 1080p 实测，新造型的 GPU 帧耗时中位数为 **5.55 毫秒**。同造型固定最高精度为 8.11 毫秒，按每种形状的实际最高需求固定精度为 5.81 毫秒，原简化场景为 5.38 毫秒。这组数字不含启动和显示等待。

| 动画短片 · First Light at the Orrery | 可玩示例 · Skerry |
| --- | --- |
| [![天文仪与晨光](evidence/film-3.jpg)](examples/orrery/main.wl) | [![小岛上的滚动游戏](evidence/game-1.jpg)](examples/skerry/main.wl) |

## 为什么做成一门语言？

**有些错误，编译时就能发现。** 比如把运动逻辑写进绘制代码，屏幕刷新越快，物体就可能跑得越快。下面是一个完整程序。圆点按固定时间步长绕行，按空格回到起点。多画一帧不会改变它的位置。

```wl
program "Orbit" { tick_rate: 60hz, aspect: 1.7777778 }
state angle: f32 = 0.0

on tick(dt) { angle += dt }
on key "Space" down { angle = 0.0 }
on view(_alpha) {
  let p = vec2(640.0, 360.0) + vec2(cos(angle), sin(angle)) * 180.0
  circle(p, 24.0, vec4(#58c7ff, 1.0))
}
```

将这段代码保存为 `orbit.wl`，在仓库根目录运行 `node wl.mjs web orbit.wl --verify -o Orbit.html`，然后用浏览器打开 `Orbit.html`。

试着把 `angle += 0.1` 写进 `on view`。即使写入操作藏在另一个模块的函数里，编译器也会报 `E0240`，指出哪一行改了状态。AI 编程工具可以通过 `node wl.mjs check orbit.wl --json` 读取出错位置和修改建议。[查看各阶段允许的操作](docs/LANGUAGE.md#phases-and-effects)

- **提前算好静态部分。** 编译器为每个网格生成最多五档细节，并为静态物体建立空间索引。运行时，WebAssembly 负责模拟，并根据实际镜头选择要画的几何体。JavaScript 宿主把绘制指令提交给 WebGPU。[几何与可见性](docs/LANGUAGE.md#geometry-detail-and-visibility)
- **逐个程序验证优化。** 启用 `--verify` 后，独立校验器会比较优化前后的中间代码，验证模拟、可见性裁剪和绘制列表生成的行为是否一致。无法证明某项安全检查可以删除时，编译器会保留它。验证在构建时完成，范围不含着色器、浏览器宿主和最终机器码。[验证范围](docs/IR.md#what-verify-checks)
- **让文字和图形保持清晰。** 文字、线条和曲线由独立的 SVG 图层绘制。设备负载高时，渲染器可以单独降低运动画面的三维分辨率，画面静止后再恢复。[缩放与播放实测](docs/WEB.md)

## 性能提升了多少？

[0.1 版原始测试](REPORT.md#speed-this-version-against-the-first-one)在同一台 Apple M4 上用 Chrome 对比了引擎的初版和优化版。两版均以 1920 × 1080 回放相同输入，场景状态、三角形数量和画质设置一致。每组 GPU 计时采集 192 帧，每个场景抽取四个状态比对，像素值最大差异为 1/255。

| 指标 | 初版 | 优化版 | 降幅 |
| --- | ---: | ---: | ---: |
| 天文仪短片 · GPU 单帧耗时中位数 | 10.416 ms | 9.312 ms | 10.6% |
| 小岛游戏 · GPU 单帧耗时中位数 | 10.463 ms | 8.411 ms | 19.6% |
| 小岛游戏 · GPU 单帧耗时 P95 | 16.038 ms | 11.913 ms | 25.7% |
| 小岛游戏 · GPU 纹理内存 | 180.6 MB | 122.6 MB | 32.1% |

[查看原始数据](evidence/results.json)。另一次 [0.2 版自适应分辨率测试](docs/WEB.md)在模拟 4K 屏幕上短时播放天文仪短片，平均帧率从 29.74 提升到 57.90 FPS。此时运动画面的三维缓冲区降至 2227 × 1253，这部分流畅度提升有分辨率代价。

UnoriWorldLang 是沧循（Unori）的实验性开源组件。当前点光源还不能投射阴影，模型切换细节档位时也可能出现跳变。以上数据来自一台机器上的两个场景，尚未做跨引擎对照，入门级办公电脑仍待实机验证。

## 发布和签名

用 `node wl.mjs web scene.wl --release -o scene.html` 生成精简版，移除调试入口和内部名称，保留公开的 `wl.io` 端口与许可声明。加上 `--sign 名称` 可以离线签名。签名能识别签署后的改动，不能阻止复制或编辑。核对作者时，请从独立可信的渠道取得公钥。

[创建密钥、发布及验证步骤](docs/RELEASE.md) · [签名示例](evidence/release-sample/Binary.html) · [示例公钥](evidence/release-sample/example.pub)

## 构建交互网页

制作端使用 Node.js 22 或更高版本，无需安装依赖。只需要把生成的 HTML 文件发给接收者。用现代浏览器直接打开，首次播放也可以离线。

```sh
git clone https://github.com/RoyZhao1991/UnoriWorldLang.git
cd UnoriWorldLang
node wl.mjs web examples/binary/main.wl --verify -o Binary.html
node wl.mjs web examples/orrery/main.wl --verify -o Orrery.html
node wl.mjs web examples/skerry/main.wl --verify -o Skerry.html
```

[双星之舞](examples/binary/main.wl) 使用 WebAssembly 和矢量图形，关闭 GPU 加速也能运行。拖动滑块改变质量比、间距和轨道倾角，拖动星图调整视角。左右方向键切换章节，上下方向键调整参数，空格暂停，R 重置。

![双星之舞](evidence/binary.png)

## 本地开发预览

准备 Node.js 22 或更新版本，以及支持 WebGPU 的浏览器。项目使用 Node 内置模块，无需安装依赖。

```sh
npm run film
```

打开终端打印的本地地址。短片播放时，按空格暂停或继续，用方向键快进或回退，按 R 重播。按 Ctrl+C 关闭本地服务器。

运行 `npm run game` 启动游戏。用 WASD 或方向键移动，空格跳跃，拖动鼠标转动镜头，滚轮缩放，点击发出脉冲，按 R 重新开始。

试着调整 [游戏源码](examples/skerry/main.wl) 里的 `GRAVITY`，再刷新浏览器。跳跃轨迹会跟着改变。

## 编译与验证

```sh
node wl.mjs check examples/skerry/main.wl
node wl.mjs build examples/skerry/main.wl -o skerry.wasm
node wl.mjs exec examples/skerry/main.wl --ticks 480
node wl.mjs verify examples/skerry/main.wl
```

`npm test` 运行自动化测试。浏览器测试需要 Chrome 和可用的硬件 WebGPU 适配器。若程序找不到 Chrome，可将环境变量 `CHROME` 指向浏览器可执行文件。

请仅运行可信源码和网页。详见[验证范围](docs/IR.md)和[实测限制](REPORT.md)。

`npm run verify` 校验七个示例。运行 `npm run bench` 可复测性能并与 `baseline/` 对照，结果会覆盖 `evidence/` 中的测量文件。

## 项目

由 [Roy Zhao](https://github.com/RoyZhao1991) 发布，采用 [Apache License 2.0](LICENSE)。

### 商业使用与作品分发

你可以免费或收费发布自己的作品，保留 .wl 源码，自己决定原创内容的授权方式。项目不收版税，无需在画面里展示署名、Logo 或水印。当前编译器在 HTML 的非显示模板或独立 WebAssembly 文件的自定义段内自动附带 Apache 全文与声明。保留这些信息，默认离线构建只分发一个 HTML 即可随附本项目声明，无需另放许可证文件。使用分块加载时要一起部署资源页。

源码、分支、独立运行时与 SDK 等继续采用 [Apache 2.0](LICENSE)。[编译产物例外英文稿](LICENSE-EXCEPTION)拟对自动嵌入作品且获得授权的项目代码免除第 4 条四款义务，覆盖可读 JavaScript 和 WGSL。**草案待法律复核，目前尚未生效。** 旧版已经授出的权利保持有效。第三方资源遵循原许可，可在 `web` 和 `build` 命令中重复使用 `--notice 文件路径` 随附声明。编译器无法自动推断素材权利。另见[品牌边界](TRADEMARKS.md)、[贡献者规则](CONTRIBUTING.md)与[复核记录](docs/OUTPUT-LICENSE-REVIEW.md)。
