# Assembling a world · 从零件到街区

[Language and runnable example](LANGUAGE.md#assemblies-and-sections) · [夜港源码](../examples/nightport/main.wl) · [整车](../examples/atelier/gt.wl) · [叶轮](../examples/impeller/main.wl) · [测试数据](../evidence/assembly.json)

The same assembly model describes a city block, an instrument and a vehicle. Author the shape once in its local coordinates. Place its children by their joints. The compiler resolves static hierarchies at build time. The same definition can generate moving instances in WebAssembly. The screenshots below come from the interactive examples and contain no photographic inputs.

## 先决定哪些东西应该能分开

在夜港，一只瓶子放在柜台上，柜台属于店面，店面沿着街道重复。修改一个店面的间距时，它的灯、柜台和瓶子一起移动。换瓶子轮廓时，柜台仍按原来的接触面摆放。保持一个部件的原点、轴向及接合约定，就可以单独替换这个部件。

![店面里的灯具、座椅和瓶子](../evidence/market.png)

| 设计问题 | 写进语言的内容 | 实例 |
|---|---|---|
| 怎样描述轮廓 | `spline`、断面、旋转、扫掠和参数曲面 | 瓶肩、车身腰线、叶片扭转 |
| 各部分如何相连 | `part` 内的局部坐标、`mount` 和接合点 | 雨棚底面与灯具吊点对齐 |
| 哪些关系必须成立 | 参数类型、坐标约定、`require` | 轮胎与轮拱间隙、截面半径 |
| 哪些物体可以动 | 将变化量作为参数，从 `on view` 装配 | 轴向拆解、叶轮反转 |
| 哪些信息是连续的 | 表面函数、灯光、环境、雾和雨 | 倒影随积水和观察方向变化 |

### 把连接关系写出来

```wl
let socket=canopy+vec3(-side*0.31,-0.12,f32(i)*1.18-2.36)
mount Lantern(color) at space.mate(translate(socket),translate(UP*0.52))
```

上式求解「部件姿态 × 自身吊点 = 雨棚接点」。建模时先定单位、朝向、安装面、间隙和可动范围，再生成轮廓。父级使用平移、单位四元数和正的等比缩放。单独拉长某一个轴的操作留给底层几何。灯笼的吊点约定可以沿用在其他悬挂件上。

```sh
node wl.mjs inspect examples/nightport/main.wl --parts
node wl.mjs web examples/nightport/main.wl --verify --gpu-check -o nightport.html
```

第一条命令输出机器可读的树，含每个挂载点的世界位置、旋转、缩放、子件和几何实例数。最终街区有 **26 种挂载部件、2,392 次挂载、2,608 个静态几何实例**，最大嵌套五层。其中有 16 家店、9 个柜台、36 把凳子、81 只瓶子、45 盏灯笼、3 辆车和 12 套轮组。一个挂载点可以包含多个网格。父节点的实例数已经包含后代。渲染器按网格、材质和细节等级分批，运行时不遍历这棵静态装配树。

第二条命令验证优化前后的中间代码，并在本机 Chrome 中检查实际输出页面。类型、循环装配、静态变换、显式约束和着色器链接错误都可以在交付前发现。它不能证明任意模型无穿插，不能预测所有动态姿态，也不能保证另一台设备的显卡驱动可用。

## 同一辆车的两种用途

![整车工作台](../evidence/atelier.png)

在街道的 `world` 中，三次挂载 `gt.Coupe`，各自使用不同车漆和位置。展台从 `on view` 挂载同一个定义，改变 `e` 即可分离部件。E 切换拆装，C 换色，空格旋转，7、8、9 查看尾灯、车尾、车轮。局部细节来自断面和网格，透明件采用薄层近似。车身可视模型没有完整的动力或传动系统。

![车身、座舱、灯和轮组分离](../evidence/assembly.png)
![尾灯特写](../evidence/optic.png)

### 换一个对象

双级叶轮用一个截面函数定义弦长、扭角、侧向掠度和前缘退让，再将同一枚叶片沿两根同轴转动的部件装配 38 次。E 拆装，空格启停，2 侧看拆解。这里不需要引擎识别「汽车」或「叶轮」。

![双级叶轮](../evidence/impeller.png)

## 夜港同机位对照

| 0.4 | 0.5 |
|---|---|
| ![之前](../evidence/nightport-gt-before.png) | ![之后](../evidence/nightport-gt.png) |

两个版本使用同一相机位置、视角与截图尺寸。设计范围是浏览器实时交互。当前画面仍有简化反射、透明排序和细小边缘闪烁，尚未证明达到实车摄影、工业 CAD 精度或 UE5 的画面水平。实测也不支持与其他 Web 框架做性能排名。

## 性能与代价

一次 Apple M4 硬件 WebGPU 测量。两个 HTML 在同一个 Chrome 进程中以 1920 × 1080 运行，按 12 帧交替调换提交顺序。每组检查模拟状态哈希、浏览器错误和设备计时。CPU 为生成与提交该帧的主线程时间，分辨率约 0.1 ms。GPU 的计时区间不含页面加载、解码、显示同步或等待浏览器调度。各列独立统计。负百分比表示耗时下降。

### 0.4 与 0.5 的实际场景

每版每视角 720 帧，两版共 4,320 帧。版本间美术内容有变化。这一组反映实际体验所需的渲染成本变化。

| 1080p | GPU 中位数 / ms | 耗时变化 | GPU P95 / ms | CPU 提交中位数 / ms |
|---|---:|---:|---:|---:|
| 街区全景 | 2.788 → 2.848 | +2.2% | 4.492 → 5.073 | 0.2 → 0.2 |
| 车辆近景 | 2.904 → 2.656 | -8.5% | 4.710 → 4.511 | 0.2 → 0.2 |
| 移动镜头 | 4.230 → 4.057 | -4.1% | 5.003 → 4.787 | 0.3 → 0.4 |

新模型带来的代价主要体现在街区全景和文件体积。夜港从 147,508 字节增至 876,070 字节。移动视角的分段探针中，绘制次数从 131 增到 266，提交三角形从 911,434 减到 868,678。主颜色、深度与环境遮蔽、阴影三个阶段分别约 1.48、0.98、0.67 ms。探针额外执行 24 帧，结果与正表的整帧计时不可直接相加。下一步优先检查密集街区的小批次提交、远景零件合批和高分位抖动。

### 保持最终模型不变，单独替换后处理

同一个最终 Wasm 和渲染器，仅将 `runtime/post.wgsl` 换回 0.4 版作为对照。每版每视角 432 帧。折叠辉光插值采样并使用纹理聚集读取遮蔽数据。每个视角在最后一帧读回像素，三个视角中最大的单通道差为 1/255。高分位耗时仍有波动。

| 1080p | GPU 中位数 / ms | 耗时变化 | GPU P95 / ms | CPU 提交中位数 / ms |
|---|---:|---:|---:|---:|
| 街区全景 | 2.925 → 2.871 | -1.8% | 3.496 → 4.643 | 0.2 → 0.2 |
| 车辆近景 | 2.688 → 2.665 | -0.9% | 3.495 → 3.442 | 0.2 → 0.2 |
| 移动镜头 | 4.248 → 4.116 | -3.1% | 5.410 → 4.987 | 0.4 → 0.5 |

### 编译过程中的独立对照

- 迁移到装配语法前后，使用当时相同的几何和材质。两个静态视角抽帧完全相同，移动视角抽帧最大单通道差 1/255。页面仅相差 4 字节。之后继续增加了实物细节。
- 中间版本使用同一批网格测试压缩，页面从 1,214,013 字节减到 672,008 字节，抽帧像素不变。最终版本另用离线回归校验解码后的顶点、索引与未压缩字节完全一致。
- 第一轮长对照与其他浏览器回归重叠，数据保留在 `overlapWithTestsExcluded`，不进入正表。没有在普通办公电脑、手机或独立显卡上复测，无法由这一台机器推断所有设备。

### 复测

```sh
npm test
npm run verify
git show 6b1f6e7:examples/nightport/index.html > /tmp/nightport-04.html
node tests/compare-atelier.mjs /tmp/nightport-04.html examples/nightport/index.html 60
```

要复测后处理，在独立项目副本中取回 0.4 的 `runtime/post.wgsl`，用 `node wl.mjs web examples/nightport/main.wl -o /tmp/nightport-post04.html` 重新生成对照页。运行同一命令，把基准页替换为该文件，最后一个参数改为 36。测试需要支持时间戳查询的硬件 WebGPU。

本轮通过 129 项无界面测试、20 项浏览器测试和 7 个示例的优化验证。5 份独立 HTML 通过构建前浏览器检查，双星页面使用矢量路径。测试覆盖两个展台的拆装还原、局部坐标、静态与活动实例一致性、非法挂载、样条连续性、双模块着色器同名、设备恢复和离线启动。浏览器测试在临时配置中运行。
