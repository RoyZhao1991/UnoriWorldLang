# 内嵌字库的缺字诊断

这是可独立重建的引擎候选，基于 04:09:41 UTC 的按需字重版本。只在测试副本应用[补丁](../tests/optimization-24h/coverage/against-gated.patch)。

同名字族在不同作品中的同一字重也可能使用不同子集。[最小复现](../tests/optimization-24h/coverage/flow.wl)取 `form-order` 的 Unori Sans 02 B 与 `shore-power` 的 C。前者没有“岸”，后者有。“形”两者都有，“光”两者都缺。仅看 CSS 的 `font-family`、比较字宽或读取字族名，无法区分这几种情况。

| 片段 | 复现结果 |
| --- | --- |
| 正文 `reading.body` | “光”在 32 个候选状态都触发警告，Chrome 使用系统字体 |
| 绑定 `reading.caption` | 500 的“岸”缺字，跳到 550 后改用 `UnoriSans02-C`，恢复保存的章节又缺字。合计 16 次警告 |
| 绑定 `plain` | 同一 `values.label` 同时进入直接更新的段落，实测 20 次警告。该段请求 400，实际匹配 500，因此章节切换后“岸”仍缺字 |
| 作者声明备用字族 `extra` | 首选子集缺“岸”，后续内嵌字族覆盖，平台实际使用 C，无警告 |
| 外部后备 `system` 和重音序列 `accent` | 外部字体与组合结果无法从内嵌单字表确认，保留未知，无警告 |

多字族列表要写合法的 CSS。例如 `.wl` 写 `font:"\"Unori Sans 02\", Unori Extra"`。初次复现将含独立数字的字族直接拼成 `Unori Sans 02, Unori Extra`，浏览器忽略无效值并继承样式。诊断使用计算后的真实样式，未更改作者指定的字族或顺序。

## 证据与代价

- 本机 Chrome 159 离线调试和发布各跑新旧两页，分别使用 1920×1080、3840×2160、DPR 1。每页按相同顺序执行 8 步，覆盖改字、保存、跳转、恢复。共 64 步、384 组平台字体查询。逐步比较章节、读数、可见文字和 Chrome 返回的字体列表，并在诊断前后检查修订号、章节、文字和当前值。未测图像逐像素差、启动延迟、帧率或显存。
- `form-order` 两档字重用 FontTools 独立核对 WOFF2，并在内存转换和重读 TTF、WOFF，六份各 263 个字形、252 个映射码位，逐码位相符。复核[已有双文字轨迹](../evidence/optimization-24h/glyph/fusion)的 1,104 条去重片段内字符观测，其中 1,032 条命中子集，72 条与平台系统回退相符。
- 独立边界包括 131,073 字符中间一个缺字、4,096 段中仅一段的绑定缺字、跨段字素、变体选择符、组合重音、复杂文字、成员顺序、扩展平面、字形索引 0、冲突子表、截断文件和过大索引。长文检查针对判定函数，未对 13 万字做浏览器排版。
- 八个不带内嵌字库的作品在调试和发布构建里分别与对照逐字节一致。`form-order` 调试页增加 10,889 B，发布页增加 9,384 B。应用 Wasm 和编译元数据不变。字库在打包时额外解压与读取映射，网页只附加诊断函数和去重后的索引。显式查询才检查当前文字，未新增浏览器依赖、网络请求或每帧检查。

## 诊断语义

作者保留现有 `.wl` 字体声明，无需再列一份字符表。在含字库的页面调用原有 `wl.io.diagnose()`，`MISSING_GLYPH` 保留对象、位置、片段、缺字和 Unicode 码位，新增当前内容、绑定路径、请求字重、所选字重与依据。`wl.io.glyphCoverage()` 可查询每段的候选来源。查询时按当前章节与覆盖值读普通文字，富文本在本次诊断中按原节点或可唯一辨识的片段 ID 索引，避免每个拆分片段遍历整段原文。

