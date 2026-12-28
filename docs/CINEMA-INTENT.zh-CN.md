# 用场景材质表达反射

要让镜中物体沿用它们自己定义的材质，并使用满强度反射，可写 `reflection:"scene"`。例如[《岬灯》精简版](../examples/breakwater-intent/main.wl)只改动了原作的一行。

```wl
cinema {reflection:"scene",reflectionLayers:2,rayEnvironment:true,rayTriangles:13200,curve:"aces"}
```

编译器发现海面使用 `medium deep`，将它还原到[原作](../examples/breakwater/main.wl)已有的配置。

```wl
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayEnvironment:true,rayTriangles:13200,curve:"aces"}
```

要使用 0.4 的反射强度，继续写 `reflection:0.4` 并显式选择材质和介质。所有数字写法保留原行为，单独写 `reflection:1.0` 仍然不会自动打开材质反射。

## 作者与编译器各自决定什么

| 选择 | 规则 |
| --- | --- |
| 反射强度与着色 | 作者写 `"scene"` 表示强度 1 并使用物体材质。编译器据此打开 `rayMaterials`。单次放置的 `radiance vec3(...)` 仍然优先。 |
| 介质 | 可达的 `place` 或 `draw` 沿次级路径使用 `medium` 或 `medium deep` 时，编译器打开 `rayMedia`。只声明材质、只在未调用的函数中绘制、所有放置都给定 `radiance`，均不会触发此项。显式指定 `rayMediumDepth` 或 `reflectionBranches` 也需要介质支持。 |
| 画面内容 | 作者决定天空照明 `rayEnvironment`、点云入镜 `rayCloud`、透明层和反射次数。声明天空和云不会自动改变镜中的画面。 |
| 资源和精度 | `rayTriangles` 保留既有默认 8192 和显式上限。层数、反射段数、分支数、介质栈深、起点实体数、粗糙采样和散射步数均沿用原有预算规则。编译器不会为通过检查而替作者增加预算。 |
| 可选策略 | `rayHitCache`、`rayCloudGaps`、`rayOverlap` 保留原有开关与前置条件，简写不会打开它们。 |

`reflectionLayers` 计算每个反射段允许通过的透明层。介质需要显式给出 1 到 16 的整数。缺少该预算时，E0260 指向 `"scene"` 并提示相关介质的名称或预算要求。为混合表面、裁切覆盖等设置透明层的原有约束依然生效。

显式写 `rayMaterials:true` 或 `rayMedia:true` 仍然有效。若同时写 `rayMaterials:false`，或已使用镜中介质又写 `rayMedia:false`，编译器报错并标出矛盾值。若确实要略过某个介质，给该次放置提供明确的 `radiance`。

## 执行与兼容性

[检查器](../src/check.mjs)沿已有的可达性分析收集材质。对同一网格与材质的多次放置，只要有一个可达位置使用自动着色，该材质就参与推导。[配置检查](../src/universe.mjs)在编译期完成展开与预算验证。运行时只接收原有字段，使用原有着色、资源分配和优化路径。

作者字段的顺序保留，推导字段紧跟 `reflection`。改变字段顺序不会改变材质、着色器或执行结果，但嵌入 Wasm 的 JSON 键顺序可能改变文件摘要。下列五件作品保持其他字段顺序与所有换行不变，分别对比可移植调试版与发布版，Wasm 和独立 HTML 均逐字节相等。

## 五次迁移的实际成本

每件作品只把满强度反射及其紧邻的 `rayMaterials:true`、适用时的 `rayMedia:true` 替换为 `reflection:"scene"`。其他字符、注释、镜头、交互、光照和资源预算全部保留。

| 作品 | 全文行数 | 声明行数 | 声明 token | 全文 token | 首稿后的修复轮次 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 岬灯 | 308 | 1 | 36 → 26 | 4978 → 4968 | 0 |
| 蝶影 | 232 | 2 | 39 → 29 | 4131 → 4121 | 0 |
| 潮汐 | 191 | 1 | 27 → 21 | 3032 → 3026 | 0 |
| 雾帘 | 157 | 2 | 51 → 41 | 2615 → 2605 | 0 |
| 灯阙 | 137 | 2 | 44 → 34 | 2490 → 2480 | 0 |
| 合计 | 1025 | 8 | 197 → 151 | 17246 → 17200 | 0 |

用 `js-tiktoken@1.0.21` 的 `o200k_base` 分别统计完整文件与独立声明。配置减少 23.35%，全文减少 0.27%，物理行数不变。五个首稿均通过编译、验证和产物比对。修复轮次只统计这次确定性的迁移，不能用来估计从零生成作品的成功率、模型调用成本或时间收益。

## 复验

下列历史摘要按 `dfa7eae` 的光学库复算。后续校正会改变介质着色器的字节，简写和展开在同一版本内仍等价。

在仓库根目录运行以下命令，生成的 HTML 可离线打开。

```sh
node wl.mjs check examples/breakwater-intent/main.wl
node wl.mjs web examples/breakwater-intent/main.wl --verify --release -o headland.html
node --test tests/cinema-intent.test.mjs
```

[对照记录](../evidence/intent/author.json)将调试版和发布版分别与 `4660205` 的[历史产物摘要](../evidence/architecture/compiled.json)核对，涵盖五个作品的主着色器、次级着色器、适用的顶点程序、Wasm 和 HTML。每次构建还在 CPU 上初始化 Wasm，连续四次执行 `tick` 和 `view(0,1920,1080)`，逐帧比对整块线性内存。该检查未提交 GPU 绘制，不能据此估算帧率、显存或跨设备画质。

复算[迁移成本与产物](../evidence/intent/measure.mjs)需要把 QA 环境已安装的 `js-tiktoken` 包目录作为参数传入。语言编译器与常规测试没有增加这个依赖。保存的[回归结果](../evidence/intent/checks.tap)还包括原有反射选项、介质、分支、采样、环境、点云、材质与缓存检查。

```sh
node evidence/intent/measure.mjs ../qa/node_modules/js-tiktoken
node --test --test-concurrency=1 tests/{cinema-intent,reflection-options,branch-options,medium-depth,rough-samples,ray-media,ray-materials,ray-environment,ray-cloud,ray-hit-cache}.test.mjs
```
