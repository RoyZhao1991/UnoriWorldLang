# 用 .wl 声明镜面反射、间接光与遮挡几何

```wl
use s from "std/stock"
cinema {reflection:1.0,gi:0.5,contact:1.0,rayTriangles:256}
input gain:f32=1.0
world {
  place s.Block with s.Brushed at Transform{pos:vec3(0.0,0.0,5.0)} radiance vec3(0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
  let c=vec3(1.8,0.2,0.1)*gain
  draw s.Pipe with s.Lamp at Transform{pos:vec3(0.0,0.0,3.0)} tint vec4(c,1.0) radiance c
}
```

在 `place` 或 `draw` 的变换和可选的 `tint` 后加上 `radiance`，就能让次级光线检测同一件几何体。位置、四元数、非均匀缩放、实际三角面及本帧是否绘制由原语句决定。即使它没有进入相机的可见列表，仍可被反射光线或局部灯光的阴影射线击中。上面的片段展示声明。要看到结果，请运行带接收面的完整示例。

| 场景 | 程序 | 检查内容 |
|---|---|---|
| 镜面 | [mesh-reflection](../acceptance/07/mesh-reflection.wl) | 相机背后的管体截住较远的橙色箱体，旋转和移出后镜像随之变化 |
| 间接光 | [mesh-indirect](../acceptance/07/mesh-indirect.wl) | 相机背后的光源照亮漫反射卡纸，移动机位、移走光源和引入遮挡 |
| 局部灯光 | [offscreen-shadow](../acceptance/07/offscreen-shadow.wl) | 镜头外的物体在画面内投影 |
| 两次反弹 | [07.02](../acceptance/07/07.02.wl) | 画面内的中继面改变背光接收面 |

## 参数与计算成本

- `radiance` 是作者给出的线性 RGB 辐射值，类型为 `vec3`，分量须在 0 到 62000 之间。全零表示参与遮挡的黑体。默认省略该参数的实例不进入次级几何表。启用下文的 `rayMaterials` 后，省略时使用原程序材质。主画面的着色仍使用正常材质函数。
- 声明必须有 `cinema`，三角形容量默认为 8192，最高 131072。系统按每个有标记的实例所用的完整三角面数计费，超过容量时报错。每个实例的颜色表占 16 字节，几何加速结构预留每个三角面 128 字节 GPU 存储。没有标记的程序不分配额外实例颜色表。
- 普通索引网格使用最高细节层，支持骨骼姿态和形态目标。声明 [`reside`](RESIDENT.md) 的可分页网格按实际驻留切换，参见[镜中图案](../acceptance/07/mirror-resident.wl)。[计算曲面](PATCH-RAYS.zh-CN.md)复用 GPU 求得的最高层网格，支持显式辐射和自动材质。显式辐射不支持材质顶点位移，自动材质可执行下文列出的顶点程序。对象变换、数量或辐射改变时更新包围盒和顶点。只移动相机时复用已有结构，恢复世界检查点后从实例重新生成。
- 默认单段镜面先追踪屏幕内反射，再按置信度使用几何交点。显式启用多段或薄层时优先使用几何交点。漫反射以世界坐标的法线构造半球，每个接收像素每轮取 16 条余弦分布方向。已与可见深度吻合的光源交点跳过，减少重复计算。几何光照项叠加到每次以直接光为起点的传输计算中。小光源可能落在样点之间，法线变化也可能带来噪声。仅参与屏幕深度的几何无法遮挡屏幕外半球中的光线，重要遮挡体需要显式标注。
- 手写 `radiance` 的物体提供方向无关的固定出射值。这条路径没有漫反射中继。下文的自动材质路径能在交点运行受支持的程序材质。

## 固定辐射的独立检查

`node --test tests/ray-instances.test.mjs tests/ray-instances.browser.test.mjs`。用 320×180 画面、180 像素焦距和虚拟相机距离 5 计算的管体轮廓范围与 GPU 相符，竖直时为 x=147–172、y=52–127，旋转九十度后为 x=122–197、y=77–102。64 个三角形包含前后两体。移除前体仅余 12 个。漫反射接收面中心 32×32 区域的红色均值由 219.108 变为 219.105，移走光源、归零与遮挡分别降为 0，回到原位置复现原值。以上是同机的有限取样。

## 在光线交点执行 WorldLang 材质

在主文件里启用 `rayMaterials`。下面是[离屏双反弹](../acceptance/07/relay-indirect.wl)的声明方式。材质函数同时用于主相机和次级光线。

```wl
cinema {gi:1.0,rayMaterials:true,rayTriangles:128,curve:"linear"}
material Matte {
  surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,rough:1.0}}
}
```

同一开关也适用于 [镜面中的程序材质](../acceptance/07/surface-reflection.wl)。声明 `reflection:1.0` 后，主相机看不到的物体仍能进入镜像。作者只需要编写原有的 `draw` 或 `place`。显式给出的 `radiance` 始终优先，可对单件物体固定出射值。

编译器从可达的绘制语句出发，找出次级光线会调用的材质及其函数依赖。每次命中时按三角形重心坐标恢复局部坐标、UV 和变换后的法线，并提供世界交点、朝向上一交点的观察方向、该段距离、实例颜色、帧时间与当前 uniform 值。只改变表面着色的 uniform 时不重建几何。启用该功能且确实有对应材质时，另按 `rayTriangles` 容量为每面预留 112 字节 GPU 数据。索引网格、非均匀和负缩放、两种索引宽度与真实顶点打包的对照见 [CPU 检查](../tests/secondary-vertices.test.mjs)。

### 两段离屏漫反射

