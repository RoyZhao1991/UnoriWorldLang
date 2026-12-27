# UnoriWorldLang 交互演示研发交付与验收

2026 年 12 月 27 日　｜　任务书 v1.0 的 01—19 章　｜　演示协议 1

**先看北京数据集团，再试年报。** 北京作品展示了普通 WorldLang 源码如何控制三维场景、说明文字和时间。年报则适合验证系统能否在讲解中改假设、重算、对比，并恢复原案。

本轮交付覆盖任务书 19 章和 D01—D13。第 07—14 章的 34 个小节拆为 306 条功能和 28 个专项，逐项给出了实现、测试、证据与边界。各条在所列样本或评估范围内通过。**仍待外部环境核验的项目**包括跨操作系统实体设备、物理显示延迟、实际显存峰值和生产沧循联调。专项通过不代表获得全设备或生产环境认证。

## 1　打开作品

- 直接用启用硬件加速、支持 WebGPU 的桌面 Chrome 打开《北京数据集团介绍_交互演示.html》。单文件约 693 KiB，无需安装、账号或开发服务器。作品可断网首开，主动点击末章资料才会访问外部网站。受限的内嵌预览器可能禁用 JavaScript 或 WebGPU，另附约 53 秒的静音 MP4 操作实录。
- 在开篇拖动城市旋转、滚轮缩放。点击“开始讲解”进入第二章，自动讲解约 94 秒，最后停在资料页。讲解由画面和文字推进，无配音。底栏可翻章、暂停和选章。页面焦点下方向键翻章、空格切换播放、F 全屏。焦点在滑块上时，方向键调数值，按底栏右箭头继续。
- 第 3 屏切换三项业务，第 4 屏拖动滑块拆分算力模型，第 5 屏分组查看互联节点，第 6 屏按取样、评测、决策操作。点选业务、节点或流程会暂停自动播放。第 8 屏可以返回开篇。
- 《UnoriWorldLang_演示作品集.zip》含 6 份验收作品、北京作品及 7 份补充样例。年报和双车实验可直接用二维浏览器路径查看。源码包的根目录是 UnoriWorldLang，以下文件路径均相对这个目录。每个作品的源码入口为对应目录的 main.wl，成品为 index.html。

### 北京作品的数据与模型

将需求中的“背景数据集团”理解为**北京数据集团有限公司**。示范采用截至 2026 年 9 月的三份披露，按各自披露日展示。概念城市、光点、计算模块与网络布局为程序化示意，不能据此判断机房、网络拓扑、地理位置或实时业务量。第 6 屏的风控模型演练是说明性假设。本作品供查看引擎效果，未经集团审定。

