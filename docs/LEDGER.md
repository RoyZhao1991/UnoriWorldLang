# 精确数据与方案复算

`runtime/ledger.js` 仅导出 `createLedger(spec)`，可直接由浏览器或 Node 加载。一个实例管理一张有主键的表。多张表分别建立实例，跨表关联或统一提交由宿主组织。它不启动网络请求或定时器。离线演示应将数据随作品一起打包。

## 从年初和年中推演

在仓库根目录用 Node 执行以下模块。完整的声明和四条虚构数据见 [ledger.json](../examples/annual/ledger.json)。

```js
import {readFileSync} from 'node:fs'
import {createLedger} from './runtime/ledger.js'
const spec = JSON.parse(readFileSync('examples/annual/ledger.json', 'utf8'))
const L = createLedger(spec)
const s0 = L.snapshot()
const plan = L.fork('plan', s0)
plan.update({params:{rise:'20'}})
console.log(L.compare(plan).delta.profit) // -200
L.update({params:{settled:true}})
const s1 = L.snapshot()
L.update({params:{rise:'20'}})
console.log(L.totals().profit) // 380
L.restore(s1)
console.log(L.totals({region:'东区',product:'A'}).profit) // 200
console.log(L.format('growth', L.totals().growth, {unit:true})) // 25%
```

预算各行的半年成本、收入均先按 40% 分摊，上半年舍入后用全年减上半年得到下半年。每半年的调价按原预算独立计算。金额单位为万元，六位小数对应人民币分。每行每半年按最接近值舍入，恰好一半时向偶数舍入。百分比按总量重算，保留四位小数。预算年收入 1,500、原利润 500，上年利润 400。下表列出不同起点下的全年利润。

| 涨幅 | 从年初 S0 重算 | 从年中 S1 仅调下半年 |
| ---: | ---: | ---: |
| 0% | 500 | 500 |
| 7% | 430 | 458 |
| 10% | 400 | 440 |
| 20% | 300 | 380 |

这里的 `settled` 由作品声明，含义为涨价不追溯上半年。若需更正原始预算或分摊比例，请在专门的修订分支处理。宿主需要限制可写字段，避免把数据修订权限交给现场调参者。

## 声明与计算

- `name`、`key`、`columns`、`source`、`rows` 必填。主键必须是非空文本或整数。输入列、参数和公式共用一套名称，允许中英文、数字和下划线，首字符不能是数字。来源包含 `id`、非负安全整数 `version`、UTC 时间 `asOf`。可在 `periods` 声明命名闭区间，如 `["2026-01-01","2026-12-31"]`。
- 支持 `text`、`date`、`bool`、`integer`、`decimal`、`percent`。参数在 `params` 中以同样格式声明，附加初始 `value`。百分比用百分数点，字符串 `"20"` 表示 20%。金额用 `unit` 和三位大写 `currency` 标记。输入可带 `{value:"50",unit:"万元",currency:"CNY",period:"budget"}` 逐项核对元数据。日期要求实际存在，声明期间的日期必须在期间内。
- 从文件或宿主传递十进制字符串。保留最多 38 位有效存储数字，`precision` 包含小数位。整数的 `scale` 为 0，其余数值默认 2，可设 0 至 18 且不能大于精度。安全整数也可直接输入。拒绝带非零多余小数、指数表示、范围外 `min/max`、不安全的 JS 数字及溢出。精确值使用 BigInt 定点存储，中间分数保持精确，只在写入命名公式时舍入。默认 `round:"half-even"`，可选 `half-away` 或 `toward-zero`。
- 默认拒绝缺失值。`nullable:true` 允许显式 null 或空格数为零的空字符串，仍要求提供列。空表合计、含缺值的该列合计及依赖它的算术结果返回 null。除零默认拒绝，公式可用 `zero:"null"` 返回不可用。格式化 null 输出长横线。
- `formulas` 的每项声明 `expr`、可选的精度和汇总方式。字段名引用列、参数或其他公式。数字常量用十进制文本或安全整数，文本常量写成 `["text","东区"]`。公式声明顺序不限。依赖循环、未知字段、未定义的单位乘积、币种和期间冲突会在装入时拒绝。每条表达式最多 256 个节点。运行期间无动态脚本求值。

| 表达式 | 含义 |
| --- | --- |
| `["+",a,b]`、`["-",a,b]` | 同单位和期间的和、差 |
| `["*",a,b]`、`["/",a,b]` | 乘标量、除标量或同单位相除 |
| `["share",a,p]`、`["adjust",a,p]` | 取 a 的 p%，或将 a 调整为 a × (1 + p/100) |
| `["ratio",a,b]`、`["growth",a,b]` | 100 × a/b、100 × (a−b)/b。growth 允许显式跨期间比较 |
| `["yoy",a,b]`、`["periodGrowth",a,b]` | 按增长率计算，分别核对去年同期与上一个相邻期间。环比须为连续等天数，或相同月数的连续整月期间。闰年二月以月末核对 |
| `["if",condition,a,b]` | 只计算被选中的分支。条件可为布尔字段，或由 ==、>、>=、<、<= 组成的二元比较 |