第一次漫反射计算只取首交表面的发光与可见日光。第二次由直接光重新出发，保留首交贡献，再从未出现在屏幕深度中的首交漫反射面采一次余弦分布方向。两个方向使用不同的取样顺序，避免平行面上的光线总是横向折返。光源至接收面的两段分别乘上相应漫反射率和 `gi`，共乘两次。每个接收像素在第二轮至多多追踪 16 段漫反射光线，日光遮挡射线另计。

[独立参考程序](../tests/relay-indirect.browser.test.mjs)用双精度矩形求交，未使用渲染器内的三角形和加速结构。320 × 180 的画面内始终只有一个双三角形接收面。发光面位于接收面背侧，单次漫反射不可能照亮接收面正面。中继面在相机背后。参考程序逐像素核对中央 16 × 16 区域，按相同方向集预期有 2 条路径到达光源。以下是解码为线性 RGB 后的区域均值。

| 场景 | 几何参考 | WebGPU 读回 |
|---|---|---|
| 初始 | 0.3000 / 0.0750 / 0.0250 | 0.2998 / 0.0749 / 0.0250 |
| 相机向右移 0.2 | 0.3000 / 0.0750 / 0.0250 | 0.2998 / 0.0749 / 0.0250 |
| 中继交换红蓝反射率 | 0.0250 / 0.0750 / 0.3000 | 0.0250 / 0.0749 / 0.2998 |
| 光源移至只剩一条路径 | 0.1500 / 0.0375 / 0.0125 | 0.1499 / 0.0375 / 0.0125 |
| 阻断任意一段、移走光源、关光、撤中继或换成黑中继 | 0 / 0 / 0 | 0 / 0 / 0 |

各测点的最大线性通道误差为 0.00387 以内。恢复初始输入后图像逐字节一致。关闭自动材质时，接收区也回到黑色。这里验证的是固定方向集上的传播和遮挡。不同方向相关联，不能用该误差估计相对于连续光照积分的偏差。

### 镜像中的程序材质

[独立镜像测试](../tests/surface-reflection.browser.test.mjs)从 180 像素焦距、镜面和离屏卡片的位置直接计算反射交点。每个输入取 72 × 42 个像素，每帧 9,072 个通道。初始、改变 uniform、平移与着色、隐藏四种状态的最大线性通道误差小于 0.00789，各状态的平均绝对误差小于 0.00176。恢复输入后图像逐字节一致。另一个无自发光的测试以独立的 GGX 和漫反射计算为参考。单位日光下，中心红通道为 0.33716，参考为 0.33520。遮挡日光后读数归零，移走遮挡体且反射率减半后为 0.17789，参考为 0.17523。介电高光没有随底色一起减半。

### 动态纹理、顶点与光照

[回环](../examples/filament/main.wl)把一条闭合曲线、自动材质、重复纹理、多个光源与交互放进同一个程序。主相机对准镜面。拖动旋转，滚轮缩放，数字键 1 至 3 换色，空格暂停，R 重置姿态，H 隐藏文字。

| 能力 | 纯 WL 入口 | 验证方式 |
|---|---|---|
| 画外动态纹理 | [texture-reflection](../acceptance/07/texture-reflection.wl) | [逐像素与上传计数](../tests/texture-reflection.browser.test.mjs) |
| 动态格点与镜中吸收、透明度和发光 | [mirror-field](../acceptance/07/mirror-field.wl) | [双线性参考、重放、位移、传输与内存](../tests/ray-field.browser.test.mjs) |
| 骨骼、姿态与形态目标 | [skinned-reflection](../acceptance/07/skinned-reflection.wl) | [独立投影与颜色参考](RAY-SKIN.md) |
| 顶点位移和插值 | [displaced-reflection](../acceptance/07/displaced-reflection.wl) | [剪切、移出原包围盒、复位](../tests/displaced-reflection.browser.test.mjs) |
| 分层反射与动态灯光 | [lighting-reflection](../acceptance/07/lighting-reflection.wl) | [镜像和虚拟相机对照](../tests/surface-reflection.browser.test.mjs) |
| 多个运动曲面 | [moving-mesh](../acceptance/07/moving-mesh.wl) | [复用与完整重建的对照](../tests/secondary-motion-bench.mjs) |

#### 纹理和像素覆盖

镜面反射使用主画面相同的纹理、采样器和 mip 层。编译器收集所有可达的次级材质依赖。即使物体从主相机剔除，所需贴图也会驻留。移除物体后暂停无其他用途的上传，恢复时使用最新数据。改变亮度不会重复上传，改变贴图不会触发几何重建。次级阶段另有八张场景附件，合计超过默认 16 个纹理槽时由编译器提示并请求设备额度。

镜面近似为局部平面，将相邻两条相机光线反射后与同一三角形所在平面相交。作者可以使用 `f.worldDx`、`f.worldDy`、`f.pixelSpan`、`sample2d`、`sample_pbr` 和 `tangent_normal`。对于变换过的 UV，编译器用相邻位置重算坐标，再执行显式梯度过滤。每次命中的前 16 次采样按调用位置和次序配对。分支不一致或超过容量时用交点的原始 UV 覆盖范围。漫反射路径用单个像素的角宽近似。曲率变化、多分支循环和远距离极小纹理仍可能造成偏差。

测试用重复条纹进行缩小采样。最近点结果跨越 0 到 1，mip 结果落在 0.49693 与 0.50289 之间。UV 镜像反转后，法线编码红通道从 0.25016 变为 0.75294。镜中凹凸和清漆层斜率与直视参考相比，9,072 个通道的最大偏差为 2 码，线性平均绝对误差为 0.00045。

#### 顶点程序