- `mapped` 和 `fallback` 表示首选或后续内嵌字族的名义覆盖。`missing` 表示已知声明链均无对应项。`replacement` 单列输入含替换字符。`unknown` 与 `unsupported` 不猜测系统字体或字形组合。已提供的 `coverage` 声明仍可作为缺少实测映射时的依据，冲突时保留声明并采用可验证的字表结果。
- 来源依据取自打包时已有的单字体数据，支持 [WOFF2](https://www.w3.org/TR/WOFF2/)、[WOFF](https://www.w3.org/TR/WOFF/) 和 sfnt 的 Unicode [cmap 4 与 12](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap)，按 [CSS 字重匹配](https://www.w3.org/TR/css-fonts-4/#font-matching-algorithm)选择普通定值字重。集合字体、冲突候选、可变字重区间、复杂字素或不明确的外部后备不作实测缺字结论。输入和解压读取均设置了 32 MiB 预算，单索引上限 8,192 段，附加的唯一映射数据有 128 KiB 预算，超限停止推断。
- 字表仅能证明码位映射，不能证明字形实际绘制正常。网页将平台替代标记为 `unverified`，测试独立调用 Chrome 的 `CSS.getPlatformFontsForNode` 取证。本轮针对正文和文字节点。图表、分层材质、粒子轮廓与系统字体的完整塑形验证仍在范围外。混合模板按片段追溯绑定，未把每个字符定位到模板的子表达式。

## 复测

在仓库根目录，第一条命令只审计[已归档证据](../evidence/optimization-24h/coverage)。后续命令在新建临时目录恢复快照，比较同一应用，再按实际浏览器字体复核。需要 Node 22、Git、tar 和 Chrome。`--oracle` 使用项目现有的 FontTools 环境，也可用 `WL_FONT_PYTHON` 指定解释器。省略该选项仍能核对两个原始 WOFF2 与随附码位清单。复测时保留工作区中 `shore-power` 与 `form-order` 的原始字体。

```sh
S=tests/optimization-24h/coverage
node "$S/audit.mjs"
export WL_GLYPH_DIR="$(mktemp -d)"
node "$S/../glyph/setup.mjs" --gated
node "$S/check.mjs" --oracle
node "$S/live.mjs"
node "$S/audit.mjs" "$WL_GLYPH_DIR"
```

## 06:31 UTC · 当前换字引擎的兼容性核验

在 `a2dbf60` 的编辑会话和[配对实验](OPT24-CONTOUR.zh-CN.md)的引擎改动共存时，重新核验同一个缺字诊断补丁。测试副本的 16 个无内嵌字体页面字节完全一致。有字体的《形态与秩序》调试版增加 10,889 B，发布版增加 9,384 B。名义码位覆盖与宿主字体取证分开核验。两档、两种打包方式和两个版本共 64 步，缺字事件次数在正文、混排片段和直接绑定上分别为 32、16、20。这里的 2 个字库解析结果与第一轮含 6 个样本的独立格式复核分开计数。这个测试未替换作品字库或自动改变用户指定字体。

[测试快照](../evidence/optimization-24h/coverage/assignment/integrated.json)保留逐文件摘要。离线复核指定完整的控制版本摘要，避免和初次实验混用。

```sh
WL_COVERAGE_CONTROL=02845f1535f13510a35787e56fb9d0b3e53450170352181b8ba4a4c85b1943c5 \
  node tests/optimization-24h/coverage/audit.mjs evidence/optimization-24h/coverage/assignment
```

## 编辑与发布环境集成

在 `a1acc67` 的轮廓路径上启用前述已核对的六个文件。网页构建时处理已有字体资源，浏览器只在请求检查时遍历当前文字。自带字体表、声明、系统回退与显式替换字符按[规范](TYPOGRAPHY.md)分开处理。核心路径可用 `node --test tests/glyph-coverage24.test.mjs` 回归。

2026-12-29 06:51 UTC 直接从本地磁盘启动两个发行文件，Chrome 模拟断网，禁用开发接口，分别使用 1920×1080、3840×2160，设备像素比均为 1。《形态与秩序》每档采 7 个状态，点选玻璃、水纹、金属、自动，移开并复位散热片。《岸电接点》每档采 8 个状态，先后改变绝缘膜、间隙、电压和错位。合计 30 个状态都满足控件、求解状态、正文读数、三维文字内容及原采样规模的断言。每次用 Chrome 的 CSS 接口核对指定文字片段，实际选用 UnoriSans02-C，30 个状态都未触发页面诊断。这里只按操作采样，不覆盖逐帧时延、每一个字或其他浏览器。

```sh
d=$(mktemp -d)
node wl.mjs web examples/form-order/main.wl --release --notice examples/form-order/fonts/OFL.txt -o "$d/形态与秩序.html"
node wl.mjs web examples/shore-power/main.wl --release --notice examples/shore-power/fonts/OFL.txt -o "$d/岸电接点.html"
node tests/optimization-24h/acceptance/offline.mjs "$d" "$d/result.json.gz"
node tests/optimization-24h/acceptance/offline.mjs audit evidence/optimization-24h/acceptance/offline.json.gz
```

[离线记录](../evidence/optimization-24h/acceptance/offline.json.gz)含每页的 SHA-256、字节数、用户代理、画布尺寸、操作后的数值与字体证据。模拟在连续运行，两次启动的温度采样时刻可能不同。独立物理对照和固定步长画面验收另计。
