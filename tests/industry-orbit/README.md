# 弦环整帧对照 · Three.js r180

## 当前版本的三方整帧复核

当前版本在同一台机器分别配对 Babylon.js 8.30.0 与 Three.js r180。每次比较都先验证 112 帧，另开无探针网页计时。两个配对使用相同的 WorldLang 计时页面和提交序列。复核同一配对的质量档、四轮交替计时、末状态，以及两组的 WorldLang 完整状态与 HDR、显示摘要。

```sh
node tests/industry-orbit/current.mjs
```

若需重新采集，准备硬件 WebGPU、Chrome、@babylonjs/core@8.30.0 和 three@0.180.0。下面的命令使用一个新建的空目录，不改动已有记录。将 WL_PEER_MODULES 指向这两个依赖所在的 node_modules 目录。

```sh
set -e
d=$(mktemp -d)
export WL_PEER_MODULES="$PWD/node_modules"
node tests/equation-orbit/run.mjs cadence verify "$d/babylon" 1920 3840
node tests/industry-orbit/run.mjs --verify "$d/three" 1920 3840
node tests/equation-orbit/run.mjs cadence measure "$d/babylon" 1920 3840
node tests/industry-orbit/run.mjs --measure "$d/three" 1920 3840
node tests/industry-orbit/run.mjs --repeat "$d/three" 3840 1920
node tests/equation-orbit/run.mjs repeat measure "$d/babylon" 3840 1920
node tests/industry-orbit/current.mjs "$d"
```

## 原始 Three.js 归档

在源码根目录运行。默认离线复核三档 112 帧的验证记录，以及 1080p、4K 两档各四轮计时。使用 Node.js 22，不启动浏览器，无需安装 Three.js。

```sh
node tests/industry-orbit/run.mjs --audit
```

另行采集使用硬件 WebGPU、Chrome 和本地安装的 three@0.180.0。三档等价验证可独立运行。计时需要同目录下已验证的对应尺寸记录。每次测量使用新目录，避免覆盖。

```sh
export WL_PEER_MODULES="$PWD/node_modules"
out=$(mktemp -d)
node tests/industry-orbit/run.mjs --verify "$out"
node tests/industry-orbit/run.mjs --measure "$out" 1920 3840
node tests/industry-orbit/run.mjs --repeat "$out" 3840 1920
node tests/industry-orbit/run.mjs --audit "$out"
```

WorldLang 使用 examples/equation-orbit/main.wl 的默认 Web 构建。Three.js 使用 WebGPURenderer、两个 Scene、Mesh、NodeMaterial、RenderTarget 及 TSL 的 WGSL 函数接口。控制器与光学公式沿用 equation-orbit 中手工编写的独立外部实现。显示材质做 Reinhard 映射、sRGB 编码和逐像素抖动，因此 Three.js 不额外做显示转换。

验证页逐帧核对线性 HDR 与显示颜色的完整字节摘要、11 个状态值、两个 pass 的实际附件与绘制量。第一遍是全屏三角形的 4× MSAA rg11b10ufloat 和单采样解析，第二遍绘制到 bgra8unorm 画布。每档共 112 帧，含往返动作的 29 个不同 HDR 状态。两份独立页面在原生像素尺寸运行。离线审计重建页面并核查归档哈希和状态，重新生成图像需要实际运行验证。

计时页不装载验证探针。每次浏览执行 16 帧预热、32 次单帧等待、8 次连续提交 8 帧后等待。每轮更换 Chrome 会话，按 ABBA、BAAB 交替访问两个引擎，并反向切换测试尺寸再重复。A 表示 WorldLang，B 表示 Three.js。每次等待后核对末状态。单帧延迟从推进输入到 GPU 队列完成，吞吐按总帧数除以各批次总耗时。吞吐不含等待垂直同步的时间。启动耗时包含页面与预热，WorldLang 编译单列。资源只计显式申请的存活缓冲和纹理字节。计时读回采用各自产品默认设置，WorldLang 每页返回一次 GPU 时间样本，Three.js 未启用 GPU 计时跟踪。

这组成绩仅面向本程序的完整解析渲染工作量。与其他时间采集的 Babylon.js 记录并列时，分别在各自同期测量中判断差距，避免把不同轮次的绝对帧率直接排名。

## 首次实测与独立复算

2026-12-28 05:38:44 至 05:39:21 EST，Apple M4、Headless Chrome 159、Metal 3 硬件 WebGPU。下表从原始单帧和批次行重新汇总，与脚本输出一致。每格吞吐来自 512 帧总数除以 64 批的累计等待时间，延迟来自另外 256 次单帧样本，单位均为毫秒。

| 尺寸 | 引擎 | 帧/秒 | 单帧中位 | P95 | P99 | 提交中位 | 存活申请字节 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1920×1080 | WorldLang | 372.45 | 4.225 | 7.860 | 10.445 | 0.115 | 49,324,528 |
| 1920×1080 | Three.js | 388.24 | 4.063 | 6.755 | 11.620 | 0.210 | 49,766,524 |
| 3840×2160 | WorldLang | 109.46 | 12.305 | 14.840 | 17.205 | 0.175 | 191,677,296 |
| 3840×2160 | Three.js | 113.69 | 11.918 | 16.000 | 18.395 | 0.308 | 199,065,724 |

WorldLang 对 Three.js 的合并吞吐比为 0.9593 与 0.9628。1080p 四轮中一轮略快，另外三轮落后。4K 四轮均落后。单帧中位时间也更长。两档的 P99 都略短，每档只有 256 个单帧样本，尾部统计易受个别峰值影响。四轮独立吞吐如下。

| 引擎与尺寸 | 正序 ABBA | 正序 BAAB | 反序 ABBA | 反序 BAAB |
|---|---:|---:|---:|---:|
| WorldLang 1080p | 355.78 | 390.95 | 368.95 | 375.86 |
| Three.js 1080p | 384.58 | 414.74 | 380.76 | 375.22 |
| WorldLang 4K | 107.83 | 109.97 | 110.19 | 109.89 |
| Three.js 4K | 110.39 | 115.07 | 115.34 | 114.11 |

两档的 WorldLang 计时页面摘要、对应 112 帧的 HDR、显示、状态记录均与此前 equation/orbit/cadence 的 WorldLang 部分一致。Three.js 通过 setRenderTarget、render 及内建解析完成两个 pass。按 r180 WebGPUBackend.finishRender 的实现，每次 render 都会提交命令。WorldLang 在同一编码器中记录两个 pass，一并提交。该差异会影响 CPU 提交工作和 GPU 调度。验证页还使用后端设备和纹理句柄读取真实解析附件；计时页仅由渲染器负责绘制和提交，外部用设备队列等待完成。两个引擎都能访问 timestamp-query，Three.js 的 trackTimestamp 为 false。不同的队列提交方式、计时采样和系统负载均可能影响结果，目前没有单独归因。启动采用预编译 WorldLang 页面和本地 Three.js 模块各自的默认加载方式，无法据此判断相同打包条件下的冷启动优劣。