`displace(v)` 在原始放置和骨骼处理之后修改世界位置，随后 `varying(v)` 计算自定义属性。在光线交点通过重心插值读取 `f.attr`。支持纯函数、时间、uniform、顶点数据、`sample_field` 和直接按下标读取 `storage`。位移网格仍需声明 `displaced(bound,lod_error)`，以便保守剔除。显式导入的外部网格目前不能声明这种位移范围。

每个使用插值量的场景按三角形容量额外预留 48 字节。存在顶点程序时，另预留每面 48 字节初始位置和索引、4 字节父节点表，以及每层对齐的参数。顶点着色输入未变化时跳过计算。位置变化时从不可变的起点计算，按树深度逆序更新受影响的父节点。只改属性无需调整边界，只改表面参数无需调用顶点程序。

#### 镜中动态场

自动材质带 `displace` 或 `varying` 时，128 个三角形起也可跨动态放置复用二叉包围盒树的分区。更新仍读取当前顶点和材质属性，再由 GPU 从当前放置执行顶点函数。数量、材质、每个放置的面数变化时重新分区。详见[交互作品和材质交换对照](DEEP.zh-CN.md)。

如果数据由 GPU 计算生成，可以直接用 `storage` 下标取值。镜面命中的材质和介质跟随当前缓冲，位移与插值独立检查是否需要重算。连续两次写回同一槽也会更新。参见[光谱](../acceptance/07/mirror-storage.wl)、[游标](../acceptance/07/mirror-storage-motion.wl)和[实测](STORAGE.zh-CN.md)。

`sample_field(data,width,uv)` 返回 `vec4`。声明持久的 `state data:[vec4;N]`，按行写入数据，横坐标先变化。编译器要求宽度为能整除 N 的整数常量，行列数均至少为 2。归一化坐标先夹至 [0,1]，再在四个邻点间双线性插值。`vec2(0.0)` 取第一格，`vec2(1.0)` 取最后一格。

`rayMaterials:true` 下，可从 `surface`、`displace`、`varying` 或其调用的函数中采样。薄层和有限介质仍需分别开启 `reflectionLayers` 和 `rayMedia` 等对应选项。[独立程序](../acceptance/07/mirror-field.wl)中，按 1 改玻璃吸收，按 2 改薄层透明度，按 3 改画外发光，按 R 复位。封闭介质沿用入口处得到的吸收系数，沿路径按实际行程衰减。场采样本身不做三维体积分。

主画面、镜中材质和顶点程序共享一份只读快照。每格 16 字节，世界运行时按实际分配容量在 `bytes.fields` 中统计一次。每个发生变化的数组只上传首末变化分量之间的区间。编译器跟踪各阶段依赖的数组。只编辑表面或介质专用数组会跳过顶点计算，只改插值专用数组会重算顶点并跳过包围盒更新。位移数组发生变化时，运行时重新执行次级顶点程序并更新包围盒。重算粒度为整个顶点任务，不逐格筛选顶点。在不同阶段复用同一数组时，任一分量的变化都可能触发该数组关联的全部阶段。

#### 局部光照

次级材质和主画面共用直接光的分层 GGX 函数、金属光谱、清漆、液膜、各向异性、普通灯与聚光灯参数。遮挡使用真实网格射线。对照场景用与反射光路一致的虚拟相机直接观察同一物体，水平翻转后比较。五组参数每组 9,072 个通道，最大误差均不超过 2 码。聚光灯转开、遮挡和照明半径不足时，中心红通道从 0.17789 降至 0。

`cinema.lights` 代表另一组最多 4,096 盏漫反射灯。超过 32 盏时在三个世界坐标轴上各存 32 个分区的灯光位图，取交集后再做精确半径和朝向检查。画外物体无需落在主相机的屏幕分区内。场景的 `contact` 决定灯阵阴影强度。测试依次令灯数为 1、32、33、64、65、1,025、4,096，仅最后一盏能照到画外卡片，中心读数均为 0.20156，独立参考为 0.20076。

#### 运动几何的更新

至少 128 个三角面且没有次级顶点程序时，CPU 尝试复用上次的分组，重写所有面的位置、边向量、材质、颜色和属性，并自底向上更新包围盒。实例数量、各实例三角面数或材质模式改变会使分组失效。内部包围盒总面积超过上次建树时的 1.7 倍时，在下一次编辑重新分组。等距命中按原始面序选取。与坐标轴平行的射线独立检查闭区间，保留极小非零方向的符号。[216 次 GPU 查询](../tests/ray-parallel.browser.test.mjs)覆盖两种树分组、六个轴向、边界、角点与距离上限。

`rayBuilds` 延续已有接口，统计几何表提交总次数。另用 `rayPartitions`、`rayReuses`、`rayRefits` 和 `rayVertexPasses` 区分完整分组、CPU 复用、GPU 包围盒更新和 GPU 顶点计算。`rayCacheBytes` 统计保留的主要 CPU 类型数组，未覆盖 JavaScript 对象开销。

### 适用边界

- 自动路径支持常驻和按需驻留的不透明索引网格、显式启用的薄层混合、双面裁切、有限介质和[光学深水](DEEP.zh-CN.md)。网格上的 `Surface.particle` 与 `phase` 可由 `storage`、插值或材质函数动态控制。参见[镜中粒子散射](PARTICLE.zh-CN.md)。`cloud` 点、拖尾及实例面可通过 [`rayCloud:true`](CLOUD-RAYS.zh-CN.md) 直接进入反射。`label_mask` 可直接在主视图与反射中复用[字形纹理](LABEL.zh-CN.md)。未绑定的插值量会触发诊断。详见 [反例与可达性检查](../tests/ray-materials.test.mjs)。
- 次级着色覆盖发光、分层直接光、几何遮挡和灯阵漫反射。镜面可按预算逐段反射。可选环境探针和光照体见下文。空间扩散和法线方差过滤尚未完整重现。普通 blend 薄片只做透明合成。有限介质支持有色透射与有限分光。镜中受光面可接收穿过光滑封闭体的[日光焦散](FOCUS.zh-CN.md)。
- 法线、几何交点的偏移量和有限方向集影响结果。小光源、极薄间隙及尺度很大的坐标可能漏采。通过两段漫反射验收仅说明 07.02 的核心行为有证据。07.03 的任意物体反射依然保留缺口。

