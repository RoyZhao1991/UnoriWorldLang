# 潮弦双引擎重放

本包适用于原始《潮弦》开发树，使用本地 Node 22、Chromium 159 和 Babylon.js 8.30.0。GPU 测试需要 WebGPU、4× MSAA、可渲染 rg11b10ufloat 与非软件适配器。将环境变量 `WL_PEER_MODULES` 指到含 `@babylonjs/core` 的 node_modules。默认使用源码树同级的 speed-ref/node_modules。

## 使用

下列命令均在本目录运行。主仓放置路径为 tests/kinetic-replay。脚本优先从本地 Git 读取 43feceb85546a82e690bf59d3075d097f670e70f 的依赖文件。没有对应提交时，需提供补丁应用前的 WorldLang 源码根。设置 WL_REPLAY_LOCAL=1 可强制读取工作树。临时构建只复制依赖子集到当前目录内新建的隔离目录，用完自动清理，原始树不变。新运行必须使用未存在的空路径。

```sh
ROOT=../..
shasum -a 256 -c SHA256SUMS
node replay.mjs baseline audit "$ROOT" > baseline.json
node replay.mjs candidate audit "$ROOT" > candidate.json
node compare.mjs baseline.json candidate.json
node internal.mjs audit "$ROOT"
node replay.mjs candidate check "$ROOT"
node replay.mjs candidate build "$ROOT" ./local-trial
node kernel.mjs ./local-trial
```

以下为复现实测的历史命令。测试时应记录其他占用 GPU 的任务。

```sh
node replay.mjs baseline replay "$ROOT" ./new-quality
node replay.mjs baseline measure "$ROOT" ./new-base
node replay.mjs candidate measure "$ROOT" ./new-trial
node internal.mjs measure "$ROOT" ./new-internal
```

`baseline.patch` 同时包含两端的几何计算、AO 偏移量、覆盖掩码和视距合成，以及验收与重放脚本。`candidate.patch` 需叠加在它之后，单独消除仅有显示变换时未消费的运动几何和电影后处理。基准的显式合成通过基准专用 WebGPU 适配器同时装在两页，具有相同输入、数学公式和精度。适配器还在两个已经生成的片元输出结构中添加全位样本掩码。它是本轮验证工具，尚未成为生产编译器和 Babylon 渲染器的原生实现。计时页保留这些实际计算，关闭观察器、像素读回和校验计数器。此次没有比较默认引擎设置或通用 PBR。

内部对照每档只启动一个浏览器，会话内按旧版、候选、候选、旧版、候选、旧版、旧版、候选各打开新页面。它只测 WorldLang，复用已核对的完整动态画质结果，并核对当时测量页哈希。internal.mjs 的 plan 和 audit 模式仅运行 CPU。compare.mjs 两行数据依次为吞吐、单帧中位、P95、P99、启动中位、提交中位、两半吞吐和资源字节。原始计时与逐帧摘要在 evidence 内。结论见 [RESULTS.md](RESULTS.md)。

## 范围

同一 25 个形变环与 25 个镜像实例，主场景每帧 204,800 个三角形，原分辨率、逆深度、4× MSAA、手写着色、场景 HDR、分离整数与小数的视距、半分辨率 AO、双边滤波、Reinhard 与 sRGB。模拟输入为 60 Hz，包含切换振幅和亮度、旋转及反向。运动几何镜像不能代表任意表面的多跳光线求解。

两套程序的初始化路径不同。WorldLang 启动有一次实际几何提交，Babylon 两次。每次重新载入后执行 16 帧固定输入，再连续测 96 帧。两轮的分辨率顺序互换。在每档分辨率下，按 W B B W 和 B W W B 交替启动，共 8 个运行。单帧延迟以每帧一次队列完成为界，吞吐按 8 帧一组提交再等待，在两个顺序之间切换。每个引擎每轮每档共 128 个单帧、32 组批量提交。P95、P99 使用实际观测排序选取。启动时间从发起页面加载到初始就绪，包含浏览器、模块准备与首次静帧。WorldLang 的离线编译耗时另列，未计入页面启动时间。分辨率和驱动环境应以每份 JSON 为准。

完整 112 帧在单独的冷启动页面读回。全部六项输入状态、线性 HDR 与最终 RGBA 哈希逐帧比较。计时页面不读回图像，逐个单帧和每组 8 帧的末尾核对状态。两种输入推进序列一致，图片核验使用逐帧读回，计时另行执行，所以两次试验不具备完全相同的队列时序。

## 资源与正确性

计数器记录显式申请后未调用销毁的 GPU 资源。缓冲区按请求字节，纹理按尺寸、格式、附件样本数及 mip 估算，包含瞬态附件。Babylon 的 depth24plus-stencil8 按每像素四字节估算。画布、对齐、编译器、管线、CPU 和驱动内部开销不在其中。显式视距合成会让两侧都多一次全屏通道，不能用这个测量推断原生硬件 resolve 的速度。

CPU 离线核对可验证存储的图像和轨迹摘要、计时明细、状态边界与页面哈希。原始逐像素视距值流式读回后只保存误差统计与代表性反例。要独立验证硬件的具体行为仍须重放。证据目录下的 resolve 记录了依据四个实际子样本，以 binary32 两两求和后乘 0.25，再以最近偶数舍入至 binary16 的复核结果。硬件原生合成在双端的 8 个视距像素上不一致。直接写出平均值也会因目标格式舍入产生偏差。先 pack2x16float 再 unpack2x16float 的结果在 1080p、4K 首帧均与对照值一致。
