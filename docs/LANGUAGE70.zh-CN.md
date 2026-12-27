# WorldLang 原 70 项能力独立复核（历史基线）

新一轮证据见[当前逐项进度](PROGRESS70.zh-CN.md)。本页保留原编号、需求名称与基线判断。

按本地提交 `dc0ed56` 复核，**29 项同时具备纯 `.wl` 作者入口和核心功能证据**，其中 17 项可通过程序逻辑或标准库编排，12 项主要通过声明启用。另有 5 项具备直接入口但实现不全，8 项具备直接入口但关键效果待验证。19 项只开放了部分语言能力，8 项核心操作需作者调用 JS 或独立工具。最后 1 项是跨设备外部验收，仍缺证据。

## 作者入口与功能证据分开计数

| 作者可用方式 | 已实现 | 部分实现 | 待验证 | 共计 |
|---|---:|---:|---:|---:|
| WL 编程 | 17 | 0 | 3 | 20 |
| WL 声明 | 12 | 5 | 5 | 22 |
| 部分 WL | 10 | 9 | 0 | 19 |
| 外部调用 | 3 | 5 | 0 | 8 |
| 外部验收 | 0 | 0 | 1 | 1 |
| 合计 | 42 | 19 | 9 | 70 |

- 作者只写 `.wl` 即可运行的标准库、声明、编译器自动生成的代码和默认运行时行为都算纯语言入口。声明启用的内置行为不等于程序能读回、修改或组合其内部数据。
- “部分 WL”表示语言能启动一部分行为，仍有关键操作留在宿主。“外部调用”表示核心操作目前需要作者另写 JS 或调用独立转换工具。“外部验收”单列，不作为语法缺口。
- 功能一栏含宿主和工具实现。已实现表示代码及相关测试或留存记录支持表中范围内的核心行为。部分实现表示已知有原要求尚未实现。待验证表示有相关代码，缺少独立的关键场景或画质、性能验证。42 项功能有证据，不能据此宣称已交付 42 项语言能力。
- 入口复核依据为 `src/parser.mjs:305`、`src/check.mjs:17`、`src/check.mjs:31`、`src/check.mjs:656`、`src/universe.mjs:7`、`runtime/world.js:61` 及对应标准库。现有 `cloud`、`cinema`、`universe` 为主模块字面量记录。GPU 存储读取受程序阶段限制。
- 复核依据是已有实现与测试，未为 70 项分别编写独立验收程序。下表路径相对源码根目录，数字表示基线提交中的起始行。后续编译优化保持源语言接口不变，未改变本表完成数。

## 按原分组看剩余工作

| 范围 | 纯 WL 且核心功能有证据 | 直接入口但实现不全 | 直接入口但待验证 | 仅部分 WL | 需外部调用 | 外部验收待补 | 共计 |
|---|---:|---:|---:|---:|---:|---:|---:|
| P0（01–06 组） | 23 | 2 | 3 | 12 | 6 | 0 | 46 |
| P1（07–10 组） | 6 | 3 | 5 | 7 | 2 | 1 | 24 |
| 合计 | 29 | 5 | 8 | 19 | 8 | 1 | 70 |

建议把补齐入口的验收写成源程序。让同一个 `.wl` 示例对计算结果按条件筛选并排序，在点击或框选时获得带编号和代次的结果，再通过业务标识找到来源并更新镜头焦点。测试驱动只负责提供输入和读取输出，不能代替示例调用宿主 API 完成业务逻辑。画面质量、帧耗时与跨设备一致性分开验收。

## 逐项结果