```sh
node wl.mjs catalog rayMaterials
node wl.mjs run acceptance/07/relay-indirect.wl
node wl.mjs run acceptance/07/surface-reflection.wl
node --test tests/ray-materials.test.mjs tests/secondary-vertices.test.mjs
node --test tests/relay-indirect.browser.test.mjs tests/surface-reflection.browser.test.mjs
node tests/secondary-bench.mjs
```

## 移动场景计时

[实测原始数据](../evidence/secondary-cost.json)比较相同 WL 源码在关闭编译器优化和默认编译时的表现。固定 640 × 360，Apple M4 硬件适配器。每帧更新光源或卡片的位置并实际重建几何层次。两轮交换顺序，每个实现每场景累计 120 个单帧和 30 个四帧批次，批次平均到每帧。计时从输入到 GPU 队列完成。五个抽查时刻的全帧 RGBA 摘要在两种构建、两次运行间一致。

| 场景 | 编译 | 单帧中位 / P95 / P99，毫秒 | 连续中位 / P95 / P99，毫秒 |
|---|---|---|---|
| 画外双反弹，26 个三角面 | 关闭优化 | 3.80 / 5.00 / 5.30 | 3.2625 / 3.9500 / 3.9750 |
| 画外双反弹，26 个三角面 | 默认 | 3.90 / 4.90 / 5.20 | 3.2875 / 3.6000 / 4.0250 |
| 镜中程序材质，4 个三角面 | 关闭优化 | 2.40 / 3.40 / 5.10 | 1.6625 / 2.1500 / 2.4750 |
| 镜中程序材质，4 个三角面 | 默认 | 2.10 / 3.80 / 4.10 | 1.7125 / 2.2750 / 2.3000 |

两项连续绘制的中位耗时均略有上升。镜像单帧中位数改善，P95 变差。当前证据无法说明这两类负载有稳定的优化收益。场景规模很小，未做其他引擎的同画质对照。

### 复用三角面分区的独立对照

用 [六个运动物体](../acceptance/07/moving-mesh.wl) 在同一构建上单独开关分区复用。两个版本都逐帧提交全部 2,642 个三角面，更新包围盒和真实材质。复用通过检查的面序可以节省排序开销。质量恶化时重新划分，顶点程序走单独更新路径。这个实验比较 WorldLang 内部的两个算法。

Apple M4，Chrome 159，硬件 WebGPU，640 × 360。[第一组](../evidence/secondary-motion.json)和[第二组](../evidence/secondary-motion-repeat.json)均按原版、优化、优化、原版运行。每个版本每组共 120 个单帧、30 个四帧批次。下表为输入到 GPU 完成的中位数 / P95 / P99，单位为毫秒。批次按每帧均摊，30 个样本的 P99 就是最大的批次均值。

| 组 | 分区方式 | 单帧 | 连续每帧 |
|---|---|---:|---:|
| A | 每帧排序 | 6.50 / 7.90 / 9.10 | 4.775 / 5.325 / 6.825 |
| A | 复用并更新 | 3.00 / 3.90 / 4.20 | 2.325 / 2.525 / 2.675 |
| B | 每帧排序 | 6.80 / 8.40 / 9.30 | 4.575 / 5.100 / 5.175 |
| B | 复用并更新 | 3.00 / 3.70 / 4.00 | 2.2875 / 2.550 / 2.575 |

这个场景的单帧中位耗时降至原来的 44% 至 46%，连续吞吐提高至 2.00 至 2.05 倍。已统计的 GPU 资源均为 98,269,768 字节。CPU 端分区缓存占 708,056 字节。计时外逐字节核对五张完整 RGBA 图，并另开页面按相同步骤重放全部 60 帧。各帧 RGBA 摘要跨版本、跨组一致。另用大幅运动检查分区重建前后的四帧画面。运行 `node tests/secondary-motion-bench.mjs` 复测。

### GPU 更新时的坐标精度

[大跨度回归](../tests/ray-refit-bounds.browser.test.mjs)在纯 WL 网格上构造两个三角面，用 GPU 读回实际场景的根节点和射线查询结果。一个顶点的横坐标是 33,554,432，另一个是 −1。单精度边向量加回起点得到 0。旧实现因此把下限从 −1 收紧到 0，漏掉横坐标为 −0.5 的平行射线。当前实现在叶子上按各轴起点与边向量的最大绝对值乘以 2⁻²¹ 向两侧扩展，并设置 10⁻³⁶ 的下限。父节点只取并集。增加访问候选的可能性，但不改变三角面或交点计算。正负镜像、宽面或相邻窄面运动、两档位移共八种输入，逐个检查最近命中和遮挡射线的距离。

[平行射线回归](../tests/ray-parallel.browser.test.mjs)另用三条坐标轴、两种方向和两种树形检查闭区间端点、零分量与 ±2⁻³⁵ 的非零分量。这些反例覆盖包围盒和树遍历，不能保证任意大小三角面的浮点交点都无误差。

### 最终构建复测

在增加快照完整性检查后再按原协议跑两组。与 A、B 使用相同的 Wasm，页面构建摘要有变化。C、D 两组页面的摘要相同。四组的 60 张全帧 RGBA 摘要逐一相同。

