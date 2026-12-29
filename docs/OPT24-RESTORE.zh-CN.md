# 按声明初值恢复指定状态

## 可用语义

```wl
output frame=0
state elapsed=0.0
state live=true
state resets=0
on tick(dt){if live{elapsed+=dt;frame+=1}}
on key "KeyR" down {
  resets+=1
  restore elapsed,live
  frame= -1
}
```

`restore` 后直接列出本模块中可写的完整状态或输出名。上例恢复 elapsed 和 live，保留计数器更新，随后显式把 frame 置为 -1。需要连带清理池、调用函数、改变未列出的状态或采用另一初值时，作者继续写出这些操作。

- 按书写顺序生成普通赋值。复用声明处经类型检查并绑定符号的初值，支持编译器已能验证的有限标量常量、颜色和常量向量构造，也支持配置模块中的常量。调用位置的同名局部量不会重新解释初值。恢复的是声明值，初始化后 `on start` 的覆盖不会被重放。
- 一个列表中不能重复目标。局部变量、只读输入、uniform、其他模块、数组、结构体、分量和普通函数调用初值不在本次支持范围。保留常规写权限、阶段效果和 `@on_change` 写入独占检查。显式 `@keys` 和 `@reset` 仍独立生效。复位操作本身不合成按键，不触发新的按键回调。
- 仅在语句起点的 `restore` 后紧跟标识符时识别新语法。保留既有 `restore(...)` 用户函数、变量、字段及 `checkpoint when ... restore when ...`。语句不加载书签、不清除其他历史、不回退时钟。演示层的保存与撤销仍可独立恢复整个书签。
- 每个目标保留自己的源码位置。用 `wl inspect file.wl --impact x` 复核写入位置、`restores` 中的具体行列及声明初值位置，重名时用 `main.x`。依赖分析沿着原有条件、调用和事件传播，没有从该目标的旧值到新值的伪依赖。没有新增运行时调用、调试协议或任意一步倒放功能。

## 冻结样本迁移

依照 49e2d12d 的样本清单与文件摘要，在内存筛出同文件中无嵌套的按下处理器。其中至少两条直接赋值的目标名和去空白后的初值写法相同。替换仅合并连续赋值，其他语句及其顺序保留。再用已解析符号验证两侧确实写入同一声明。没有修改作品原件，也不会因为键叫 R 或 0 就自动判断作者意图。当前写回值恰好等于初值，不足以证明作者希望它永远跟随初值。

| 对象 | 处理器 | 写入目标 | 原 Token | 采用 restore | 节省 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 全部操作均可恢复初值 | 23 | 133 | 912 | 505 | 407 |
| 含其他赋值或调用 | 5 | 30 | 224 | 145 | 79 |
| 完整按键处理器 | 28 | 163 | 1,136 | 650 | 486 |
| 27 个完整源文件 | 28 | 163 | 97,687 | 97,201 | 486 |

这 28 个候选处理器、163 个目标均已通过编译及下述回放。按 o200k_base 分别计量每个处理器（含事件头、括号、其余语句）及每个完整文件。处理器部分省 **42.78%**，全文省约 **0.50%**。不同作品存在共享实现和近似版本。没有把候选可用率外推到所有按键事件。此次没有测独立盲改、真实模型读取与修复成本、跨引擎耗时或帧率。

