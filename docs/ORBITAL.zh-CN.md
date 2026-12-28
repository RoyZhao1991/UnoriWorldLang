# 《弦环》与 Babylon.js 的同画质对照

**实测 WorldLang 仍落后。** 优化后，原生 1080p 吞吐为 Babylon.js 的 87.9%，4K 为 93.0%。两档的 P95 和 P99 也都较长。这个结果只对应一件交互式解析光追作品。综合 1.5 倍目标尚未达到。

## 两端实际绘制什么

[作品源码](../examples/orbital/main.wl)由 WorldLang 独立编译。空格暂停，R 反转，左右方向键改变观察角，T 改变轨道起伏，L 切换照明。中心金属体与十二个运动球体、镜面地面、刻纹、两种高光、动态灯光和遮挡都通过解析几何求交。每个像素最多三次表面求交，每个命中点另查光源可见性。眼睛、光源和几何状态都可动态改变。作者未调用宿主 API。按 o200k_base 计 1,516 个源码 Token，首次编译通过，作者程序修复 0 次。对照端和测试工具的调试不计在内。

另一端为 [Babylon.js 场景](../tests/orbit-peer/babylon.mjs)，使用 8.30.0 版 WebGPUEngine、Scene、Mesh、RenderTargetTexture 及两份 ShaderMaterial。[手写 WGSL](../tests/orbit-peer/gallery.wgsl)实现相同的数学模型和遮挡。Babylon.js 端没有运行 WorldLang 的 Wasm、场景或渲染器。两边以全屏三角形发射视线，几何在三维空间中运动和相互反射，未使用预烘焙帧。

这条轨道检验按像素计算的动态几何和反射。它没有加载三角网格模型，没有测蒙皮、加速树更新、粗糙玻璃折射或日盘角域积分。下一条对照需独立覆盖真实网格、材质组合、可编辑几何和多段折射。不能把本页当作 07.03 已完成的证据。

## 如何保证可比

- 同一台 Apple M4，Chrome 159 无头浏览器，WebGPU、Metal 3，拒绝软件回退。固定原生分辨率，4 倍多采样覆盖、每像素一次完整着色。解析体轮廓由相同求交决定。线性颜色写入 rg11b10ufloat，随后执行 Reinhard、sRGB 转换和相同抖动。画布为 bgra8unorm。
- 用同一 60 Hz 状态机和控制序列。每档各检查 16 个不同动态帧。先读回真实 HDR 和画布再逐帧核对 SHA-256、峰值、非黑覆盖和六个状态量。两档全部相同。对齐相机向量和插值方式后才进入计时。采集记录见 [1080p](../evidence/orbital/quality-1920.json) 和 [4K](../evidence/orbital/quality-3840.json)。两边共享同一初始状态及按键定义，不能以末帧相同掩盖中间帧差异。
- 计时页移除读回和分配观察代码。两轮各用新浏览器，以 ABBA 和 BAAB 顺序分别新开页面。每页先走 16 帧预热，再分别测 32 次单帧和 8 组各 8 帧连续提交，两种顺序对调。每引擎每档 128 个单帧样本和 256 帧连续绘制。每次以队列完成为界。状态不同、尺寸变化、错误或少画帧会使检验失败。P99 取最近秩，仍需更长稳态测试。
- 这是本地页面的离屏队列吞吐，不等于显示器刷新率。启动统计从创建页面到引擎及队列就绪，包含页面装载、模块、管线和初始化调用。两端加载方式不同。WorldLang 已预编译，Babylon.js 从本地按模块加载，WorldLang 构建时间单列。显存为装置上显式申请的缓冲区和纹理逻辑字节，包括瞬时附件，深度模板使用估计值。未含驱动、管线、画布、对齐和隐式缓存。

## 跨引擎结果