| 组 | 分区方式 | 单帧中位 / P95 / P99，毫秒 | 连续中位 / P95 / P99，毫秒 |
|---|---|---:|---:|
| [C](../evidence/secondary-motion-current.json) | 每帧排序 | 7.00 / 8.30 / 9.30 | 4.875 / 5.425 / 5.850 |
| C | 复用并更新 | 4.00 / 5.10 / 5.40 | 3.0375 / 3.275 / 3.400 |
| [D](../evidence/secondary-motion-current-repeat.json) | 每帧排序 | 7.00 / 8.00 / 8.80 | 4.6875 / 5.300 / 5.400 |
| D | 复用并更新 | 4.20 / 5.10 / 5.20 | 3.050 / 3.400 / 3.425 |

最终两组的连续吞吐为各自基线的 1.605 和 1.537 倍，低于前两组。快照校验不在本项计时循环内，无法仅依据测试顺序解释组间差异。该优化在四组的单帧和连续中位数、P95、P99 上都体现出收益。未与第三方引擎的镜面反射进行同画质对照。

## 多段镜面与薄片

```wl
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:128,
        reflectionBounces:3,reflectionLayers:1}
```

以上为主模块中的选项。两个计数是编译期整数字面量，独立可选。省略二者沿用原来的一段不透明路径。使用多段或指定薄层数时，要启用材质光线和正数几何容量。默认容量 8,192 面，按注册三角面总量计，光线反弹不增加容量。

- `reflectionBounces` 可取 1 至 8。从主相机可见的镜面开始计数。单次反射可到达下一面镜子，两次可看到该镜子后续反射的目标。每个交点使用该表面的法线、金属度、粗糙度、菲涅耳权重及局部光照。显式 `radiance` 和不受光的表面会终止路径。即使场景中所有物体都显式声明了辐射，也保持几何优先。首段完全未命中时才尝试屏幕空间反射。
- 单段不透明反射可选 [`rayHitCache:true`](HIT-CACHE.zh-CN.md) 复用最近网格交点。材质和点云保持逐帧计算。
- [双面裁切](../acceptance/07/mirror-masks.wl)在 `rayMaterials:true` 和 `reflectionLayers` 下可见。`material Screen two_sided` 结合 `Surface.opacity` 产生主画面相同的四样本覆盖掩码。遇到两层相同的半覆盖，背景仍占一半。每次穿孔都消耗一层。多次反射保持样本身份，点光、聚光、日光沿各自遮挡路径合并已遮蔽的覆盖。`blend` 则逐层累乘透射率。见[裁切实测](MASKS.zh-CN.md)。
- `reflectionLayers` 可取 1 至 16。每段独立计数。按实际深度由近到远合成 `material Film blend`，需要背面时加 `two_sided`。每层贡献等于剩余权重、截到 0 至 1 的不透明度和线性出射亮度之积。零不透明度也消耗一次命中。恰好达到上限时还允许命中后面的不透明物体。如果再遇薄层，或后续没有目标，剩余权重归还最近不透明表面的局部亮度。显式辐射覆盖材质，成为不透明目标。
- 在次级表面求日光、局部光、聚光和灯阵的可见度时，按穿过的每张薄片乘以其透光率。双面封闭盒子的不透明度为 0.4 时，透光率为 0.6 × 0.6。超过预算的额外薄片忽略，后方不透明遮挡仍然生效。此处只计算直线透光。主视图阴影贴图、次级漫反射的选面规则没有改为薄层混合。
- 关闭镜中介质时，路径不分叉。一个像素最多查询 `段数 × (每段层数 + 1)` 次路径交点，照明可见度、纹理采样等另计。绝对顶点坐标和统一的端点顺序减少共边漏光。下一段仅排除刚离开的三角面。再往后可重新命中同一面。薄层路径保留 RGBA16F 场景颜色，在原来可使用紧凑 HDR 格式的适配器上增加显存占用。

