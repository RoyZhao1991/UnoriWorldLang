# 07.03 · 行业反射、折射与焦散方案的适用范围

2026-12-28 · 只读资料核对和研发建议。本文沿用已有测量，未启动 GPU、复跑作品或引入第三方实现。**07.03 与综合 1.5 倍目标均待验。**

## 先分清三种查询

| 查询 | 可复用的量 | 失效或必须补算的情况 |
| --- | --- | --- |
| 镜中看见了什么 | 同一理想平面的镜像视图、首个几何交点、可见性候选 | 相机、遮挡、偏移、曲面法线、透明层或后续光路发生变化 |
| 光通过哪些界面到达接收点 | 光源到接收面的正向映射、候选分支、导数、已证排除区域 | 改变光源方向、折射率、波面、孔径、介质顺序或相关遮挡 |
| 有多少能量进入当前像素 | 已验证的各支通量、落点覆盖与像素足迹 | 分支新生或合并、相切、阴影边界、有限光源、接收器或相机变化 |

**首选方向是让同一批接收点共享正向映射，用实际依赖决定重建范围。** 屏幕追踪和探针可服务镜中可见性。仅凭它们无法判断一束光穿过多片玻璃后有几条路到达背板。作者保留几何、材质、光源和显式预算，算法选择交给编译器与运行时，遵循[现有架构原则](ARCHITECTURE.zh-CN.md)。

## 已有能力和实验边界

- **现有渲染路径**　[平面捕获](../src/compile.mjs)明确排除了会采样该捕获的折射介质。[屏幕与几何查询](../runtime/cinema.js)已经分流。普通路径按深度追踪，以置信度混合几何补查。要求后续传输时先查几何，首查未命中才可转屏幕。[光路计划](../src/ray-plan.mjs)分析可达材质、覆盖、深水、透明层、粗糙度、封闭介质与预算，[执行生成器](../src/reflect-path.mjs)据此生成有限路径。历史[分光记录](BRANCHES.zh-CN.md)只描述当轮能力，当前还需看 [CINEMA](CINEMA.md) 与实际计划。
- **已有复用**　[首命中缓存](HIT-CACHE.zh-CN.md)可在几何与射线条件满足时复用最近交点，重新着色。其开销为每像素 32 字节，另有 16 字节参数。不能据此假定照明、遮挡和历史颜色均可复用。[主视图和镜中光学](SHARED-OPTICS.zh-CN.md)已经共享一部分计算。[模块导数记录](OPTICAL-MODULES.zh-CN.md)说明即使数学表达一致，改变 GPU 求值边界也可能明显改变峰值。
- **已有求解**　[通用方程](EQUATION.zh-CN.md)支持一元和二维联立求解。[并行反求](PARALLEL-INVERSE.zh-CN.md)保留五个近根首次全漏的反例，离线原域复核可局部重算，实时页面没有这一层逐目标重试。[光学模型生成](../src/optical-model.mjs)区分平行平板与平面载体上的变化法线。变化法线不会把交点几何变成位移曲面。
- **完整作品中的局部证据**　[《三棱光》求解版](../tests/triptych-frame/solved/main.wl)通过 `with_solar` 在主视图和反射中使用同一项单位日光响应。按[阶段记录](SOLAR-RESPONSE.zh-CN.md)，1080p 与 4K 共 72,714 个镜面线性 HDR 样点在参考区间端点的 1% 内。范围仅为钴蓝内部选定接收带、受验相位和孔径。其他两片、反向越界、有限光源、复杂交叠和全片外部等价仍待验。

## 行业方案能解决哪一部分

### Babylon.js 与 Three.js