| 编号 | 原始需求 | 作者入口 | 源程序可做的事及限制 | 功能（含宿主） | 核心证据或剩余工作 | 实现入口 | 测试与留存数据 |
|---|---|---|---|---|---|---|---|
| 01.01 | WorldLang 原生 GPU 通用计算语法 | WL 编程 | `storage`、`compute` 及阶段检查 | 已实现 | 语法、类型、输出和访问阶段检查已接入编译。采用每线程一个输出元素的计算模型。 | `src/parser.mjs:305` | `tests/universe.test.mjs:8` |
| 01.02 | GPU 并行计算任务定义与调度 | WL 编程 | `start/tick/frame` 自动调度。显式手动触发另需 JS | 已实现 | 启动、模拟、绘制与手动调度，按声明顺序传递前一任务的结果。 | `runtime/compute.js:25` | `tests/compute.browser.test.mjs:31` |
| 01.03 | GPU 常驻数据及可读写缓冲区 | WL 编程 | 用存储下标读取，以内核返回值写入相应槽 | 已实现 | 四种标量和向量类型，双缓冲，受容量与显卡限制。 | `runtime/compute.js:10` | `tests/compute.browser.test.mjs:31` |
| 01.04 | CPU 与 GPU 数据共享、同步及增量传输 | 部分 WL | `storage … from` 会增量上传。回读和指定区段传输需 JS | 已实现 | CPU 状态镜像按变动区段上传，测试覆盖单字变化，回读需显式请求。 | `runtime/compute.js:140` | `tests/compute.browser.test.mjs:78` |
| 01.05 | GPU 大规模动态实例生成与变换 | WL 声明 | `cloud.positions/mesh/spin/scale` 绑定实例数据 | 部分实现 | 云实例支持位移、绕 Y 轴旋转、统一缩放。需补任意三维姿态、非均匀缩放及大规模网格变换验证。 | `runtime/cloud.js:250` | `tests/cloud.browser.test.mjs:123` |
| 01.06 | GPU 并行空间查询、筛选与排序 | 外部调用 | 需 JS 调用 `cloud.query`、`compute.sort` 及消费结果 | 已实现 | 并行空间筛选、最近命中归约和稳定索引排序已接通，排序键按有限值使用。 | `runtime/cloud.js:351`、`runtime/compute.js:72` | `tests/compute.browser.test.mjs:31`、`tests/cloud.browser.test.mjs:38` |
| 01.07 | GPU 计算结果直接参与渲染 | WL 编程 | `surface` 读存储，`cloud` 按名称绑定位置或颜色 | 已实现 | 材质和粒子均可直接读取计算存储，正常模拟阶段无需位置回读。 | `src/wgsl.mjs:271`、`runtime/world.js:43` | `tests/compute.browser.test.mjs:78`、`evidence/world-examples.json` |
| 01.08 | GPU 状态快照、恢复及确定性机制 | 外部调用 | 需 JS `world.snapshot/restore`。指定种子仅控制初始化 | 部分实现 | 固定步长和整数重放有证据。并行原子插入使密集碰撞候选顺序可变，需补确定顺序及重放压力对照。 | `runtime/compute.js:116`、`runtime/cloud.js:73` | `tests/compute.browser.test.mjs:31`、`evidence/world-adapters.json` |
| 02.01 | 十万级、百万级动态粒子模拟与绘制 | WL 声明 | `cloud.count` 可声明到 1,048,576 | 已实现 | 十万、百万档模拟及绘制均有记录，仅证明固定 640×360 下工作。百万碰撞未达每帧 16.67 毫秒。 | `runtime/cloud.js:124` | `tests/bench-cloud.mjs`、`evidence/cloud-native.json` |
| 02.02 | GPU 粒子生命周期管理 | WL 声明 | `cloud.life/stagger/delay/loop` | 已实现 | 出生延迟、寿命、代次、循环和终止均有断言。 | `runtime/cloud.js:124` | `tests/cloud.browser.test.mjs:82` |
| 02.03 | 多种发射器及任意几何表面发射 | WL 声明 | `cloud.emitter/surface`，三角面列表为字面量 | 已实现 | 点、球、环、盒和按任意三角面列表面积加权发射。输入须先三角化。 | `runtime/cloud.js:24` | `tests/cloud.browser.test.mjs:82` |
| 02.04 | 引力场、涡旋场、流场、噪声场及组合场 | WL 声明 | `cloud.gravity/attract/vortex/flow/noise/field`，流场可绑定计算存储 | 已实现 | 多场叠加、三线性查场和种子复演，支持重力、涡旋与噪声。 | `runtime/cloud.js:110` | `tests/cloud.browser.test.mjs:82` |
| 02.05 | 大规模粒子间相互作用与碰撞 | WL 声明 | `cloud.collision/stiffness/restitution` | 部分实现 | 每槽最多扫描 256 个候选。仅 512 粒子样例有全对校验，密集簇可能漏碰。外接位置只替换显示与查询。需补溢出处理和实际碰撞位置一致性。 | `runtime/cloud.js:82` | `tests/cloud.browser.test.mjs:169`、`evidence/cloud-native.json` |
| 02.06 | 粒子独立属性、标识及数据绑定 | 部分 WL | `baseId`、位置、颜色和记录可声明。逐粒子写入业务值及标志需 JS | 已实现 | 独立槽位、标识、代次、业务字段和颜色，覆盖重用后的旧选择失效。 | `runtime/cloud.js:635` | `tests/cloud.browser.test.mjs:38` |
| 02.07 | 粒子拖尾、光带、轨迹及连续流动效果 | WL 声明 | `cloud.trail/segments` | 已实现 | 支持 1–4 段历史，测试外接位置和回放后的轨迹一致性。 | `runtime/cloud.js:161` | `tests/cloud.browser.test.mjs:153` |
| 02.08 | 粒子细节层级、密度调节及自适应预算 | WL 声明 | `cloud.lodNear/lodFar/lodDensity/density` 和 `universe.adaptive` | 已实现 | 支持距离密度、选中保留和渐进调档，自适应须显式开启。降低绘制密度不减少模拟槽数。 | `runtime/cloud.js:206`、`runtime/world.js:131` | `tests/cloud.browser.test.mjs:123`、`tests/universe.test.mjs:63` |
| 03.01 | 大世界坐标精度管理及浮动原点 | WL 编程 | `std/planet` 的 Address、move、offset | 已实现 | 跨格小位移和浮动原点重定位有数值断言，需给出未损失精度的原始坐标。 | `lib/planet.wl:25`、`runtime/spatial.js:254` | `tests/spatial.test.mjs:23` |
| 03.02 | 多级局部坐标系及嵌套空间 | WL 编程 | `std/planet` 的 nested、placeAt、local、resolve | 已实现 | 验证旋转、单位缩放、局部反解和多级空间。 | `lib/planet.wl:34` | `tests/spatial.test.mjs:23` |
| 03.03 | 微观、物体、建筑、城市尺度连续转换 | WL 编程 | `std/planet` 的 units | 待验证 | 单位插值只检查中点。需以跨微观至城市的连续镜头验证边界、抖动、深度和细节衔接。 | `lib/planet.wl:45` | `tests/spatial.test.mjs:23` |
| 03.04 | 超大场景空间分区及动态加载卸载 | 外部调用 | 动态分区调用 JS `spatial.Tiles` | 部分实现 | 支持分区加载规划和取消，测试加载的是占位标识。需接入真实资产上传、绘制、卸载与回收。 | `runtime/spatial.js:411` | `tests/spatial.test.mjs:51`、`tests/spatial.test.mjs:91` |
| 03.05 | 模型、材质、粒子、光照的多级细节管理 | 部分 WL | `std/planet.detail` 生成四类权重。跨资源调度依赖 JS | 部分实现 | 四类权重和资源成本已经定义。需证明同一场景四类资源按距离协同替换，避免超过预算。 | `lib/planet.wl:52`、`runtime/spatial.js:475` | `tests/spatial.test.mjs:51` |
| 03.06 | 高速运镜下的细节预加载与平滑切换 | 外部调用 | 需 JS `Tiles.update` 推进预取与渐变 | 部分实现 | 预测位置、预取和淡入权重已提供，仍由宿主按权重绘制。需补高速运动下的迟到资源与回退路径。 | `runtime/spatial.js:475` | `tests/spatial.test.mjs:51` |
| 03.07 | 大规模动态对象的空间索引与裁剪 | 部分 WL | 绘制自动裁剪。动态维护和查询索引需 JS `spatial.Index` | 已实现 | 多层哈希、动态移动、删除和裁剪有暴力遍历对照。十万对象查询 29.01 毫秒，不能据此承诺逐帧全量裁剪。 | `runtime/spatial.js:292` | `tests/spatial.test.mjs:111`、`evidence/spatial.json` |
| 03.08 | 超大场景的内存、显存和资源预算管理 | 部分 WL | `universe.budgetMB` 约束存储计划。分区成本管理依赖 JS | 部分实现 | 加载中和过渡期按声明成本预留，渲染器资源另算。需把实际上传、释放与总内存预算联动。 | `runtime/spatial.js:411`、`runtime/world.js:52` | `tests/spatial.test.mjs:91` |
| 04.01 | 任意三维模型的高密度表面及体积采样 | 外部调用 | JS `spatial.sample` 返回采样数据。表面发射没有等价的可读采样结果 | 已实现 | 面积和体积采样支持凹体、空腔与离散部件。体积要求闭合网格，已检查无效输入。 | `runtime/spatial.js:36`、`runtime/spatial.js:87` | `tests/spatial.test.mjs:131`、`evidence/spatial.json` |
| 04.02 | 模型与粒子的双向连续转换 | 部分 WL | `std/change.layers` 配合预设端点可插值。任意几何采样与上传需 JS | 部分实现 | 可在预存模型和采样点之间往返。示例通过模型淡出叠加粒子，点云位置第四分量的权重未自动用于显示。需补两端可见性和密度守恒的连续过渡。 | `runtime/spatial.js:189`、`lib/change.wl:38` | `tests/spatial.browser.test.mjs:41` |
| 04.03 | 模型与线框、轮廓、点云之间的连续转换 | 部分 WL | 可调 `std/change.layers` 权重。任意模型的轮廓与线框采样需 JS | 已实现 | 可重采样为线框、轮廓和点云并按进度过渡。轮廓按面朝向取边，未做隐藏线消除。 | `runtime/spatial.js:87`、`lib/change.wl:38` | `tests/spatial.test.mjs:155`、`tests/spatial.browser.test.mjs:41` |
| 04.04 | 不同拓扑结构模型之间的形态转换 | 外部调用 | 需 `src/reform.mjs` 先生成变形资产，`std/change.rig` 仅驱动生成结果 | 部分实现 | 端点几何已验证。三角形独立对应，限制 87,381 面。需验证中间状态裂缝、翻面、自交及 UV 衔接。 | `src/reform.mjs:66` | `tests/spatial.test.mjs:309` |
| 04.05 | 不同数量采样点之间的大规模高效匹配 | 部分 WL | `std/morph.slot` 可按顺序重映射。空间匹配需 JS `spatial.match` | 已实现 | Morton 排序和对应重数可复演，百万对 61 万点匹配用时 312.02 毫秒，适合预计算。 | `runtime/spatial.js:140` | `tests/spatial.test.mjs:155`、`evidence/spatial.json` |
| 04.06 | 局部解构、分解、聚合及重新组装 | WL 编程 | `std/change` 的 local、piece | 已实现 | 遮罩、延迟、轨迹弯曲、片段转轴和反向重组有数值断言。 | `lib/change.wl:33`、`runtime/spatial.js:189` | `tests/spatial.test.mjs:155` |
| 04.07 | 转换过程中位置、速度、加速度及材质的连续性 | WL 编程 | `std/change` 的 track、reverse、finish | 已实现 | 五次曲线约束位置、一阶和二阶导数。材质连续性覆盖 RGBA、粗糙度、金属度和自发光等参数。 | `lib/change.wl:10` | `tests/spatial.test.mjs:193` |
| 05.01 | 全局稳定对象身份及引用 | WL 声明 | `universe.records` 声明静态标识和视图键。动态查找需 JS | 已实现 | 同一世界内记录编号唯一，绑定可独立变化，代次阻止误识别。 | `runtime/lineage.js:3` | `tests/universe.test.mjs:31` |
| 05.02 | 跨章节、跨场景的对象身份保留 | WL 声明 | `records[].views[].scene` 声明场景映射 | 待验证 | 已验证命名场景键与同一记录的映射。需真实演示章节切换、回退和重放后核对身份。 | `runtime/world.js:61`、`runtime/lineage.js:58` | `tests/compute.browser.test.mjs:31`、`tests/universe.test.mjs:31` |
| 05.03 | 跨模型、粒子、文字、图表的身份映射 | WL 声明 | `views[].kind/key` 声明静态映射。动态查找需 JS | 已实现 | 模型、粒子、文字和图表可显式关联到同一标识。表现绑定由应用提供。 | `runtime/lineage.js:5` | `tests/universe.test.mjs:31`、`tests/compute.browser.test.mjs:31` |
| 05.04 | 对象拆分、合并、派生及继承关系 | 部分 WL | `parents/operation` 声明关系。运行时拆分和合并需 JS | 已实现 | 父子边、拆分、合并及派生操作可追溯，重复编号与无效祖先被拒绝。 | `runtime/lineage.js:76` | `tests/universe.test.mjs:31` |
| 05.05 | 数据来源、加工过程、流转路径和结果追溯 | 部分 WL | `source/operation` 记录来源与加工，完整遍历需 JS | 已实现 | 根记录保存来源，派生记录保存操作，可正反向遍历，写入方负责提供业务语义。 | `runtime/lineage.js:50` | `tests/universe.test.mjs:31` |
| 05.06 | 对象表现形式改变时保留选择、焦点和交互状态 | 部分 WL | `inspect` 维护云选择。换视图、绑定和恢复扩展状态需 JS | 已实现 | 选择、焦点和扩展状态绑定业务标识，覆盖视图解绑和恢复。画面更新由应用消费状态。 | `runtime/lineage.js:65` | `tests/universe.test.mjs:31` |
| 05.07 | 数据聚合后的反向查询与原始对象定位 | 部分 WL | `inspect` 展示至多三条来源。完整反查与定位需 JS | 已实现 | 可从聚合结果反查去重原始记录并定位所属场景。 | `runtime/lineage.js:73` | `tests/compute.browser.test.mjs:31` |
| 06.01 | 三维自由轨迹、样条曲线及弧长参数化运动 | WL 编程 | `std/rigcam` 的 spline、distanceAlong、path | 已实现 | 三维样条、32 段弦长近似和弧长反求均有实现与测试。 | `lib/rigcam.wl:9` | `tests/spatial.test.mjs:215` |
| 06.02 | 动态目标跟随及预测跟随 | WL 编程 | `std/rigcam` 的 predict、follow | 已实现 | 使用目标速度和加速度预测，再按固定步长跟随。 | `lib/rigcam.wl:41` | `tests/spatial.test.mjs:215` |
| 06.03 | 指定目标在屏幕中的位置、大小和占比 | WL 编程 | `std/rigcam.frame` | 已实现 | 由目标、画幅、屏幕坐标和高度占比反求机位，测试投影结果。 | `lib/rigcam.wl:50` | `tests/spatial.test.mjs:215` |
| 06.04 | 摄像机惯性、阻尼、加减速及平滑衔接 | WL 编程 | `std/rigcam.follow` 与 `std/motion` 的运动函数 | 已实现 | 阻尼跟随和具有速度约束的过渡已实现，路径节奏由调用方提供。 | `lib/rigcam.wl:46` | `tests/spatial.test.mjs:215`、`tests/motion.test.mjs` |
| 06.05 | 摄像机碰撞检测、自动避障及遮挡纠正 | WL 编程 | `std/rigcam.sweep/avoid` 每次处理一个球。索引搜索需 JS | 已实现 | 球形扫掠、视线缩臂与多障碍搜索，包围体决定精度。无解时返回状态。 | `lib/rigcam.wl:95`、`runtime/spatial.js:364` | `tests/spatial.test.mjs:246` |
| 06.06 | 动态对焦、焦点跟随及焦距连续变化 | WL 编程 | `std/rigcam.focus/vfov` 配合动态 `grade` 和 `camera` | 已实现 | 验证轴向焦平面与毫米焦距的渐变、焦距到视场角的转换。 | `lib/rigcam.wl:123` | `tests/spatial.test.mjs:277` |
| 06.07 | 多目标约束及目标间平滑切换 | WL 编程 | `std/rigcam` 的 enclose、group、combine | 已实现 | 多目标包围取景、加权目标和竖屏占比，连续切换由动画权重驱动。 | `lib/rigcam.wl:59` | `tests/spatial.test.mjs:277` |
| 06.08 | 高速俯冲、翻滚、跨尺度运动的姿态稳定性 | WL 编程 | `std/rigcam.transport` | 待验证 | 目前验证两次方向变换和四元数归一化。需连续俯冲、滚转和跨原点的姿态跳变与视差误差测试。 | `lib/rigcam.wl:83` | `tests/spatial.test.mjs:277` |
| 07.01 | 高品质物理材质及多层材质混合 | WL 编程 | `std/layers` 的 coat、blend | 已实现 | 物理表面混合、清漆和液膜分层，GGX 积分与分层光学有独立断言。 | `lib/layers.wl:28`、`lib/layers.wl:52` | `tests/materials.test.mjs:131`、`tests/materials.browser.test.mjs:164` |
| 07.02 | 动态全局光照及多次间接反射 | WL 声明 | `cinema.gi` | 部分实现 | 两次间接反弹依赖当前屏幕。需补视野外动态遮挡、发光体的间接贡献与多视角连续性。 | `runtime/cinema.js:408` | `tests/cinema.browser.test.mjs:24`、`tests/lighting.browser.test.mjs:47` |
| 07.03 | 任意物体之间的动态实时反射 | 部分 WL | `cinema.reflection` 与盒、球反射代理。登记任意三角网格需 JS | 部分实现 | 屏幕反射加离屏三角形代理，代理的几何与辐射值需手工提供。需自动同步普通动态场景和材质。 | `runtime/cinema.js:137`、`runtime/cinema.js:439` | `tests/cinema.browser.test.mjs:53` |
| 07.04 | 多层透明物体与顺序无关透明渲染 | WL 声明 | `cinema.oit` | 已实现 | 加权 OIT 换序测试有直接像素断言。适用于半透明材质和非加法云，折射介质另走光学界面。 | `src/cinema.mjs:18` | `tests/cinema.browser.test.mjs:70` |
| 07.05 | 高质量玻璃、折射、透射及吸收表现 | WL 编程 | 光学介质与 `std/layers.glass` | 已实现 | 折射、透射、吸收和前景关系有独立验证，限已实现的介质界面。 | `lib/layers.wl:14`、`runtime/medium.wgsl` | `tests/medium.browser.test.mjs:12`、`tests/materials.test.mjs:113` |
| 07.06 | 动态局部光源阴影及大规模灯光管理 | 部分 WL | `light` 支持常规局部光。大批量灯光登记需 JS | 部分实现 | 可登记 4,096 个局部光源，每簇至多保留 48 条，阴影依赖屏幕深度和登记网格。需验证密集溢出与离屏动态投影。 | `runtime/cinema.js:58`、`runtime/cinema.js:343` | `tests/cinema.browser.test.mjs:24` |
| 07.07 | 高质量大气散射、体积光与空间雾 | WL 声明 | `cinema.scatter` 配合雾和体积绘制 | 待验证 | 有散射、体积光、雾和深度处理。新大气测试只要求像素发生变化，需补低太阳角、强逆光和长距离参考偏差。 | `runtime/cinema.js:490` | `tests/volume.browser.test.mjs:12`、`tests/cinema.browser.test.mjs:24` |
| 07.08 | 高精度材质细节及远近距离稳定表现 | WL 编程 | `std/shading` 的投影、滤波及采样函数 | 待验证 | 解析过滤与若干采样极值有断言。需验证同一高频材质从远到近的闪烁、细节损失及误差。 | `lib/shading.wl:14` | `tests/universe.test.mjs:53`、`tests/materials.browser.test.mjs:164` |
| 08.01 | 摄像机运动模糊 | WL 声明 | `cinema.shutter` | 待验证 | 相机重投影与快门已提供，现有测试同时改变快门和时间抗锯齿。需用静止物体、只移动相机验证模糊方向与长度。 | `runtime/cinema.js:506`、`runtime/cinema.js:537` | `tests/cinema.browser.test.mjs:24` |
| 08.02 | 独立运动对象的运动模糊 | WL 声明 | `cinema.shutter` 和刚体槽自动跟踪 | 部分实现 | 运动矢量依赖稳定刚体槽，动态拓扑、蒙皮、云粒子及槽重用缺独立速度历史。需测试固定相机下不同对象反向运动。 | `src/cinema.mjs:36`、`runtime/cinema.js:506` | `tests/cinema.browser.test.mjs:24` |
| 08.03 | 高品质景深及光学散景 | WL 声明 | `cinema.focus/aperture`，另有动态 `grade` 焦点和模糊 | 待验证 | 有散焦圈与光圈采样，当前只检查开关改变图像。需测焦平面锐度、散景形状与前后景漏色。 | `runtime/cinema.js:532` | `tests/cinema.browser.test.mjs:24` |
| 08.04 | 镜头眩光、光晕及高亮扩散 | WL 声明 | `cinema.flare` 配合 `grade` 泛光 | 已实现 | 眩光、高亮扩散与既有泛光通道可组合，各参数有差分检查。 | `runtime/cinema.js:597` | `tests/cinema.browser.test.mjs:24`、`examples/cinema/main.wl` |
| 08.05 | 时间抗锯齿及高速运动下的闪烁抑制 | WL 声明 | `cinema.taa` | 待验证 | 有抖动、深度拒绝和邻域裁剪。需对固定运动序列做关开对比，量化闪烁和拖影，单帧差异无法证明抑制。 | `runtime/cinema.js:512` | `tests/cinema.browser.test.mjs:24` |
| 08.06 | HDR、曝光、色彩管理及动态范围控制 | WL 声明 | `cinema.exposure/saturation/contrast` 和 `grade` | 部分实现 | 已有内部高动态范围缓冲、曝光和输出映射。需补完整色域与传递曲线配置，以及原生 HDR 显示输出。 | `runtime/cinema.js:8`、`runtime/cinema.js:606` | `tests/cinema.browser.test.mjs:24` |
| 09.01 | 海量对象的高性能精确拾取 | 部分 WL | `inspect` 默认拾取，`std/mechanics` 提供射线几何。批量命中计算需 JS | 部分实现 | 百万粒子单点测试与小样本三角形拾取通过。尚无海量普通三维对象的统一精确拾取及复杂网格压力对照。 | `runtime/cloud.js:333`、`runtime/cloud.js:351` | `tests/cloud.browser.test.mjs:123`、`evidence/cloud-native.json` |
| 09.02 | 单颗粒子、数据点及动态实例的选择 | 部分 WL | `inspect` 可点击选中。要将结果传回源程序逻辑需 JS | 已实现 | 单颗粒子、业务数据点和云网格实例可按编号与代次选中。 | `runtime/cloud.js:655`、`runtime/world.js:92` | `tests/cloud.browser.test.mjs:38`、`tests/cloud.browser.test.mjs:123` |
| 09.03 | 框选、区域选择及条件批量选择 | 外部调用 | 需 JS `cloud.query` 构造筛选并读取结果 | 已实现 | 矩形、套索与条件组合支持截断报告，按投影中心筛选，套索 3–32 点。 | `runtime/cloud.js:754` | `tests/cloud.browser.test.mjs:38` |
| 09.04 | 复杂遮挡、透明对象和多层对象命中判断 | 部分 WL | 默认拾取做深度判断。自定义层过滤与穿透需 JS | 部分实现 | 支持深度拒绝、穿透和透明度阈值。场景遮挡仅读一个深度通道，需补多层透明物体及折射命中处理。 | `runtime/cloud.js:351` | `tests/cloud.browser.test.mjs:38` |
| 09.05 | 选中对象的持续跟踪、突出显示和空间标注 | WL 声明 | `universe.inspect` 自动高亮、跟踪和显示标签 | 已实现 | 高亮、跟踪、代次检查与 DOM 标注有同场景测试。 | `runtime/cloud.js:712`、`runtime/world.js:119` | `tests/cloud.browser.test.mjs:38` |
| 10.01 | CPU、GPU、内存、显存及帧耗时实时分析 | 外部调用 | 性能采样需 JS `world.metrics` | 部分实现 | 显存仅计算已知资源，GPU 计时不含独立计算提交。需明确采样覆盖与误差并拆分独立计算成本。 | `runtime/world.js:52`、`runtime/world.js:131` | `tests/bench-world-examples.mjs` |
| 10.02 | 多系统联合运行时的动态性能预算分配 | 部分 WL | `frame_ms`、`budgetMB` 和 `adaptive` 控制总预算。子系统分配逻辑位于宿主 | 部分实现 | 阶段份额按 CPU 提交估计，实际调节采用统一等级。需落实各系统独立预算执行与冲突处理。 | `runtime/world.js:2`、`runtime/world.js:131` | `tests/universe.test.mjs:63` |
| 10.03 | 高负载场景下的渐进式质量调整 | WL 声明 | `universe.adaptive` 显式开启 | 已实现 | 显式启用时按持续压力渐进调整，带滞回和恢复。固定画质性能对照禁用此项。 | `runtime/world.js:9` | `tests/universe.test.mjs:63` |
| 10.04 | 大规模动态世界的暂停、恢复及状态一致性 | 部分 WL | `universe.pauseKey` 可暂停和继续。完整状态存取需 JS | 部分实现 | 支持 CPU、存储、云和交互重放。快照未覆盖分区驻留、预算控制器或时间历史，需补大型联合场景恢复一致性。 | `runtime/world.js:147`、`runtime/cloud.js:797` | `tests/compute.browser.test.mjs:31`、`tests/cloud.browser.test.mjs:153` |
| 10.05 | 跨设备性能、视觉一致性及稳定性验证 | 外部验收 | Node 工具做外部对照。无需为此增加语言关键字 | 待验证 | 同机硬件与软件后端可比较，外部报告列表为空。需在第二台实体设备复验性能、画面与长时间运行。 | `tests/bench-world.mjs` | `evidence/world-adapters.json` |