| 文件与行 | 按键 | 范围 | 目标数 | 处理器 Token | 节省 |
| --- | --- | --- | ---: | ---: | ---: |
| [breakwater-intent](../examples/breakwater-intent/main.wl#L40) | KeyR | 混合 | 8 | 43 → 31 | 12 |
| [breakwater](../examples/breakwater/main.wl#L40) | KeyR | 混合 | 8 | 43 → 31 | 12 |
| [callout](../examples/callout/main.wl#L34) | KeyR | 整块 | 2 | 20 → 13 | 7 |
| [cinema](../examples/cinema/main.wl#L61) | KeyR | 整块 | 4 | 29 → 17 | 12 |
| [district](../examples/district/main.wl#L274) | KeyR | 整块 | 9 | 62 → 34 | 28 |
| [equation-field](../examples/equation-field/main.wl#L87) | KeyR | 混合 | 5 | 54 → 27 | 27 |
| [filament](../examples/filament/main.wl#L34) | KeyR | 整块 | 5 | 37 → 20 | 17 |
| [flux](../examples/flux/main.wl#L84) | KeyR | 整块 | 3 | 26 → 15 | 11 |
| [fold-inverse](../examples/fold-inverse/main.wl#L27) | KeyR | 整块 | 2 | 14 → 13 | 1 |
| [gyre](../examples/gyre/main.wl#L44) | KeyR | 整块 | 6 | 39 → 21 | 18 |
| [inlet](../examples/inlet/main.wl#L201) | Digit1 | 整块 | 4 | 44 → 17 | 27 |
| [lantern](../examples/lantern/main.wl#L28) | KeyR | 整块 | 7 | 38 → 26 | 12 |
| [lattice](../examples/lattice/main.wl#L33) | KeyR | 整块 | 11 | 60 → 38 | 22 |
| [launch](../examples/launch/main.wl#L91) | Digit0 | 整块 | 4 | 36 → 18 | 18 |
| [lucid](../examples/lucid/main.wl#L37) | KeyR | 整块 | 8 | 56 → 25 | 31 |
| [matter/src/inlet](../examples/matter/src/inlet/main.wl#L281) | Digit1 | 整块 | 4 | 44 → 17 | 27 |
| [mechanism](../examples/mechanism/main.wl#L182) | KeyR | 整块 | 11 | 64 → 36 | 28 |
| [motes](../examples/motes/main.wl#L32) | KeyR | 整块 | 9 | 45 → 30 | 15 |
| [motion](../examples/motion/main.wl#L28) | Digit1 | 整块 | 2 | 15 → 13 | 2 |
| [motion](../examples/motion/main.wl#L32) | KeyB | 混合 | 2 | 30 → 25 | 5 |
| [orbit-edit/world](../examples/orbit-edit/world/main.wl#L47) | Digit0 | 整块 | 2 | 20 → 14 | 6 |
| [orbits](../examples/orbits/main.wl#L49) | KeyR | 整块 | 8 | 43 → 27 | 16 |
| [periscope](../examples/periscope/main.wl#L26) | KeyR | 整块 | 7 | 41 → 23 | 18 |
| [silkfall](../examples/silkfall/main.wl#L28) | KeyR | 混合 | 7 | 54 → 31 | 23 |
| [solstice](../examples/solstice/main.wl#L23) | KeyR | 整块 | 7 | 41 → 23 | 18 |
| [syzygy](../examples/syzygy/main.wl#L40) | KeyR | 整块 | 9 | 61 → 29 | 32 |
| [veil](../examples/veil/main.wl#L45) | KeyR | 整块 | 5 | 33 → 19 | 14 |
| [water](../examples/water/main.wl#L388) | Digit6 | 整块 | 4 | 44 → 17 | 27 |

## 验证边界

- 每个文件各按优化开启和关闭分别编译原件、候选，形成 54 对。54 对 WGSL 和 Wasm 标准节逐字节一致。36 对完整 Wasm 一致，另 18 对差异只在自定义节。比较状态布局、按键槽位和演示描述。用已检查的符号和 `--impact` 位置反查每项替换。
- 在测试进程内先按一次相应键，记录目标存储字。再翻转每个目标字最低位后重按，分别检查两份程序逐字恢复。两种优化模式共 326 个目标、368 个 32 位存储字。另按每份 16 步交替输入本组按键和其他按键，包括重复按下、释放、固定步和不同插值视图。共 864 对步骤，逐次核对完整 Wasm 状态区和显示命令。
- 该回放不执行 GPU。方程场、flux、orbits、silkfall 含计算、检查点或驻留配置。这里只证明生成的 WGSL 与上述 CPU 回放一致，没有把 GPU 执行、HDR 画面或整帧性能算作已验证。
- 单测另覆盖启动态和声明值不同、共享复位键、跨模块设置、同名局部常量、带符号零、写权限、影响图、错误位置、书签恢复、增量编辑和撤销。声明写入触发依赖的 `@on_change` 更新，连续恢复到同一值不会额外重算。禁止竞争写入和方程中的副作用。

## 复核

使用仓库现有 Node.js 与 js-tiktoken 环境。从仓库根目录执行，详见[逐项证据](../evidence/optimization-24h/language/restore.json)。

```sh
node --test tests/restore24.test.mjs
NODE_PATH=../qa/node_modules node tests/optimization-24h/language/restore.mjs --audit
NODE_PATH=../qa/node_modules node tests/optimization-24h/language/restore.mjs --frozen
```

指定 `--only=periscope` 可单独复核一个作品。运行不带记录参数的脚本可与当前编译器的原件重新对照。冻结比对覆盖路径、原件摘要、候选摘要、源码量、事件、状态和 WGSL 摘要。仅 `--record` 会尝试新建记录，拒绝覆盖。