### 镜中介质

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,reflectionBounces:2}
material Glass medium {
  surface(f){
    return Medium{normal:f.normal,ior:1.5,rough:0.0,
                  absorption:vec3(0.52,0.18,0.035),thickness:0.95}
  }
}
```

把玻璃放在反射光路上，使用常规 `place` 或 `draw`。这一模式默认关闭。显式的 `radiance` 使该次放置变成不透明辐射源。反射只采样注册的几何，主相机视锥外的物体也能参加。编译器会保留被引用的着色函数、贴图和插值量。若没有可达的自动介质，普通镜面程序不会生成介质分支。

- 首次入射从空气进入介质，使用斯涅尔定律与无偏振菲涅耳反射率 F。折射方向的权重为 1 − F。沿路径长度 d 的每个通道再乘以 `exp(-d*(absorption+scattering))`。系数取非负值，折射率下限为 1。厚度大于零时，以法向厚度推算平行出射面。在到达出射面前先检查真实几何。若没有物体截断路径，保留横向偏移、恢复入射方向，不额外计一次出射面菲涅耳损失。厚度为零时保持折射方向直到遇到下一表面。
- 介质与普通透明片共享每段层数，出射面不占层。设置两段及以上时，主路径遇到玻璃且还有反射预算，会按 F 和全局反射强度沿镜面方向另查一条路径。它独立计层，空背景贡献为黑色，能再次透射或命中镜面，但不会再分叉。省略 `reflectionBranches` 时遵循这条规则。一段时只保留透射贡献。两个完全分离的玻璃片可依次通过。此平板模型没有折射率栈。
- 省略 `reflectionBranches` 时，设 B 为总段数、L 为每段层数。含介质的单条路径循环最多 B × (2L + 1) 次，包含出射查询。主路径最多触发 (B − 1) × L 条子路径。实际还需加上着色和光源可见性开销，建议从最小预算开始。
- 镜中接收点到光源的默认可见度按直线计算，计入菲涅耳损失及 RGB 消光，截到光源或下一界面。光滑封闭介质可以用 `caustics:1.0` 让镜中受光面按折射光路计算日照。至少需要两层界面和一层介质栈。可用 `raySunPaths` 设置每个受光点在每个入射方向上的日光求解次数上限，默认一次。`sun.source_angle` 为正时，[有限日盘](SOLAR-DISK.zh-CN.md)沿 16 个方向积分，在[采样朝向过渡区](SOLAR-CHART.zh-CN.md)最多评估 32 个方向。[多路汇聚](SUNPATH.zh-CN.md)逐条计算可见性与受光响应，有限搜索可能漏掉光路。点光、聚光、灯阵、粒子与体积入散射仍沿直线取光。渐变贴图在界面和目标面都使用邻近射线估计采样范围，折射后保留方向变化和出射原点偏移。变化的曲面法线在局部按同一个着色法线近似。
- [`medium deep`](DEEP.zh-CN.md) 在被覆盖的样本终止透射，返回高光、散射、泡沫及反射。用 `rayEnvironment:true` 打开天空探针。需要看见水底时使用有限介质。
- [`Medium.coverage`](PERFORATION.zh-CN.md) 允许有限介质部分覆盖。平板按入口决定覆盖，封闭体在匹配出口复用入口判定。相贴的两片平板先恢复第一片的出射方向再计算第二片。无法绑定的依赖触发 E0266。有限介质默认按光滑界面处理。平板中的散射只计入消光，封闭实体省略 `rayScatterSteps` 时也遵循这条规则。W0307 标出在次级光路上未完整生效的显式设置，包括只作消光的散射、未使用的相位参数、色散、泡沫和未启用 `rayRoughSamples` 时的粗糙度。主视图仍使用其原有模型。平板模型不模拟封闭实体内的反射。

[测量与复现](PRISM.zh-CN.md)还说明了另一条优化。对于没有介质或纹理梯度依赖的多段路径，只有不透明镜面的三通道反射权重精确等于 1，且还有剩余反射段时，才可推迟局部光照。若后续落空或被层数截断，使用保留的交点、入射方向和材质重新求值。旧编译产物没有 `rayDeferred` 标志时仍用原函数签名。

### 镜中封闭介质

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:2,
        reflectionLayers:4,reflectionBounces:2}
material Glass medium two_sided {
  surface(f){
    return Medium{normal:f.normal,boundary:true,rough:0.0,ior:f.tint.w,absorption:f.tint.xyz}
  }
}
```

每个实体用一次 `place` 或 `draw` 放置，使用三角面绕序和法线均朝外的封闭网格。放置时可用 `tint vec4(0.12,0.04,0.01,1.5)` 给上例材质指定吸收系数和折射率。不同放置可共用同一材质。开启 `rayMediumDepth` 后，可达的介质边界必须声明 `two_sided`，否则编译器报告 E0266。省略深度时沿用平板模型。主相机的介质渲染保持原样。

- `rayMediumDepth` 取 1 至 8 的无单位整数字面量，要求启用 `rayMedia` 及其依赖项。它限制光线同时位于多少个实体内。穿过两层嵌套玻璃需要深度 2，依次穿过两个分离实体只需深度 1。每次透射穿越边界都占一层，同一段上两进两出都需要四个 `reflectionLayers` 名额。
- 镜面反射光路默认从空气开始。进入实体时记录放置身份、折射率、消光系数和启用的散射参数，离开时恢复外层介质。每次穿越按两侧折射率求折射方向和菲涅耳权重，按相邻命中点之间的实际行程计算消光。实体边界忽略 `thickness`。普通平板仍按厚度处理。通往光源的可见度沿直线分段计算，遇到全反射时没有直透贡献。
- 普通反射留在入射侧，挂起的透射路径保存穿越后的介质状态。全反射（TIR）只沿反射方向继续，仍处在原介质内。它占用下一反射段，重置每段层数，不消耗透明层或分光名额。没有剩余反射段时该路径终止。
- 默认要求实体彼此分离或严格嵌套。超出深度、出射面与最近进入的实体不匹配，或身处实体内部却未再命中时，当前路径停止贡献。避免平板穿过实体边界或用多个独立放置拼接同一外壳。
- [镜内介质](../acceptance/07/mirror-origin.wl)使用 `rayOriginSolids:2`。它取 1 至 32 的无单位整数字面量，依赖 `rayMediumDepth`。从偏移后的镜面起点向眼睛方向一直探测到光路距离上限。所有相交的候选放置分别占一个名额，眼后、灯后、未包围起点或动态关闭边界的候选也计数。每个放置以最近的几何交点判断内外。靠近三角形边缘时，微调探针方向重试一次。按视线从远到近确定初始介质顺序，取入口的折射率、消光系数和启用的散射参数。全部粗糙样本共享初始状态。超出候选或深度预算均会阻断光路。探针不占穿越层。详见[规则和限制](ORIGIN.zh-CN.md)。
- [交叠玻璃](../acceptance/07/mirror-overlap.wl)使用 `rayOverlap:true` 和 `rayMediumDepth:2` 至 `8`。按每条路径进入各实体的先后，最后进入且尚未退出者决定当前介质。离开暂时被覆盖的实体时，只按放置身份移除它，其他实体保持原顺序，仍消耗一个穿越层。每条反射分支与通向光源的直线各自保存介质状态。未知身份的退出仍阻断。反向穿行可能改变优先级，避免边界共面。详见[交叠规则与验证](OVERLAP.zh-CN.md)。

新版本的解析画面、性能对照与当前限制见[嵌套介质和全反射实测](VOLUMES.zh-CN.md)。

### 镜中单次体积散射

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
        reflectionLayers:2,rayScatterSteps:8}
