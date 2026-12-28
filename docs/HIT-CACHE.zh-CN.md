# 单次反射的首命中缓存

`cinema.rayHitCache` 允许同一像素复用上一条相同反射射线的最近网格交点。适合机位和几何稳定、材质或粒子持续变化的作品。默认关闭。开启后每像素增加 32 字节 GPU 存储，另用 16 字节传递参数。

在本机《潮汐》测试中，4K 连续吞吐从 28.85 提高到 34.63 帧/秒，已统计 GPU 分配增加约 253 MiB。4K 的全部单帧样本仍超过 60 帧/秒对应的时间预算。对照双方均使用 WorldLang，此项数据不能推算相对 Babylon.js 或 Three.js 的速度。

## 试用《昼针》

[独立 WL 源程序](../acceptance/07/mirror-cache.wl)用两块面板构成镜面和发光表盘。表盘在相机背后，只能在镜中看见。每帧改变指针角度。按 **C** 切换琥珀色和青色，按 **空格** 左右移动表盘，按 **R** 复位。示例仅有四个三角形，便于观察几何与着色的区别。

在源程序中声明缓存即可。下面摘录了示例的配置和输入处理。

```wl
cinema {reflection:1.0,rayMaterials:true,rayHitCache:true,rayTriangles:4,curve:"linear"}

state right:bool=false
state cool:bool=false
state elapsed:f32=0.0
uniform angle:f32=0.0
uniform pigment:vec3=vec3(1.0)
on tick(dt){elapsed+=dt}
on key "KeyC" down {cool=!cool}
on key "Space" down {right=!right}
on key "KeyR" down {right=false;cool=false;elapsed=0.0}
```

在源码根目录编译并验证。发布页可直接打开，无需服务器。

```sh
node wl.mjs verify acceptance/07/mirror-cache.wl
node wl.mjs web acceptance/07/mirror-cache.wl --release --verify -o mirror-cache.html
```

## 资格与边界

- 要求 `rayMaterials:true` 和至少一个可达的自动次级材质。只有显式 `radiance` 的程序不满足条件。网格容量 `rayTriangles` 需为正。
- 仅支持单次反射。多次反弹、透明层、粗糙多样本、介质嵌套以及次级顶点 `displace` 或 `varying` 程序不适用。编译器检查这些约束。
- 不要求开启 `rayCloud`。普通反射仍先使用屏幕空间结果，需要补充几何时才查询缓存。打开 `rayCloud` 时先求最近网格交点，再按该距离裁剪当帧点云。两条路径都重新求材质、光照和最终颜色。阴影和全局间接光查询各自执行。
- 频繁移动相机、持续抖动采样或每帧上传网格都会缩短复用时间。此时额外的键比较、显存访问和缓存分配可能抵消收益。应使用目标作品的动画与交互负载分别测量。

## 复用条件

一次命中保存叶节点编号、两个重心坐标和距离，未命中也可以复用。每个像素占一个四分量 f32 结果和一个四分量 u32 键。

1. 目标尺寸和像素位置确定缓存槽位。全局编号对应当前网格版本和相机。运行时逐位比较眼位和抖动后的三个相机基向量，共 12 个 f32 分量。动画时钟不参与比较。
2. GPU 核对深度、法线和全局编号。法线来自 RGBA16F，前两分量打包后反解并逐位检查。不能精确往返时直接重新求交。判定过程不使用近似阈值或有碰撞可能的哈希键。
3. 网格重新上传、实例变换或次序变动导致的树更新、控制参数变化、重置和还原都会使旧键失效。尺寸变化重新分配两张表。编号达到 16,777,215 后，在复用编号前清空键表。缓存不写入作品快照。
4. 两个额外的片元存储绑定只供反射传输阶段使用。设备分配完成前使用原有管线。请求尺寸超过单缓冲区上限、设备绑定不足或缓存分配失败时，保留普通求交路径。迟到的分配结果不能替换新尺寸的绑定。

诊断时可查看 `wl.world.cinema.stats`。这些字段用于检查运行状态，作品本身通过 WL 配置开启缓存。

| 字段 | 含义 |
|---|---|
| `rayHitCacheBytes` | 已生效的键表和结果表总字节数，不含额外的 16 字节参数 |
| `rayHitCacheEpoch` | 当前相机和几何编号。这个数不能换算成命中率 |
| `rayHitCacheReason` | 成功为 `null`，等待分配为 `pending`。回退原因包括 `binding-limit`、`buffer-limit`、`allocation` 或 `ineligible` |

## 《潮汐》同画质对照

使用 Apple M4、Chrome 159 和硬件 WebGPU Metal 3。A 直接编译[《潮汐》原文](../examples/orbits/main.wl)，B 仅增加 `rayHitCache:true`。两者保留原生尺寸、4,096 个运动粒子、3,972 个三角形、相同材质和全部后处理。关闭自适应。每帧推进一个模拟时刻，点云索引每帧重建。计时期间无粒子数组下载。