|信息|查核依据|
|---|---|
|2025 年 7 月成立、承担的两类授权|[北京市政府，2026 年 3 月 30 日](https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202603/t20260330_4569752.html)|
|组建时整合 11 家企业，区域北京节点与 4 个省级、19 个城市和 5 个企业节点互联，样例数据验证模式|[北京国资公司，2026 年 4 月 23 日](https://www.bsam.com.cn/newsInfo_5b307453bf064983bee5f4e338f6ba2e.html)|
|2025 年 9 月揭牌、注册资本 60 亿元、5000P 公共智能算力集群、99.95% 系统可用率、创新中心 610 项成果|[北京市政府转载周年披露，2026 年 9 月 14 日](https://www.beijing.gov.cn/fuwu/lqfw/gggs/202609/t20260914_4863195.html)|

改文案和节奏查看 examples/beijing/story.json，改交互、镜头和端口查看 main.wl，改城市与光点查看 city.wl，改算力、互联及验证模型查看 systems.wl。省级、城市和企业节点数量由 main.wl 的三个只读输入同时驱动数字与模型。作品依赖 examples/shared/studio.wl。视频由发布版实际操作录制，播放 HTML 时不依赖视频或图片序列。

## 2　验收结果

|检查|本轮记录|证据位置|
|---|---|---|
|最终引擎|3991677eeba23dd62d21db41fdd1d70fe29be156。无头 319/319，浏览器 93/93，无跳过，另测资产 5/5。|evidence/story/final-node.tap、final-browser.tap、final-assets.tap|
|离线联合巡检|V01—V06 共 29 章，断网首开、逐章跳转，无脚本错误或章节滚动溢出。年报、街区、现场互动各 60 次建分支、切末章、还原，均返回首章且只剩主分支。|evidence/story/build.json、tour.json、frames/|
|干净重建|0975d2f 的 Git 源码快照另加转换后骨架。无根目录依赖安装，14 份重新通过发布构建、优化验证和浏览器预检，SHA-256 逐一匹配。另做核心、许可、骨架、拖动与扩展抽测 34/34，和全量用例有重叠。|evidence/story/clean-build.json、clean.tap|
|北京演示|1920 × 1080、1280 × 720、390 × 844（DPR 2）共 24 个章节视图，未观察到越界或裁切。实测点击、滑块、旋转、重置。另一次从交付 HTML 直接开始，8 个自动提示按序触发，94.071 秒后停在来源页。|evidence/story/beijing.json、beijing-auto.json、beijing-tour.json、beijing-build.json|
|经营计算|12 组替换数据、2 个起点，456 个合计字段与独立整数计算一致。错误批次拒收。大计数 100000001 往返未丢低位。|evidence/story/finance.md、finance.json|
|交互优先级|用户拖住转速滑块时，授权 AI 的写入和接管均收到 CONFLICT，转速保持 24 rpm。松手后可授权接管并改为 54 rpm。|tests/priority.browser.test.mjs、evidence/story/priority.tap|
|AI 创作|两组旧版固定题首轮达标 8/10，两组终验候选 10/10。首轮代码均值 294 和 155.7 Token。两个未见主题一题首轮完成，另一题修复两轮，最终 2/2。|docs/story/EVALUATION.md、evidence/story/ai/|
|AI 现场介入|首份独立计划 5/7，修正后 7/7。另一会话逐句规划 7/7，正式版对该计划重放 7/7。最后一轮不计为新意图识别。|docs/story/CONTROL-AUDIT.md、evidence/story/host-*.json|
|兼容性与字体|旧作同输入截图 70 对逐像素一致。排版页在同一台 Mac 的 Chrome 与 WebKit、3 种视口及 2 档缩放中复查，12 组所测字宽、断行一致，无裁切。|evidence/story/legacy.json、fonts-before.json、fonts.json|
|播放与尾部延迟|M4、16 GiB、Chrome 159、1280 × 720 原生画质。六作和北京作品平均约 60 次帧回调/秒。年报按下到首次采得新利润像素，60 次 P95 34.305 ms，2 次超过 50 ms，最长 234.622 ms。采样丢帧与真实绘制停顿尚不能区分。|docs/story/PERFORMANCE.md、PAINT.md|
|资源|年报分支与恢复 1200 轮，末三次回收后堆约 3.7 MiB。50 轮起抽样均为 268 个 DOM 节点和 42 个监听器。独立组件切换 10 次后只留当前和上版，回退清理后为零。|evidence/story/stability.json、l3.tap，docs/story/FINAL-REVIEW.md|

### 六份验收作品的现场脚本

|编号与目录|建议操作|应看到的结果|
|---|---|---|
|V01　examples/launch|播放七章，T 换字，第二章拖动文字，进入镜头章旋转、用 C 变材质，柱图按 1 至 3 和加减键。|星尘、汉字、光圈、镜头、拆解、数据柱和重聚连续推进。松开文字后有惯性。|
|V02　examples/annual|第 2 章点东区、东区 A、全公司。第 3 章成本调至 20%，第 4 章从年初重算。第 5 章创建对照，改 10%，再还原。|利润依次 350、200、500 万元。只涨下半年得到 380，全年涨得到 300。改 10% 后并列 500 和 400，原方案不变。|
|V03　examples/mechanism|拖动遮在齿轮前的端盖，双击取件，E 展开，P 停电机，R 清除局部调整。|按深度命中前件，拖动受轴线约束，标注跟随。归还后齿轮和镜头状态可恢复。|
|V04　examples/oscillator|播放双车，按 1、2、3 调节 B 组阻尼，暂停并拖动曲线读数，按 R 还原。|A 组保持临界状态，B 组出现欠阻尼、临界或过阻尼响应。公式、单位和误差见 docs/OSCILLATOR.md。|
|V05　examples/district|从湾岸进入室内，N 调日夜，L 调层数，H 调层高，B 换遮阳，M 换材质，T 看标注，R 恢复。|楼体、光照、遮挡、展品外观随输入变化。约束和近似条件见 docs/DISTRICT.md。|
|V06　examples/live|改镜头、打开前盖，取出主动轮。切到预算，创建对照并返回。再运行第 4 节的宿主命令。|离线可直接操作。接入测试宿主才执行七句计划，生成原作品未定义的三节点关系图。|

补充作品包括候鸟环志站 bird、印坊排期 press、潮汐排版 typebook、齿轮标注 callout、通用粒子 effects、图表驱动电力负荷 linked 和资产导入 imported。

## 3　按任务书查实现

编号对应 docs/story/BRIEF.md。详细追踪见 docs/story/TRACE.md，每行都有需求、阶段、决策、实现、测试、证据、状态和验证边界。早期“待确认”版作为原始依据留档，实际执行记录见 docs/story/STATUS.md。

|章|交付范围|核对入口|
|---|---|---|
|01|M0—M7、原工作区隔离、缺口与依赖、提交和恢复|docs/story/STATUS.md|
|02|F01 对象、时间、控制权、轨道、快照和变更通知|runtime/ports.js、runtime/story.js、tests/control.test.mjs|
|03|F02 声明、检索、编辑、行为契约及故意破坏暂停逻辑的反例|docs/story/API.md、evidence/story/negative.json|
|04|F03 十进制、单位、公式依赖、批量校验、断线及版本|docs/LEDGER.md、tests/ledger.test.mjs|
|05|预算、下钻、即时改变、重新推演、平行对照、换数复算|evidence/story/finance.md、toolkits/ledger/reference.mjs|
|06|B1—B5、用户与 AI 争写、恢复与三维拆解|tests/story.browser.test.mjs、tests/mechanism.browser.test.mjs|
|07|P0-01，46 条功能、5 个专项，排版、字体和立体文字|docs/TYPOGRAPHY.md、docs/story/INTERACTION-AUDIT.md|
|08|P0-02，33 条、4 个专项，实体、层级装配与导入|docs/ASSETS.md、docs/MECHANISM.md|
|09|P0-03，37 条、5 个专项，光照、材质和物性|docs/LIGHTING.md、docs/DISTRICT.md|
|10|P0-04，32 条、1 个专项，粒子、目标匹配、形态变换|docs/MORPH.md、docs/story/SPACE-AUDIT.md|
|11|P0-05，32 条、4 个专项，输入、命中与运动|tests/priority.browser.test.mjs、tests/continuity.browser.test.mjs|
|12|P0-06，41 条、1 个专项，20 类图表、计算与联动|docs/CHARTS.md、examples/chartbook/samples.json|
|13|P0-07，43 条、1 个专项，时钟、等待、分支、媒体和字幕|docs/MEDIA.md、tests/continuity.browser.test.mjs|
|14|P0-08，42 条、7 个专项，查询、授权、计划与动态编译|docs/story/HOST.md、docs/story/CONTROL-AUDIT.md|
|15|AI 对照、保留题与旧作兼容|docs/story/EVALUATION.md、tests/story/ai/|
|16|离线封装、质量与运行对比、交互延迟、依赖|docs/story/PERFORMANCE.md、PAINT.md、DEPENDENCIES.md|
|17|协议、组件校验、回退、独立复审及修复|runtime/extension.js、tests/extension.browser.test.mjs、docs/story/FINAL-REVIEW.md|
|18|同一引擎重建六类作品、两个保留题及补充示范|examples/、tests/story/build.mjs、evidence/story/clean-build.json|
|19|源码、可分发成品、说明及证据|本文件第 4、5 节及源码包根目录 VERSION.txt|

## 4　复现

原仓库本地分支为 feature/worldlang-presentation-v1，原工作目录仍在原分支，未合并或推送。基线 178fb66 保存了当时可见的水面、流体等工作。最终引擎 3991677，联合成品与评测 e40bb58，北京作品 0975d2f。分发提交的完整编号见源码包 VERSION.txt。

需要 Node 22+。浏览器预检和浏览器测试需本机 Chrome，可通过 CHROME 指定可执行文件。以下命令在解压后的源码根目录执行。第一组不覆盖现有北京作品。第二组将重建示例目录中的 HTML，请在副本里执行。

~~~sh
node wl.mjs check examples/beijing/main.wl --json
node wl.mjs web examples/beijing/main.wl --release --verify --gpu-check -o beijing.html
node tests/story/beijing.mjs beijing.html ../beijing-views
node tests/story/beijing-auto.mjs beijing.html
node wl.mjs contract examples/annual/main.wl
node toolkits/host/replay.mjs examples/live/index.html ../replay-images toolkits/host/timed-plan.json
~~~

~~~sh
node tests/story/build.mjs launch annual mechanism oscillator district live imported effects linked typebook callout bird press beijing
node --test --test-concurrency=4 "tests/!(*.browser).test.mjs"
node --test --test-concurrency=2 "tests/*.browser.test.mjs"
node tests/story/tour.mjs
node tests/story/stability.mjs beijing
node tests/story/paint.mjs
~~~

仅重做资产转换检查时，先执行 `npm ci --prefix toolkits/assets --ignore-scripts`，再运行 `node --test toolkits/assets/checks.mjs`。字体跨引擎探测另需 macOS、Xcode 命令行工具，运行 `node tests/story/font-probe.mjs examples/typebook/index.html`。AI 历史对照需本地 Git 历史和分词器，旧作对照需另有原始私有文件。源码包不含私有旧作或 Git 对象库。转换后骨架与原许可已随源码包附上。

## 5　D01—D13 交付索引

|交付|源码包内位置与验证方法|
|---|---|
|D01　完整源码|wl.mjs、src、lib、runtime、verify、toolkits，版本见 VERSION.txt，按上节重建。|
|D02　需求状态|docs/story/TRACE.md、STATUS.md、BRIEF.md，按编号查验收样本和未验边界。|
|D03　语言参考|docs/LANGUAGE.md、IR.md、TARGETS.md 及 docs/story/API.md，配合 check、inspect、verify、contract。|
|D04　标准库及 API|docs 中的排版、图表、账本、媒体、空间与材质文档，结合 node wl.mjs catalog 演示 --json。|
|D05　AI 指南|docs/AI-GUIDE.md、docs/story/API.md，参照 tests/story/ai/tasks.md 做局部编辑。|
|D06　创作 Skill|.agents/skills/worldlang-story/SKILL.md 和 agents/openai.yaml，见两个保留题的答卷与修正日志。|
|D07　宿主接口|docs/story/HOST.md、toolkits/host，按第 4 节回放 V06。|
|D08　作品|examples 下六个目录及数据和共享资产，另有北京等八个样例。|
|D09　自动化回归|tests、evidence/story，包含 TAP、命令、反例、典型帧和独立复算。|
|D10　性能与效率|docs/story/PERFORMANCE.md、PAINT.md、EVALUATION.md，区分实测、代理与估计。|
|D11　依赖和许可|docs/story/DEPENDENCIES.md、notices/TOOLS.txt、LICENSE、NOTICE 及各项素材声明。|
|D12　架构复审|docs/story/REVIEW.md、FINAL-REVIEW.md，第一轮七个反例和终验三个新增问题均有修正及复验记录。|
|D13　限制与后续|下节列出生产接入、设备、迁移、内容和评测约束。|

## 6　适用边界和后续顺序

1. **生产接入。** 测试宿主执行独立 AI 会话生成的计划。离线 HTML 不包含语言模型、语音识别或账号鉴别。需要实接沧循时，先验证授权来源与跨进程消息边界，再用未见指令逐句记录推理、网络、执行和显示时间。
2. **设备与延迟。** 桌面仿真窄屏不等于手机实机。应在 Windows、Android、iOS 复核字体、触控、内存与设备降级，并针对长尾延迟做外部测量。GPU 统计是逻辑分配估计。浏览器内的媒体测试核对游标与恢复，未测音箱链路。
3. **L3 范围。** 当前支持无外部资源的自含矢量 Wasm 组件、公开状态投影和一个回退版本。未承诺任意私有内存、网格、纹理或旧代码的热迁移。扩大范围前需定义资源寿命和映射规则。
4. **创作与数据。** 时间点回测和小样本只能说明本组任务。没有完整模型内部消耗。候鸟、印坊两作部分表格和账本各存一份相同数据，编辑时需同步，后续宜改为单一数据源。外部导入支持范围见 docs/ASSETS.md，包括 SVG 轮廓栅格化、动画通道与压缩格式限制。实际业务数据另需核对授权和口径。
