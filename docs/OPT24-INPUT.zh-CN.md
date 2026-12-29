# 输入属性与智能演示复用

## 语言变化

```wl
input trim:i32=0 with {label:"全频增益",min:-3,max:3,unit:" dB"}
input seconds=0.0 with {bind:"elapsed"}
presentation {
  chapters:[{id:"mix",title:"{values.trim.label}",nodes:[
    {id:"adjust",kind:"control",control:"trim"},
    {id:"reading",kind:"metric",path:"values.trim",label:"{values.trim.label}",unit:"{values.trim.unit}"}
  ]}]
}
```

- 编译器在输入端口上接受可选字面量属性。交互类型与初值沿用端口，约束、标签、单位和显式时钟进入原有 `presentation.controls`。保留显式控件、顺序、局部文案、缩小范围和自选步长。没有新增运行时组件。写了属性也不会创建可见控件。
- 一份属性能供多个节点和正文使用。可绑定的演示文本支持 `{values.trim.label}` 和 `{values.trim.unit}`，格式化的 WL 文本用 `{trim.label}` 和 `{trim.unit}`。编译器追踪它们的静态来源，不把标签或单位连成运行时数值依赖。单位参与原有命令匹配，只比较字符串，不推导量纲和换算。缺少标签或单位的显式引用会报错。
- 旧式 `presentation.controls` 继续可用。混用时同字段同值合并，`wl inspect file.wl --impact trim` 可列出来源。字段冲突给出两处位置。`wl refs file.wl --id trim` 查找内联属性与演示引用，`wl edit file.wl --id input.trim --field label --value '"整体补偿"' -o copy.wl` 只改输入属性。直接以控件 ID 为目标仍能改同名节点的本地标签。
- 限定 bool、i32、f32。无演示时也能声明输入属性与读取元数据，时钟绑定需要演示。禁止按名字猜测时间源。范围或可选项需要常量初值。按存储精度核验初值，保留交互所需十进制边界。显式按钮更改须满足约束，整数滑块与复选框检查可提交的离散值。没有证明浮点滑块的每个舍入结果都命中可选项。运行时仍逐次检查控制命令。底层宿主端口保留原来的类型检查和所有权。
- `@range`、`@choices`、`@keys`、`@reset` 仍用于作者可写的状态与输出。枚举标签与端口允许的实际数值具有不同含义。输入端口不会自动获得按键处理函数。

## 源码与语义对照

基于冻结清单中 49e2d12d 的作品逐份校验哈希，仅在内存中迁移同名输入的显式属性，保留其他局部控件和账本。候选编译器基于 f2af15c。22 件作品共 127 个输入，其中 42 个显式时钟和 70 组上下界。按 `o200k_base` 计，全文件合计 **68,064 → 67,768**，减少 296 个 Token，约 **0.435%**。没有把既有类型省略计入。仅把定义移到一起，全文收益有限。

还按 `@range` 加剩余属性的候选拼写估算了 63 组可表示区间，全文 68,024。16 组有边界无法精确表示为 f32。直接沿用状态的步进语义会多引入原先属于控件的配置。3 组 `choices` 是许可数值，不能替换成输出标签。该候选仅作词法估算，不提供另一套语法。

全部 22 份的演示对象结构、控件列表和章节逐项等价。控件与章节的序列化顺序一致。仅 3 份整个演示的 JSON 逐字节相同，其余的顶层 controls 属性写入顺序发生变化。8 件另作双份编译和回放，覆盖年报、电荷、图文、散热、字形、机械、振子和均衡器。8 件 WGSL 与 Wasm 标准节相同，完整 Wasm 仅 1 件相同，差异在自定义节。共核对 281 步、490 份状态快照与事件、143 个成功和 58 个拒绝的命令。命令各自核对耗时为非负有限值，耗时不参与语义等价。

## 后续修改

在《频段均衡实验》上手工编写功能对应的两组源码修改。按 `git diff --minimal --unified=0` 提取变更块，新增和删除 Token 都按整行计，包含行内未改文字。初次迁移单列，全文 591 → 587，新增 27、删除 31，2 处。每项后续修改都以对应的迁移前或迁移后源码为起点。末行以已增加读数的版本为起点。

