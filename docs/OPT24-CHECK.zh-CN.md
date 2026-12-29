# 局部修改与函数检查

## 在内存里改一小段

检查会话逐行接受 JSON。相同目标文件上的下一次修改从当前内存版本继续。以下命令对原件做一次参数调整，故意制造一次类型错误，再解除临时覆盖。原件不会被写回。

```sh
node wl.mjs check examples/orbit-domains/world/main.wl --session <<'END'
{}
{"replace":[["swing:f32=0.48","swing:f32=0.49"]]}
{"replace":[["swing:f32=0.49","swing:f32=true"]]}
{"text":null}
END
```

- 一条请求可含多个 `[原文, 新文]`。原文必须非空、在该文件中只出现一次。所有位置都相对本次请求之前的同一份正文，允许中文和换行。新文可以为空。没有正则表达式和特殊替换字符。
- 原文缺失、匹配多次、重叠、请求格式错误会拒绝整批修改。匹配成功后的语法或类型错误会留在内存，以便下一次针对诊断继续修复。
- 可选 `file` 指定相对入口文件目录的模块。完整的 `text` 和 `replace` 不能在同一条请求出现。保留 `{}` 重查、`text` 全文和 `text:null` 解除覆盖。
- 精确替换缩短了修改请求。真实 AI 上下文、模型输出、工具、修复及合计消耗均未测。

## 复用范围

在 `--session` 后加 `--semantic-cache` 可试用函数体复用。换成 `--explain` 可同时看到具体函数的判定。程序接口为 `createCheckSession(entry,{semantic:true})`。只持有上一次遍历中词法缓存范围内的合格函数，沿用文件数与字符数上限。默认保留原有词法缓存。

只复用作用域封闭的函数体。参数与返回类型限内建类型，引用限本地变量、常量字面量、构造转换和检查过的数学内建运算。来自当前核心库的数学调用边重新绑定。声明文件、位置、签名或源码变化，导入重排、同名绑定变化，均需重验。带诊断、状态或资源依赖、时间、默认参数、用户调用、重载运算、属性或生成的声明不在复用范围内。解析、导入、全程序效果、资源、求解与 WGSL 校验仍运行。此处只复用检查，不复用 Wasm 或 WGSL 产物。

`semantic.checked` 和 `semantic.reused` 只统计手写函数。原因有首次检查 cold、源码改变 edited、位置变化 moved、绑定变化 binding、签名或属性 signature、依赖项 dependencies、诊断 diagnostic、超出缓存范围 outside-cache。局部改动可能同时改变后续声明的位置。

## 证据和取舍

[75 个入口](../evidence/optimization-24h/compiler/sessions.json)逐一做初查、原样重查、追加含类型错误的函数、修复和撤销。375 次与无缓存检查对比，完整诊断、源位置及文件列表一致。原样重查 12,150 个手写函数中复用 1,823 个，含重复导入的标准库函数。另测配置模块、导入重排、错误恢复、自动微分、外部状态及资产变化。新增错误函数的负载只用于验证正确性。

同机 Node.js 会话交替使用词法缓存与函数缓存，重复局部改动与撤销，每轮变换先后次序。前 8 次为预热。短测每个作品 48 对，[原始记录](../evidence/optimization-24h/compiler/closed-time.json)与[长测每个作品 240 对](../evidence/optimization-24h/compiler/closed-long.json)分开。下表为长测毫秒。配对倍率取每对时间比的中位数。

| 作品目录 | 词法中位 | 加函数复用中位 | 配对倍率 | 较快次数 |
|---|---:|---:|---:|---:|
| orbit-domains/world | 3.787 | 3.908 | 0.983 | 118/240 |
| form-order | 8.786 | 8.949 | 0.976 | 110/240 |
| signal-gain | 1.069 | 1.099 | 0.994 | 107/240 |
| heat-contact | 4.183 | 4.641 | 0.949 | 115/240 |
| equation-field | 3.050 | 3.041 | 1.012 | 126/240 |

未观察到稳定的净收益。首轮实现只跳过少量类型检查，仍需解析函数体、重建作用域和筛选可复用依赖。保留显式开关，后续需测量更早阶段能否安全跳过重建。以上时间只覆盖本机增量检查。

```sh
node --test tests/check-session.test.mjs tests/semantic-session24.test.mjs
node tests/optimization-24h/compiler/sessions.mjs
node tests/optimization-24h/compiler/edit-time.mjs /tmp/wl-session-new.json 120
```

### 第二轮 · 在解析函数体前尝试复用

仅在显式函数缓存或解释模式中启用。遇到同一个文件、同一位置、完整原文和令牌边界相同且上次已证明封闭的函数时，先沿用已检查的块。签名和当前作用域仍重新确定。若后方的声明改变了名称解析，解析器回到新令牌流对应的花括号，重建函数体，再按原流程检查。缓存不跨轮保留解析游标。报告中 skippedBlocks 是初步跳过数量，reparsed 是后来失效而重建的数量，reused 才是确认复用的数量。

当前顶层非浏览器 1186 项通过。75 个入口中跨五种编辑状态的 375 对检查与全新会话的诊断、源位置及文件相同，也与第一轮冻结记录一致。增补的坏语法和后置声明遮蔽反例保留在 [semantic-session24](../tests/semantic-session24.test.mjs)。

[同次交替计时](../evidence/optimization-24h/compiler/early-long.json)于 2026-12-29 02:56:30 UTC 单独执行。每个作品 240 对，单位毫秒，顺序与首轮相同。仅在本轮内相除。