| 尺寸 | 缓存 | 首帧中位 ms | 单帧中位 / P95 / P99 ms | 8 帧组折算每帧中位 ms | 连续帧/秒 |
|---|---|---:|---:|---:|---:|
| 1920×1080 | 关 | 63.60 | 9.50 / 10.60 / 11.00 | 8.86 | 112.36 |
| 1920×1080 | 开 | 108.30 | 8.10 / 10.70 / 11.10 | 7.27 | 135.54 |
| 3840×2160 | 关 | 99.75 | 35.70 / 37.10 / 39.00 | 34.07 | 28.85 |
| 3840×2160 | 开 | 110.45 | 29.50 / 32.60 / 33.70 | 28.47 | 34.63 |

1080p 连续吞吐提高 20.63%，两轮分别提高 21.97% 和 19.35%。单帧 P95 和 P99 各增加 0.10 毫秒。4K 连续吞吐提高 20.02%，两轮分别提高 20.99% 和 19.05%。两个版本在 1080p 均有 0/128 帧超出 16.667 毫秒，4K 均为 128/128。首帧每格只有四个样本，两档开缓存后首帧中位均增加。

| 尺寸 | 关闭时已统计 GPU 字节 | 开启时已统计 GPU 字节 | 缓存表字节 |
|---|---:|---:|---:|
| 1920×1080 | 469,709,608 | 536,064,824 | 66,355,200 |
| 3840×2160 | 1,719,364,776 | 1,984,785,592 | 265,420,800 |

两档点云树都占 163,840 字节。Wasm 内存为 655,360 字节，主机几何为 265,586 字节。GPU 数值只含运行时统计的分配，未测驱动内部峰值。每版每档编译含验证只测两次，关闭时四次观测范围为 101.57 至 475.69 毫秒，开启时为 83.62 至 164.13 毫秒。编译共用同一 Node 进程，样本不足以判断编译速度差异。

### 采样与审计

每档第一轮按 ABBA，第二轮按 BAAB。每次打开页面交替安排逐帧等待与连续提交两种模式。每种模式预热 8 帧再记录 32 帧。合计每版每档 128 个独立单帧和 16 组连续八帧。单帧从推进模拟到 GPU 队列完成，连续吞吐用组内总帧数除以总时间。数据反映整帧耗时，不能单独归为网格查询时间。

每次访问完成计时后，再依次推进 1、11、23 个时刻，读取整屏 RGBA16F 历史与显示 RGBA。16 次访问共 48 组双摘要均和[原版记录](../evidence/cloud-tree/)相同。比较的是每档三个固定时刻，没有逐帧读回计时序列。此轮只在单台物理设备上验证。

- [离线复算与采集脚本](../tests/hit-cache-cost.mjs)重建两套程序，核对页面、Wasm 和着色器摘要、交替顺序、动画状态、资源分项以及画面，再计算分位数。
- 原始记录分为 [1080p 第一轮](../evidence/hit-cache/orbits-1080-1.json)、[第二轮](../evidence/hit-cache/orbits-1080-2.json)、[4K 第一轮](../evidence/hit-cache/orbits-2160-1.json)和[第二轮](../evidence/hit-cache/orbits-2160-2.json)。
- [发布版测试](../tests/mirror-cache.browser.test.mjs)核对真实按键、色彩和屏幕位置。换色后几何上传次数和缓存编号不变，移动后两者增加。[动态测试](../tests/ray-hit-cache.browser.test.mjs)覆盖法线、相机、重叠顺序、快照、抖动、尺寸切换与模拟资源限制。[分配测试](../tests/ray-hit-store.test.mjs)覆盖异步失效和相机分量的逐位比较。
- [配置检查](../src/universe.mjs)和[着色器检查](../src/wgsl.mjs)负责资格诊断。[运行时](../runtime/cinema.js)负责管线、失效与求交。[页面生成器](../src/web.mjs)从未开启此选项的程序中移除相关实现。

第一条命令离线复算，第二条包含需要硬件 WebGPU 的功能测试。

```sh
node tests/hit-cache-cost.mjs
node --test --test-concurrency=1 tests/ray-hit-store.test.mjs tests/ray-hit-cache.browser.test.mjs tests/mirror-cache.browser.test.mjs
```

在相同浏览器和适配器上重新采集，按原顺序分别保存新记录。脚本校验基准环境与归档一致，输出不会覆盖原始证据。

```sh
out=$(mktemp -d)
node tests/hit-cache-cost.mjs 1080 1 > "$out/orbits-1080-1.json"
node tests/hit-cache-cost.mjs 2160 1 > "$out/orbits-2160-1.json"
node tests/hit-cache-cost.mjs 2160 2 > "$out/orbits-2160-2.json"
node tests/hit-cache-cost.mjs 1080 2 > "$out/orbits-1080-2.json"
```