默认 `aggregate:"sum"` 累加已舍入的行值。比率和增长率应设 `aggregate:"formula"`，先汇总其依赖再求比，避免把行比率相加。使用 `L.trace("profit",where)` 查询参与计算的原始行、参数、来源、依赖图、公式、舍入口径与结果。

## 读写、离线与回放

| 调用 | 行为 |
| --- | --- |
| `L.totals(where)`、`L.groups("region",where)` | 等值条件组合筛选。分组可传多个维度的数组。读取数值始终得到规范化十进制文本 |
| `L.rows({where,sort:"profit",desc:true})` | 返回独立记录，排序不改变表和版本。并列按主键排序，缺值在最后。跨图形跟踪使用主键 |
| `L.format(k,v,{fixed:true,group:true,unit:true})` | 按声明保留尾零、千分位和单位。三个开关默认关闭。仅在投影到几何坐标时才转换为近似浮点数 |
| `L.update({insert:[row],patch:[{id:"EA",baseCost:"301"}],remove:["WB"],params:{rise:"7"}})` | 各项可选。同一批每个主键只出现一次，部分更新须携带主键。所有行、依赖及全表合计验证成功才提交。返回本地版本 |
| `L.update({rows:records})` | 按主键整体替换并采用新顺序，不能混用 insert、patch、remove。输入既可为记录数组，又可为 `{format:"json",data:text}`、`{format:"csv",data:text}`、`{format:"table",data:[header,...cells]}`。表头需包含全部列且不重复。CSV 支持双引号、转义引号、嵌入换行和 UTF-8 BOM |
| `L.source`、`L.disconnect()` | 显示来源、时间、数据版本和 embedded、live 或 offline 状态。断开后保留最后有效数据和离线推演能力 |
| `L.push({id,version,asOf},batch)` | 供宿主同步投递。要求同一来源、版本连续加一且时间不倒退。乱序、重复及缺号先拒收，按版本补发 |
| `const t = L.request(id)`、`L.receive(t,batch,nextSource)` | 异步宿主必须保留原票据。每个实例保留最新请求，核对分支、代次、本地版本、来源标识、源版本与序号。省略 nextSource 时应用本地更改。断开、恢复、其他提交、请求被取代都会废止旧票据 |
| `L.snapshot()`、`L.restore(s)` | 保存 JSON 数据与口径，恢复前核对相同声明并重算。恢复更新本地代次与版本。录入时钟、轨道、指针、控制权等演示状态由外层控制器单独保存 |
| `L.fork("B",s)`、`L.compare(B,where)` | 从快照或当前状态建立独立分支。对照同一实例族的 base、target 与 target − base。宿主负责分支命名与授权 |

错误对象提供 `code` 与 `path`，例如 `ZERO`、`rows.EA.margin`。失败批次不改变数据、版本和读数。全表总计缓存，行编辑只重算依赖变更的公式，再增减汇总值。参数变化需要检查全部行。筛选和分组在查询时计算。可读取 `L.stats` 的访问行数、变化行数、行公式与汇总公式执行数。

## 复核

年度案例另有[浏览器与独立计算核验记录](../evidence/story/finance.md)，包含批量替换、单行变动、筛选、下钻、离线恢复及大额显示核验。

```sh
node --test tests/ledger.test.mjs
node toolkits/ledger/audit.mjs --bench
node toolkits/ledger/audit.mjs examples/annual/ledger.json 7 10 20 17.385
```

[独立参考实现](../toolkits/ledger/reference.mjs) 直接从源行读取全年收入、成本，按分和万分之一个百分数点重算。它不读引擎的派生值、依赖图和经舍入的中间结果。核验脚本输出输入声明、参数、各公司与区域和单行的预期结果、实测结果及差异。容差为零，差异使进程以失败退出。替换数据应沿用该年度口径。更换模型时需另写参考计算。

Apple M4、arm64、Node 22.22.2 一次本地运行中，56 组比对差异为零。下表为 5 次预热后 21 次采样的毫秒耗时。单行更新每次访问 1 行、重算 12 个行公式和 2 个汇总公式。完整重建含声明检查、建表与计算。此处不含图表绘制或网络时间。

| 行数 | 单行中位 | 单行 P95 | 重建中位 | 重建 P95 |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 0.0205 | 0.0311 | 0.1536 | 0.4107 |
| 256 | 0.0227 | 0.0380 | 1.6504 | 2.2125 |
| 4,096 | 0.0316 | 0.0369 | 16.1301 | 18.5349 |
