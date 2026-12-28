# 反射计数的精确修复

当模型把 `raySunPaths:9` 写成 `raySunPaths:9.0` 或 `raySunPaths:90e-1` 时，类型检查仍报 `E0260`。`wl fix` 只把能证明与原十进制数严格相等的计数写成整数字面量。它保留现有的显式预算和依赖要求。合法程序的检查与编译方式不变。

## 操作

```sh
node wl.mjs check main.wl --json
node wl.mjs fix main.wl
node wl.mjs fix main.wl -o checked.wl
node wl.mjs verify checked.wl --json
```

`check` 的错误范围是源文件中的实际值，行列从 1 开始，结束位置不包含在内。对可精确表示的数字，`suggestion` 提供 `kind` 为 `exact-count`、`original` 为原拼写、`replacement` 为相同数值的整数字符串。单个建议只证明该字面量可以按原值表示，其他字段仍可能冲突。若 `raySunPaths` 只分配了一层界面，`notes` 还会指向 `reflectionLayers:1` 中的 `1`。穿过封闭介质需要进入和离开两次交界。

`fix` 的正常检查结果采用 JSON。它只处理入口源码，对每处替换先核实文件、范围及原文。整组候选必须通过 `wl check` 的类型、效果和着色器链接检查。有其他错误时不写入部分修改。命令不执行 GPU 程序，也不代替优化证明。

| status | 结果 |
|---|---|
| `clean` | 检查已通过，不创建文件 |
| `preview` | 默认行为。修复后的源码已通过检查，`count` 为候选数量，原文件保持不变 |
| `written` | `-o` 指定的同目录新 `.wl` 文件已创建，按新路径检查相对导入。已有文件不会被覆盖 |
| `manual` | 仍需决定意图或调整预算。退出码 1，不创建文件 |

`diagnostics` 对应原文件。尝试整组复检后，`recheck` 给出候选文件的诊断。列号可能已随前面的修改偏移。参数无效、输入字节无法按 UTF-8 还原或输出已存在时，命令通过标准错误流报告并以非零退出码结束。

## 适用范围

对应 `cinema` 的八个计数选项，包括 `reflectionBounces`、`reflectionLayers`、`reflectionBranches`、`rayMediumDepth`、`rayOriginSolids`、`rayScatterSteps`、`raySunPaths` 和 `rayRoughSamples`。范围由各字段的现有规则提供。

比较十进制有效数字及小数点位置，避免先转换到浮点数再取整。例如 `2.0000000000000001` 在 JavaScript 中可能读作 2，但源码中含有非零尾数，修复器拒绝替换。带单位的 `2000ms`、字符串 `"2"`、超范围值、遗漏的预算、显式关闭的依赖、需要改动导入模块或推断分量广播的表达式同样留给作者决定。

## 复测

```sh
node --test tests/count-repair.test.mjs
```

测试在临时目录对三份现有源码注入十进制拼写错误。每份都在一次修复调用内恢复逐字节相同的源程序。相同入口路径下，恢复后的源码与干净对照均通过优化证明，独立发布网页 SHA-256 一致。测试同时覆盖 CRLF、中文及非 BMP 字符、相对导入、依赖反例和已有文件保护。

| 程序 | 注入计数错误 | 修复调用 | 发布页摘要相同 |
|---|---:|---:|---|
| [《螺光》](../examples/focusing/main.wl) | 2 | 1 | 是 |
| [三路汇聚](../acceptance/07/mirror-fold.wl) | 3 | 1 | 是 |
| [镜中体积光束](../acceptance/07/mirror-scatter.wl) | 3 | 1 | 是 |

[源码量化](../evidence/pick/count-cost.json)使用 js-tiktoken 1.0.21 的 `o200k_base`。三份输入分别为 115、58、60 行，修复前后行数相同。整份源码的 Token 数依次从 1993、931、998 变为 1989、925、992。净减 16 个 Token 全部来自八处多写的 `.0`。主要收益是无需再请模型猜测或修改等价整数，未测量模型会话 Token。用 `node evidence/pick/count-cost.mjs ../qa/node_modules/js-tiktoken` 可复测，分词器只在测量时使用。

这是受控错误注入。三份源文件共八处修改，不能用它估算真实模型的错误频率、首次生成成功率或总推理成本。