| 入口 | 词法缓存中位 | 提前复用中位 | 配对倍率中位 | 提前复用较快 |
|---|---:|---:|---:|---:|
| orbit-domains/world | 2.996 | 3.021 | 0.987 | 116/240 |
| form-order | 8.156 | 7.954 | 1.041 | 141/240 |
| signal-gain | 1.232 | 1.233 | 1.011 | 132/240 |
| heat-contact | 5.711 | 5.975 | 0.923 | 108/240 |
| equation-field | 2.694 | 2.874 | 0.969 | 111/240 |

对原有语义缓存的提前复用只在部分程序上获得收益。没有开启默认设置。后续重点调查一轮编译内的重复检查、特定阶段的失效传播及代码生成成本。计时使用与首轮相同的 edit-time.mjs 脚本，第二个参数为 120。

## 预览里只替换字体文件

`wl run` 先前只比较读取过的文本。引用不变、字体字节变了，旧编译结果仍可命中。[同路径换字库](../evidence/optimization-24h/compiler/assets.json)固定了同一份源码与两份 Unori Sans 02 字库的摘要。按 B、B、C、C、删除、C、B 请求七次。49e2d12 全部返回 B，包括文件删除时。现在每次请求逐字节比较上一次成功构建的纹理、字体、图像及媒体，删除时返回包含文件名的编译诊断，恢复同一份内容后可以安全复用。临时目录在测试结束时移除。

```sh
node tests/optimization-24h/compiler/asset-versions.mjs
node --test tests/asset-snapshots24.test.mjs
```

预览保留一份上次构建的原始字节，请求时需要重新读文件。这是以增量预览内存和 I/O 换取正确性。单次编译内按解析后的路径共用已验证的内嵌数据，检查会话的下一条请求重新读取。浏览器须请求新构建，已打开的页面不会自动换字体。运行中的章节换字重建与这个编译缓存分开计时。

## 只取与改动相关的源码

在认识目标名称或位置后，先向检查会话查询。例中入口同样有一个名叫 `height` 的输出，查询采用导入别名以区分函数。下列命令在内存中公开一个默认参数，读取修改后的定义，最后恢复原件。

```sh
node wl.mjs check examples/gauge/main.wl --session --semantic-cache <<'END'
{"context":"dial.height"}
{"file":"dial.wl","replace":[["height(t:f32)","height(t:f32,amplitude:f32=0.52)"],["0.52*sin","amplitude*sin"]]}
{"context":{"at":["dial.wl",2,8]}}
{"file":"dial.wl","text":null}
END
```

单次使用可以执行 `node wl.mjs check examples/press/main.wl --context '{"at":["main.wl",31,5]}'`。位置从一开始，列按 UTF-16 码元计。选择器还可以是声明名、多个名字或当前诊断序号。位置命中声明、引用、外层容器时分别报告 `definition`、`reference`、`enclosing`。同一模块被配置多次时，同一坐标可能指向多个实例，使用实例限定名。源码有错时给出本次诊断、注释和相关位置，避免拿上次编译成功的绑定修改当前文本。

检查器按解析后的绑定身份追踪读写、调用、守卫条件、可见结果和模块选项的转发位置。按需生成索引，使用检查会话现有的函数缓存。查询仍做一次前端检查。需要逐级追索跨函数影响时使用[传递依赖](OPT24-DEPENDENCIES.zh-CN.md)。同一函数内的定律假设是核验提示，不能据此断定特定变量会改变求解结果。

每页按完整源码片段返回，默认预算为 2600 个 UTF-16 码元，包括序列化元数据。下一页沿用相同查询与源码版本，将 `next` 作为 `offset`。单条过长时给出 `required`，有余量时附函数签名。加大预算可从原偏移重读。出现 `repeated` 时需另找唯一的上下文。回复可以包含路径、注释和原文，限本地核对，转发前应检查内容。具体字段见[语言说明](LANGUAGE.md#read-only-edit-context)。

### 检查范围与成本

[8 组查询](../tests/optimization-24h/language/context.mjs)使用 `o200k_base` 重算[记录](../evidence/optimization-24h/language/context.json)。设计者读过程序并知道第一处查询的位置或名称。基线计作者文件，查询组计请求与返回的完整 JSON。两边都不含系统指令、发现入口的探索成本或真实模型账单。

| 题组 | 完整作者文件 | 查询往返 | 减少 |
| --- | ---: | ---: | ---: |
| 仪表、接触、电量读数、纹理选择、振子、材质、印刷定位、折射共八题 | 18,035 | 4,358 | 75.84% |
| 只计能直接编辑的五题 | 10,389 | 2,607 | 74.91% |

五题从答复中找到九段修改原文，另付编辑请求 561 Token 与检查回复 538 Token。分别核对独立冷检查诊断、无编译错误和撤销后的查询摘要。其余三题还需作者选定接触覆盖关系、复核非绑定提示或确认掠射边界。此组未计盲测成功率、画面等价或相对 Three.js 的开发成本。

另用[所有示例](../tests/optimization-24h/compiler/context-coverage.mjs)交替查询。76 份入口各取一处声明或无匹配对照，75 份定位成功，1 份没有指定种类的声明。检查 936 段返回原文及坐标，独立冷查询与复用检查结果一致。

```sh
node --test tests/edit-context24.test.mjs tests/semantic-session24.test.mjs
node tests/optimization-24h/compiler/context-coverage.mjs
node tests/optimization-24h/language/context.mjs
```
