# 一份数据同时用于选择、文字和计算

```wl
struct Station { delay:f32, tint:vec3 }
const stops:[Station]=[
  "北港":(0.5,#6bd7c2),
  "南港":(1.0,#ffbf7d),
]
@choices(stops.labels) @keys("KeyN") state current=0
on tick(dt){
  if current>=0 && current<len(stops){
    print("{stops.labels[current]} {stops[current].delay:.1}")
  }
}
on view(a){camera {eye:vec3(0.0,1.0,5.0),look:vec3(0.0)}}
```

行值归入既有记录和数组类型，`len` 从声明取得长度，标签留在编译器和文字表中。没有新增着色器字符串。作者依然能用具名字段，不依赖位置。具体约束见[语言规范](LANGUAGE.md#constant-rows-and-labels)。

下列[离线测量](../evidence/optimization-24h/language/rows.json)和[浏览器记录](../evidence/optimization-24h/language/rows-browser.json)来自 65d0bac 基础上的隔离实现。均为人工等价改写。实际 AI 的上下文、生成、工具和修复 Token 未测。
具名结构体和标量、向量同样可用。新行表仅接受可静态核验的有限值。运行期函数和读取其他数组的行初值会报错。格式串直接索引保留数组越界检查，原有选择域显式越界显示 `?` 的语义不变。GPU 对不能证明安全的新语法数组索引给出诊断，作者可写显式 `clamp`、常量索引或有界循环。未对旧语法数组增加隐式截断。视图控件保留作者指定的输入范围。

| 样本 | 三种写法的起始完整源码 | 再增一项的新增源码 | 删除源码 | 修改位置 |
| --- | --- | --- | --- | --- |
| 《弦环》03 涂层 | 2389 / 2470 / 2450 | 73 / 74 / 31 | 27 / 36 / 0 | 2 / 3 / 1 |
| 《轮系检修》材料 | 4474 / 4509 / 4486 | 169 / 62 / 47 | 155 / 39 / 31 | 4 / 3 / 2 |
| `std/finishes` 材料响应 | 2050 / 2214 / 2062 | 328 / 45 / 27 | 303 / 8 / 0 | 3 / 3 / 2 |

每格依次为原分支或分列数组、旧语法逐行具名记录、推断长度的行表。`o200k_base` 计算 `git diff --minimal --unified=0` 真正变动的整行。轮系与材料库原稿将一列写在一行，因此同时列出旧语法同样逐行的对照。首次为《弦环》增加三种涂层需要新增 187 / 296 / 276 个 Token。首版与较短的分支或分列相比并未节省完整源码。适合长期增项，保留短程序的原写法。三种方案的后续增项为人工配对改写，模型实际消耗、首次验收率与修复轮次均未测。

六组各三种写法共 1726 个配对步骤，逐步核对具名状态的原始位、uniform 与绘图命令。轮系使用原始宿主输入测试合法与越界值，材料库另测新增条目。具名记录和新行表的 WGSL 一致，轮系与材料库的原始版本也一致。另有 10 项语义测试和 117 项既有测试通过。通过函数读取后声明的数组已在 acc9658 修复。

Apple Metal 3，Chrome 159 无头浏览器，原生 1920×1080 与 3840×2160，4×MSAA，`rg11b10ufloat` HDR、`bgra8unorm` 显示。原提交三涂层和人工增加第四涂层各 12 帧 × 2 个尺寸，分支与行表 48 对帧的 HDR、显示像素、HUD DOM 和状态逐项相等。分别使用真实原稿与人工扩展的对照，没有合算为模型盲测。只留摘要和代码，没有录像。未测帧耗时。重放时因浏览器或适配器版本不同，可以用 `--preview` 保留逐帧原新差分，跳过与归档机器的元数据比对。

行表和旧数组共用初始化顺序、存储与索引检查。合入时另加一个旧数组通过辅助函数前向读取新行表的案例。原稿归档保留不覆盖。当前树用以下命令重新核对，`--preview` 执行每项断言并跳过对旧版本构建字节和环境摘要的固定要求。

```sh
node --test tests/constant-rows24.test.mjs tests/array-init24.test.mjs
node tests/optimization-24h/language/rows.mjs --preview
node tests/optimization-24h/language/rows-browser.mjs --preview
```

## 从行表推导输入选项

把允许的选择与提供数值的表绑定，能进一步减少修改位置。以下写法只描述输入和数据的关系。原作品的滑轨、章节、材质计算、夹取边界和灯光仍由作者编写。

```wl
input finish=0 with {choices:metals.indices}
struct Metal{color:vec3,density:f32,bounce:f32}
const metals:[Metal]=[
  (#b3c8db,7850.0,0.19),
  (#f3ad6c,8960.0,0.11),
  (#f0f1ed,2700.0,0.32),
]
```

| 写法 | 起始全文 | 首次迁移新增 / 删除 / 变更块 | 增加第四种材料的新增 / 删除 / 变更块 | 最终全文 |
|---|---:|---:|---:|---:|
| 原分列数组 | 4474 | 0 / 0 / 0 | 169 / 155 / 4 | 4488 |
| 行表，手写控件 | 4486 | 205 / 193 / 5 | 47 / 31 / 2 | 4502 |
| 行表，输入引用下标 | 4474 | 231 / 231 / 7 | 14 / 0 / 1 | 4488 |

[增量记录](../evidence/optimization-24h/language/indices.json)沿用前文的计量方法。原版每列排成一行，增加一个元素就会记整行开销。与同样逐行排版的行表相比，新增仍减少 33 个源码 Token，少改一处。完整源码持平。此次只测语言内改写，未使用新一轮独立模型或跨框架盲测。

三种写法在两个表长下分别回放 96 步，检查状态位、输入、uniform、绘图命令、按密度计算的质量和着色器。原版与引用下标版另有[浏览器对照](../evidence/optimization-24h/language/indices-browser.json)。在原生 1080p、4K、四倍采样下，各做 9 和 10 步，38 对线性 HDR、显示缓冲、HUD 文字、公开状态和命令结果一致，涵盖选材、保存、跳章、复位和非法提案。没有测量吞吐量。该结论不涉及用户字体资源或跨设备实测。

```sh
node --test tests/input-projection24.test.mjs
node tests/optimization-24h/language/indices.mjs
node tests/optimization-24h/language/indices-browser.mjs
```