material Mist medium two_sided {
  surface(f){
    let loss=vec3(0.46,0.48,0.54)
    let mist=loss*f.tint.x
    return Medium{normal:f.normal,boundary:true,ior:1.0,rough:0.0,
                  absorption:loss-mist,scattering:mist,phase:f.tint.y}
  }
}
```

把 `Mist` 用在一个封闭网格上，放置时指定 `tint vec4(0.91,0.15,0.0,1.0)`，让聚光灯照进网格。将第一个分量改为 0，光束应消失，背景的直达透过率保持不变。雾箱上不要写 `radiance`，它会使该次放置在镜中变成不透明光源。

- `rayScatterSteps` 是 1 至 32 的无单位整数字面量，要求 `rayMediumDepth` 及其依赖项。关闭时省略该字段。填 0、`8.0`、`8s` 或缺少所需深度会触发 E0260。编译器在可达的封闭介质没有散射赋值或能证明其恒为零时省去积分代码。
- 每段有限行程使用当前实体入口处的均匀介质参数。`absorption` 和 `scattering` 按通道取非负值，两者之和决定消光，后者决定入散射强度。`phase` 限制在 −0.95 至 0.95，零表示各向同性，正值偏前向，负值偏后向。初始探针、嵌套、交叠和分光都遵循上面的介质选择规则。经过有厚度的普通平板时暂停外层雾的入散射，出板后恢复。
- 日光和 `cinema.lights` 点光表共用整段上的等距中点。单独声明的每盏 `light` 将同样数量的中点集中到光源半径内，聚光锥交点稳定时进一步缩小范围。各小段按指数衰减积分视线透过率，在中点计算光照和相位。通往灯的直线计入遮挡、界面透射和 RGB 消光。环境探针不提供入散射光源，当前不计算多次散射或折射焦散。
- 中点不消耗反射段、穿越层或分光名额。光源、行程和粗糙路径样本越多，检查可见性的成本越高。可从 8 步开始，在窄光束和细阴影处对比 16 与 32 步。见[实测与限制](SCATTER.zh-CN.md)。
- 点光和聚光的局部遮挡会先用灯与首尾采样点组成的三角形排除不相交的包围盒。剩余遮挡物继续按实际交点求可见性。可能透光、索引跨度过大或命中在边缘附近时回到有序检查。见[两轮实测](BEAM.zh-CN.md)。

### 多次分光与环境光

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayEnvironment:true,
        reflectionBounces:3,reflectionLayers:1,reflectionBranches:2}
```

这三个计数控制不同的成本。段数限制一条光路能转几次，层数限制每段遇到的透明面，分支数限制整个像素为玻璃反光启动多少条额外路径。上例可以经过两次玻璃反射并同时保留两次透射的贡献。

- `reflectionBranches` 要求 1 到 128 的整数字面量、开启 `rayMedia` 并设置至少两段。这个上限由同一像素的所有玻璃共享，进入下一段或返回上层时不重置。最近的非零玻璃反光先追踪到底，再恢复同一块玻璃的透射光。分光次数用完后仍按菲涅耳透射率继续。零反射权重不占用名额。薄片合成和不透明镜面转向也不占用。
- 编译器生成深度优先循环。设段数 B、层数 L、分支数 K，最多同时保存 min(K, B − 1) 份透射状态。即使 K 为 128，也至多同时挂起 7 条路径。状态包括 RGB 余量、距离上限、进出方向、之前命中的三角面以及当前层数。使用贴图或着色导数时还保存光线覆盖范围。在最保守的情况下，路径查询次数不超过 (K + 1) × B × (2L + 1)，光源遮挡和着色另计。上限较大时会有实际 GPU 成本。
- `rayEnvironment:true` 可单独搭配 `rayMaterials:true` 使用。次级 Surface 与主视图读取同一份天空光照探针、预积分 GGX 表及可选的静态光照体和动态传输体。金属粗糙度、各向异性、清漆、湿膜、散射色、绒面和遮蔽会参与计算。玻璃分出的方向在没有几何目标时读取探针，平板在出射后使用恢复的方向。平板未指定厚度且没有目标时，有消光的通道按无限光程归零。光线因层数不足被截断时不当作落空。
- 环境功能默认关闭。启用后会多绑定两张图，有体积烘焙结果时再加一或两张。总数超过 16 时，完整编译会报告 W0305 并声明设备所需的上限。主视图的天空外观与照明可不同，`sky(d,lighting)` 的第二个参数在烘焙探针时为 true。
- 当前环境反射仍受探针的角分辨率限制。次级材质的粗糙光泽可以采样环境贴图的模糊层。省略 `rayRoughSamples` 时对局部几何物体追踪单一镜面方向。环境光开关独立于介质深度和 `rayScatterSteps`。

### 粗糙反射与粗糙折射

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
        reflectionBounces:2,reflectionLayers:2,rayRoughSamples:16}