| 分辨率与实现 | 吞吐，帧/秒 | 提交中位，毫秒 | 单帧中位，毫秒 | P95 | P99 | 页面就绪中位，毫秒 | 已统计活动 GPU 分配，MB |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1080p WorldLang | 292.15 | 0.110 | 4.205 | 5.260 | 6.095 | 147.16 | 99.09 |
| 1080p Babylon.js | 332.36 | 0.220 | 3.732 | 4.770 | 4.935 | 220.08 | 49.77 |
| 4K WorldLang | 80.19 | 0.245 | 13.615 | 16.115 | 17.865 | 159.21 | 390.74 |
| 4K Babylon.js | 86.21 | 0.423 | 12.835 | 13.875 | 15.445 | 215.40 | 199.07 |

同一源码两次生成计时页的编译、验证与打包用时为 104.36 和 74.41 毫秒。四次页面启动样本不足以外推冷启动分位数。WorldLang 提交较短，队列完成反而较晚，说明只从 JavaScript 提交时间判断会得出错误结论。WorldLang 4K 的 17.865 毫秒 P99 超过 60 帧每秒的时间预算。原始记录见 [1080p](../evidence/orbital/times-1920.json) 和 [4K](../evidence/orbital/times-3840.json)。

## 内部改进与未采用的尝试

第一轮 WorldLang 的 1080p 和 4K 吞吐分别为 234.66、69.29 帧每秒，同轮 Babylon.js 为 330.00、87.06。[第一轮记录](../evidence/orbital/initial/)

原先只声明输出曲线也会为没有场景深度写入的程序申请完整的光照、环境、景深和历史缓冲。现在编译器验证无深度写入、没有依赖相关数据的介质或效果，且只指定颜色管理后，复用已有空深度逻辑。运行时保留一张带距离的线性历史图，按需展开为完整图。常规后处理在权重为零且不需要其纹理时跳过泛光链。画质、MSAA、几何和时间步长保持不变。改变 TAA、快门或控制值时，复制最近的历史并保留姿态。独立测试还对比了非零泛光、恢复、清空历史反例及奇偶历史槽。

另用相同测量顺序直接交替比较 WorldLang 两种路径。1080p 从 221.07 到 290.64 帧每秒，吞吐比 1.315，中位延迟从 5.283 降至 4.018 毫秒。4K 从 70.71 到 82.78 帧每秒，吞吐比 1.171，中位延迟从 15.940 降至 13.760 毫秒。活动 GPU 分配从 261.93、889.51 MB 降至 99.09、390.74 MB。两版的逐帧 HDR、显示与状态一致。记录见[内部 1080p](../evidence/orbital/internal-1920.json) 和[内部 4K](../evidence/orbital/internal-3840.json)。

隔离试验中的循环展开和片元内结果缓存都改变了 320 × 180 的第一帧哈希，未并入默认路径。下一步需定位剩余带宽、重复计算、显存与高分位差距，并保留独立 Babylon.js 对照。

## 复核与重测

离线审计使用本地记录，无需安装 Babylon.js。

```sh
node tests/orbit-peer/run.mjs audit --initial
node tests/orbit-peer/run.mjs audit
node tests/orbit-peer/internal.mjs audit
node tests/orbit-peer/release.mjs audit
node --test tests/orbit-peer.test.mjs tests/profile-output.browser.test.mjs
```

重新采集需 WebGPU Chrome 和单独存放的 @babylonjs/core 8.30.0。用 WL_PEER_MODULES 指向该包所在的 node_modules 绝对路径，默认是仓库外的 ../speed-ref/node_modules。依赖仅用于比较。先核对画质，复核合格后才允许计时。用未使用过的目标目录。

```sh
node tests/orbit-peer/run.mjs verify ../fresh/initial --initial
node tests/orbit-peer/run.mjs measure ../fresh/initial --initial
node tests/orbit-peer/run.mjs verify ../fresh
node tests/orbit-peer/run.mjs measure ../fresh
node tests/orbit-peer/internal.mjs measure ../fresh
node tests/orbit-peer/release.mjs build ../fresh
node tests/orbit-peer/release.mjs run ../fresh
```

首次复核读回阶段使用主颜色纹理和画布，计时阶段禁用读回。只保留必要的输出摘要、原始时序和轻量数据。每轮验证结束并落下可复核结论后，清理本轮临时录像、转码和分段副本。正在录制或验证的文件、作品源素材、指定保留的交付件和其他线程负责的文件均不纳入清理。
