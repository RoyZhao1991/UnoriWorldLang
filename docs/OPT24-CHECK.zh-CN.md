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