material Satin medium two_sided {
  surface(f){
    let r=if f.local.z<0.0 {f.tint.w} else {0.0}
    return Medium{normal:f.normal,ior:1.5,boundary:true,rough:r}
  }
}
```

上例只打磨局部 Z 为负的一侧。通过 `tint` 的第四分量控制其粗糙度。若只需金属光泽，使用 `cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,rayRoughSamples:8}` 和 `Surface.rough` 即可。

- `rayRoughSamples` 为 2 至 64 的无单位整数，要求 `rayMaterials:true`，另需 `reflectionBounces` 大于 1 或显式设置 `reflectionLayers`。不透明反射沿用原来的材质权重和粗糙度截止。每条采样光路独立拥有段、层及分支计数。总预算上界要再乘以采样数。
- 主镜平滑时所有样本共享第一次命中。某像素的完整光路没有方向变化时，着色器只算一次。方向按像素和路径事件确定，不随时钟重新选取。有限样本仍可见颗粒。光源可见性不追踪曲折光路。
- [实验](../acceptance/07/mirror-frost.wl)用 1、2 分别切换两面的打磨状态，空格改变屏距。可拖动[《雾帘》](../examples/veil/main.wl)中的玻璃，观察窗外细节。复核方法和限制见[实测](FROST.zh-CN.md)。

### 对照程序

| 入口 | 独立检查 |
|---|---|
| [光束](../acceptance/07/mirror-scatter.wl) | [日光与解析解](../tests/scatter-sun.browser.test.mjs)、[局部光束](../tests/scatter-beam.browser.test.mjs)、[灯表](../tests/scatter-table.browser.test.mjs)、[起点、交叠、分光与平板](../tests/scatter-path.browser.test.mjs) |
| [潮镜](../examples/tideglass/main.wl) | [交互验证](../tests/tideglass.browser.test.mjs)，拖动近处水面，A 切换雨，C 清波，R 复位 |
| [挡片与光源](../acceptance/07/mirror-shutter.wl) | [移动与擦边](../tests/beam-projection.browser.test.mjs)，通过 `cut` 改变遮挡状态 |
| [灯阙](../examples/lantern/main.wl) | [光束与挡片](../tests/lantern.browser.test.mjs)，按空格暂停，S 切换散射，B 切换挡片 |
| [嵌套玻璃](../acceptance/07/mirror-volumes.wl) | [两层折射与错误退出](../tests/mirror-volumes.browser.test.mjs)、[八层嵌套与分光](../tests/volume-stack.browser.test.mjs)、[光源可见度](../tests/volume-shadow.browser.test.mjs)、[放置身份](../tests/volume-identity.test.mjs) |
| [直角棱镜](../acceptance/07/mirror-prism.wl) | [临界角两侧与全反射](../tests/mirror-prism.browser.test.mjs)、[平滑表面与镜像缩放](../tests/volume-normal.browser.test.mjs) |
| [两次分光](../acceptance/07/mirror-branches.wl) | [三色独立目标与分支优先级](../tests/mirror-branches.browser.test.mjs)、[八段与 128 次上限](../tests/branch-depth.browser.test.mjs)、[两路梯度恢复](../tests/branch-footprint.browser.test.mjs) |
| [镜中环境光](../acceptance/07/mirror-environment.wl) | [展开相机逐像素对照](../tests/mirror-environment.browser.test.mjs)，包含光照体、传输体、探针和玻璃落空 |
| [星仪](../examples/syzygy/main.wl) | [三条光路与动态几何的组合](../tests/syzygy.browser.test.mjs) |
| [倾斜玻璃](../acceptance/07/mirror-medium.wl) | [折射、消光、层次和两个独立平板](../tests/mirror-medium.browser.test.mjs)、[双分支](../tests/media-split.browser.test.mjs)、[彩色透光](../tests/media-light.browser.test.mjs)、[贴图采样](../tests/medium-footprint.browser.test.mjs) |
| [日晷](../examples/solstice/main.wl) | [棱纹玻璃、移走侧光、调色、旋转与复位](../tests/solstice.browser.test.mjs) |
| [三镜光路](../acceptance/07/mirror-chain.wl) | [按光路展开的参考值](../tests/mirror-chain.browser.test.mjs)，含运动、快门、各段透明层、八次回访与像素覆盖范围 |
| [两层透明片](../acceptance/07/mirror-layers.wl) | [直线求交与线性混合](../tests/mirror-layers.browser.test.mjs)，含背面、深度交换、16 和 17 层、无材质闭包的显式颜色 |
| [远距离折转镜](../tests/mirror-far.browser.test.mjs) | 16、8,192、16,384、32,768 四个深度，两个方向，开启和关闭层预算，逐像素用双精度验证面内覆盖 |
| [独立编写的双反射程序](../trials/fold/attempt1.wl) | [修改输入和光段数](../tests/fold-trial.browser.test.mjs)，测试蓝色目标是否确实来自第二段 |
| [折光仪](../examples/periscope/main.wl) | [32 片旋转叶片和 3 个独立刻度](../tests/periscope.browser.test.mjs)，逐层关闭并恢复，检查画面和几何计数 |

[运行时数据、光路误差与测试边界](MIRROR-RESULTS.zh-CN.md)中分别记录几何更新、GPU 队列和跨引擎对照。可使用以下命令复验。

```sh
node wl.mjs run examples/periscope/main.wl
node wl.mjs catalog reflectionLayers
node wl.mjs catalog rayMediumDepth
node wl.mjs catalog rayOriginSolids
node wl.mjs catalog rayScatterSteps
node wl.mjs run acceptance/07/mirror-scatter.wl
node --test tests/scatter-option.test.mjs tests/scatter-shading.test.mjs
node --test --test-concurrency=1 tests/scatter-*.browser.test.mjs tests/lantern.browser.test.mjs
node --test tests/medium-depth.test.mjs tests/volume-identity.test.mjs
node --test --test-concurrency=1 tests/volume-*.browser.test.mjs
node --test tests/reflection-options.test.mjs tests/mirror-materials.test.mjs tests/ray-geometry-refit.test.mjs
node --test --test-concurrency=1 tests/mirror-*.browser.test.mjs tests/fold-trial.browser.test.mjs tests/periscope.browser.test.mjs
node tests/mirror-audit.mjs
node tests/ray-geometry-bench.mjs evidence/multiray/geometry-5267332.mjs
WL_GEOMETRY_BASELINE=evidence/multiray/geometry-5267332.mjs node tests/secondary-motion-bench.mjs
node tests/mirror-bench.mjs
node tests/mirror-bench.mjs --instrument
```