| 技术 | 一手资料与实际作用 | WorldLang 可借用的条件与反例 |
| --- | --- | --- |
| 镜像相机与平面折射 | Babylon.js [MirrorTexture 和 RefractionTexture](https://doc.babylonjs.com/features/featuresDeepDive/materials/using/reflectionTexture)分别使用反射面、折射面及绘制列表。Three.js r180 的 [Reflector](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/objects/Reflector.js)反射相机并裁剪，平面 [Refractor](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/objects/Refractor.js)复制相机并调整裁剪面。两者属 WebGL 路径。WebGPU 镜面参见 [ReflectorNode](https://github.com/mrdoob/three.js/blob/r180/src/nodes/utils/ReflectorNode.js)。 | 理想共面镜、同一视点与可见集合可共用一次虚拟视图，镜面孔径仍需逐处裁剪。额外视图、裁剪、深度和采样成本全计。平面折射贴图不提供厚玻璃的双界面透过、全反射和多支焦散。 |
| 屏幕空间反射 SSR | [Babylon.js SSRRenderingPipeline](https://doc.babylonjs.com/features/featuresDeepDive/postProcesses/SSRRenderingPipeline/)用法线、深度与反射率追踪，缺失处可用环境纹理。Three.js r180 有 [WebGL SSRPass](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/postprocessing/SSRPass.js) 和 [WebGPU SSRNode](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/tsl/display/SSRNode.js)。 | 可复用现有的可见表面查询。画外、被遮挡、薄边及第二面镜后的物体可能没有对应深度或颜色。即使命中，主相机看到的视角相关材质也可能与镜中所需辐亮度不同。 |
| 局部环境探针 | [Babylon.js ReflectionProbe](https://doc.babylonjs.com/features/featuresDeepDive/environment/reflectionProbes/)从一点更新立方图，完整刷新需六面，可指定刷新频率。[Three.js CubeCamera](https://threejs.org/docs/pages/CubeCamera.html)同样在选定位置捕获周围环境。 | 适用于声明的环境响应或已证明一致的远场。近处遮挡与视差依赖观察点。移动玻璃、反射物贴近镜面和跨探针边界应独立验证。不能将不刷新的探针与动态几何追踪计为同一负载。 |

外部对照应固定引擎版本与后端。WebGL 插件说明可用于理解方法，WebGPU 计时需采用对应路径。各家可用能力与测试实际启用的能力要分列。

### UE5 Lumen 与 AMD FidelityFX

[Epic 的 Lumen 技术说明](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-technical-details-in-unreal-engine)先查屏幕，再用软件距离场或硬件追踪。Surface Cache 通过多方向的表面卡片记录材质，光照更新分摊到多帧。未覆盖区可能在反射中变黑，视角相关材质与大形变也会出错。[Hit Lighting 和半透明折射设置](https://dev.epicgames.com/documentation/unreal-engine/lumen-global-illumination-and-reflections-in-unreal-engine)允许在满足硬件和配置条件时于交点求光，代价更高。

可借用的是**明确哪一层数据有效**。把交点、材质、光能、最终辐亮度分别标记依赖。只改灯光可以保留满足条件的几何交点，移动遮挡物要重查可见性，改变观察方向要重算视角相关项。没有覆盖与物理遮光必须能区分。此处没有验证 Lumen 式卡片缓存或跨帧摊销的等价性。

[AMD Reflection Classifier 1.3](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/classifier/)按 8×8 块收集屏幕命中和失误，经运动向量重投影，使用历史统计与保护带安排全追踪、棋盘混合或全混合。其[混合反射样例](https://gpuopen.com/manuals/fidelityfx_sdk/samples/hybrid-reflections/)还构建深度层级和去噪任务表。这里的 8×8 指反射分类，阴影分类另有自己的分块。

优先试验按块排队。历史决定先算哪一组，当前帧可验证的条件决定哪些工作能跳过。镜头跳转、光路变化、反向时间、遮挡揭露和设备恢复时使旧统计失效。保留原采样、精度和合成顺序。棋盘降采样、插值补洞和额外滤波都不能直接用于等价加速证明。

### NVIDIA AAPS 与光子微分

[Photon Differentials 原论文](https://backend.orbit.dtu.dk/ws/files/5504929/PhotonDifferentials.pdf)沿光路传播局部扰动，估计接收处光束的大小与方向。[Photon Differential Splatting](https://www.imm.dtu.dk/~jerf/papers/diffsplat_lowres.pdf)讨论了核宽、偏差、噪声及能量跨表面泄漏。[NVIDIA AAPS](https://developer.nvidia.com/blog/generating-ray-traced-caustic-effects-in-unreal-engine-4-part-1)从光源发射光子，在不透明接收处记录椭圆足迹与强度，向屏幕累加，按覆盖面积和强度变化反馈调度。原 UE4 集成的镜中或折射后焦散受屏幕范围限制，反射和折射焦散分开生成，粗糙度与矩形光源也有限制。

另一个[水面方案 RGWC](https://developer.nvidia.com/blog/generating-ray-traced-caustic-effects-in-unreal-engine-4-part-2/)利用单次界面反射或折射时相邻射线的差分估计足迹，或连接成网格。它与沿多段光路传播微分有不同的输入假设。相邻光线命中不同物体、穿过不同孔径或越过全反射边界时，不可直接连接。

**可试验的数学路径**是在接收面的局部坐标上计算覆盖，供主视图和镜中共同查询。根据[已有正向映射](PROJECTION.zh-CN.md)，设出射参数为 $q$，光源方向为 $s$，接收点为 $F_s(q)$。在同一接收平面、几何分支已分区的情况下，接收区域 $A$ 的平均辐照度可按下式组织。

$$
\bar E_A = \frac{1}{|A|}\int_{\Omega}\sum_b\int_{D_b(s)}
\mathbf{1}_A(F_{s,b}(q))\,V_{s,b}(q)\,P_{s,b}(q)\,dq\,d\omega .
$$

这里 $D_b$ 区分物理光路，$V$ 处理遮挡，$P$ 是相对于参数面积和立体角的入射通量密度，需含光源权重、面积换算、透过及吸收。理想平行光按离散方向单独求值。投影重叠时不同分支相加，同一路径的重复参数化只算一次。该式给出接收区域上的通量目标，镜面像素还要按相机足迹、接收材质和方向响应积分。

这是一项待验证的变换。正则点可与反求各支的 $1/|\det DF|$ 权重互查。折叠点不能直接除零，也不能把椭圆外推过遮挡边界。微分适合估计足迹和分配工作，严格排除候选仍需保守包围、分区和误差界。有限像素积分改变了点采样定义时，要独立核对物理改进与等价性能。

### SIGGRAPH 2024 · Specular Polynomials

[项目页](https://zhiminfan.work/specPoly.html)和[论文原文](https://zhiminfan.work/paper/spoly_preprint.pdf#page=1)需结合阅读。

- 第 3–4 节从两个给定端点、候选三角形序列、顶点位置与插值法线出发。对理想镜面反射和折射写出多项式约束，通过有理坐标映射和隐变量结式降维。候选三角形序列的生成与剪枝仍需另做。求出代数根后还要回代，检查三角形范围、原始方向约束及逐段遮挡。
- 第 6 节明确指出多段映射中折射根号采用分段有理近似，结果可能有偏差。高阶问题的分段二分法可能比特征值法找到更少的解。论文对单次事件的精度结论不能外推到任意多跳。粗糙表面要另行处理法线分布。
- [作者仓库 mollnn/spoly 的 README](https://github.com/mollnn/spoly#readme)写明完整支持单次反射 R、单次折射 T。双反射 RR 另有慢速串行版，CUDA 代码默认未安装。不能由仓库推断双折射 TT 已有可直接使用的实时实现。这里只参考方法，未复制代码，采用实现前须核对许可与依赖。

[实际波面法线](../acceptance/07/functions/shared/wave.wl)含位置与时间耦合的嵌套正弦、余弦。即使固定时间，位置依赖仍在。将它改成三角形顶点插值法线会改变物理输入。若另有分段线性的三角波，也须先划分折点、定义边界归属，并逐段核对几何与法线约束。论文没有给出这两类波场的全域精确解。

可先让编译器识别确属三角形插值法线的单次事件，离线用多项式候选与独立参考交叉验证。任意波面继续使用原函数、自动导数和有界区间。局部多项式近似若缺少余项界，只能提供初值。

## 必须保留的反例

| 证据 | 对下一项试验的约束 |
| --- | --- |
| [折叠映射](CONTINUATION.zh-CN.md) $F(u,v)=(u^3-u,v)$ 在原点有三支，单位权重总贡献为 2 | 边角朝向一致仍可能漏掉内部折叠。丢失中间支会少一半，不能用方向符号相消。 |
| [多支预算](FOLD-FLUX.zh-CN.md)与[逐根反查](FOLD-INVERSE.zh-CN.md) | 增加初值只改变尝试次数。历史候选在 164 个位置根数均匹配，5 个近奇异点的亮度却全部未过 1% 门槛。必须分开记录漏根、重复、方向、通量和未决。 |
| [日盘](SOLAR-DISK.zh-CN.md)、[方向切换](SOLAR-CHART.zh-CN.md)与[投影积分候选](PROJECTED-DISK.zh-CN.md) | 消除一次方向切换突跳后仍有积分偏差。候选在 11,520 通道中有 2,731 个绝对误差超过 0.002，另有 532 个相对原档变差。两组统计可能重叠。保留斜挡板、极点、部分遮光和反向越界。 |
| [首命中缓存试件](../acceptance/07/mirror-cache.wl)与[多镜链](../acceptance/07/mirror-chain.wl) | 覆盖画外发光体、只变材质、移动几何及镜中镜。补入粒子穿越深水与玻璃、粗糙镜后体散射、遮挡揭露和缓存重建，检查缺失数据是否被误当成黑色。 |

## 建议执行次序和行业验收

1. **先定位工作量。** 在独立诊断页分出建表、重建、候选、可见性、分支验证、着色、合成与资源传输，记录命中率、未决区域、错误回退与显存。计时页移除诊断开销。暂停单件作品的参数调优。
2. **并行做两类隔离试验。** 一类在原光路语义下按区域分类、重用合法交点、保留通用回退，另一类在接收域比较正向有界覆盖和逐支反求。共享同一份 `.wl` 物理定义。不能证明排除的分支继续求解，超预算明确记未决。已有回退也可能漏根，保留独立双精度积分和区间参考。
3. **分开验画质与性能。** 先核对动态状态、线性 HDR、显示和独立物理误差。等价特化对通用路径逐帧差分。随后同机、同浏览器、同后端，在原生 1080p 和 4K 固定几何、材质、输入、精度、采样和效果，交替多轮复测。分别报单帧延迟、吞吐、P95/P99、冷启动、编译、资源峰值及未能等价的效果。相同求解内核的宿主开销、各引擎独立同画质实现和 WorldLang 内部差分单列。

[已有外部基线](SOLAR-RESPONSE.zh-CN.md)中，Apple M4、Chrome 159、WebGPU Metal 上的《弦环》整帧吞吐相对 Babylon.js 8.30.0 在 1080p 和 4K 分别为 0.976×、0.952×，相对 Three.js r180 为 0.971×、0.982×。该作品未覆盖多次折射。《三棱光》同求解任务的两档接收带分别为 1920×201 和 3840×402，不能用其处理速度报告整帧帧率。[《潮弦》](KINETIC-COST.zh-CN.md)的几何镜像也没有调用多光路求解器。尚缺完整动态光学作品对两家主流引擎的同画质速度证据。
