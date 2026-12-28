# 正文与字形的固定小数位

在 [rich 文字片段](TYPOGRAPHY.md)或图表节点的 `format` 中写 `decimals`。下面的作品把同一温度读数交给正文、字形和柱形图。

```wl
input sensor:f32=9.9
output temperature:f32=0.0
imprint digits[96] from "copy.reading" to "bars.sensor"
presentation {
  version:1,chapters:[{id:"heat",title:"温度",nodes:[
    {id:"copy",kind:"text",flow:{keepUnits:true},rich:[
      {text:"温度（"},
      {id:"reading",text:"{outputs.temperature}",format:{decimals:1},reserveDigits:4},
      {text:" °C）。"}]},
    {id:"bars",kind:"chart",type:"column",unit:"°C",format:{decimals:1},rows:[
      {key:"sensor",label:"温度",value:"{outputs.temperature}"}]}
  ]}]
}
on start {temperature=sensor}
on tick(dt){temperature=sensor}
```

- `decimals` 接受 0 到 24 的无单位整数。小数位不足时补零，多余时按最近值舍入，正好一半向远离零的方向取整。显示为零时去掉负号。精确十进制输入 `"9.95"` 显示为 `10.0`，`"-0.049"` 显示为 `0.0`。已有 `minDigits` 单独使用只补零，与固定精度同时指定时不能超过 `decimals`。
- `reserveDigits:4` 用表格数字预留至少四个 0 字宽，右端对齐。为 `9.9` 到 `10.0` 留出空间。若带负号、分组符、前后缀或更大数值，应为完整显示结果留宽。超出最小宽度时仍会撑开。
- 默认使用小数点和逗号分组。可写 `format:{decimals:2,locale:"de-DE",group:false}`，使 `1234.5` 显示为 `1234,50`。可选 `prefix` 和 `suffix` 也会进入字形采样。只希望数字进入采样时，把单位放在相邻片段。
- 图表的数值标签、悬停标题与行级读屏文字采用指定小数位。单位仍由图表的 `unit` 或各系列的 `unit` 提供。坐标刻度按实际范围生成，柱高、数据点、选中后回写的值使用完整原值。可以让正文显示一位小数，图表显示两位小数。
- 本功能依赖浏览器的 `Intl.NumberFormat`，区域数据、字体及断行可能因环境不同而变化。[字形采样](IMPRINT.zh-CN.md)仍要求可支持的单行水平排版。小数位设置不会提升原始 f32 精度，靠近舍入边界时以实际绑定读数为准。精确账本金额用原始十进制字符串格式化。

正文、可复制文字、无障碍标签和字形使用同一显示字符串。`wl.io.imprint("digits").text` 给出显示文字，`.value` 保留绑定的原始数值字符串。图表连接按原始字段、数值和行键检查。原值变化但舍入结果和版面保持不变时，更新图表及绑定值，复用已采样的字形。两份原始数据不同却显示相同数字时，仍会报告不同步。

未使用固定小数位的程序不携带该格式化代码。回归可运行 `node --test tests/decimal-runs.test.mjs` 和 `node --test tests/decimal-runs.browser.test.mjs`。