| 修改 | 全文 Token | 新增行 Token | 删除行 Token | 变更块 |
| --- | ---: | ---: | ---: | ---: |
| 新增时钟和读数 | 631 → 625 | 64 → 38 | 24 → 0 | 3 → 2 |
| 新增参考电平、滑杆与差值 | 671 → 665 | 104 → 78 | 24 → 0 | 5 → 4 |
| 改标签和范围 | 590 → 586 | 23 → 26 | 24 → 27 | 1 → 1 |
| 同时改标签、范围和初值 | 590 → 586 | 30 → 26 | 31 → 27 | 2 → 1 |
| 改键位 | 591 → 587 | 31 → 31 | 31 → 31 | 1 → 1 |
| 增快捷键与提示 | 610 → 606 | 64 → 64 | 45 → 45 | 2 → 2 |
| 增加带标签和单位的读数 | 619 → 618 | 28 → 31 | 0 → 0 | 1 → 1 |
| 联动改标签与读数 | 617 → 617 | 50 → 26 | 52 → 27 | 2 → 1 |

两种写法逐项比较解析后的演示描述和 WGSL。每对另核对 32 步宿主与演示状态、32 步按键与 Wasm 状态哈希。既有单行 controls 造成新增字段时整行换写，原文件换行方式会影响差值。新增时钟的全文净增只从 40 降到 38。单改标签范围和首次增加引用读数各多写了 3 个 Token，后续联动改名才体现收益。该样本是配对改写，未开展独立盲测。实际模型读取、生成、工具与修复 Token、首稿通过率、修复轮次均未测。没有据此判断相对 Three.js 的节省或整帧性能。

## 浏览器核对

每件作品都在同一台机器的无头 Chrome 离线打开新旧发布页。视口为 1280×720、390×844，DPR 1。窄屏由浏览器模拟，未作第二台设备验收。

- 《频段均衡实验》对照组显式写出标签和单位，新写法从输入引用同一内容。每个尺寸核对初始、聚焦、原生右方向键调滑杆、用户输入、释放、上方向键调频段、切换章节、负值和书签恢复，共 18 对。控件边界、焦点、所有权、读数、图表和 PNG 的 SHA-256 一致。只保留摘要。
- 《热设计实验室》用原件及内存迁移版，以原生画质暂停在同一章节起点。依次使用方向键、Tab、End 和空格操作两个滑杆与两个复选框，最后恢复书签。20 对控件位置、焦点、输入、热学输出、标注放置状态和图表数据一致。另以散热片和热源两矩形的尺寸独立核对接触面积，贴合、抬升 1 mm、水平错位 45 mm 分别为 25、0、4.5 cm²。隔离时热流归零。本组未做截图差分。

## 复核

从仓库根目录运行，使用项目既有的 js-tiktoken 与 Chrome 环境。脚本默认不修改冻结材料，`--record` 只允许新建记录。

```sh
node --test tests/input-properties24.test.mjs
NODE_PATH=../qa/node_modules node tests/optimization-24h/language/input-properties.mjs --integrated
NODE_PATH=../qa/node_modules node tests/optimization-24h/language/input-edits.mjs
node tests/optimization-24h/language/input-browser.mjs
node tests/optimization-24h/language/input-navigation.mjs
```

详细记录见 [迁移与语义](../evidence/optimization-24h/language/input-properties.json)、[配对修改](../evidence/optimization-24h/language/input-edits.json)、[浏览器](../evidence/optimization-24h/language/input-browser.json)、[多控件与热学](../evidence/optimization-24h/language/input-navigation.json)。

### 合并复核

早期候选运行在 f2af15c 的编译器副本。合并时网络优化 a69a09c 已生效，《电荷接力》《形态与秩序》的标准 Wasm 节摘要因而与旧副本有差异。[两个已知差异](../evidence/optimization-24h/language/input-properties-integrated.json)分别保存整合前和整合后的摘要。`--integrated` 核对这两对摘要及其余所有原始记录。`--frozen` 严格核对旧副本，后续编译器版本不应预期通过旧产物校验。任一版本内的两种输入写法仍须编译出相同标准节。默认命令只比较当前两种写法并复核原件摘要。
