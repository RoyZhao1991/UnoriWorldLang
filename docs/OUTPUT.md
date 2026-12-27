# 08.06 输出色域、曝光与高光

在 `.wl` 源程序中声明输出规格。下面的片段来自[五级灰阶与红色对照](../acceptance/08/extended.wl)。

```wl
cinema {gamut:"display-p3",headroom:4.0,curve:"linear",exposure:0.0}
```

| 字段 | 类型和默认值 | 行为 |
|---|---|---|
| `exposure` | -12 到 12 的数，默认 0 | 以档为单位乘上 2 的对应次幂，与逐帧 `grade.exposure` 的乘数分开 |
| `gamut` | 字符串，默认 `"srgb"` | 选择 `"srgb"` 或 `"display-p3"`，两种输出都按相应原色声明画布 |
| `headroom` | 1 到 16 的数，默认 1 | 线性参考白的倍数。大于 1 时要求 16 位浮点画布与扩展动态范围 |
| `curve` | 字符串，默认 `"aces"` | 可选 Hill ACES 拟合、`"linear"` 硬限幅和 `"reinhard"` 柔和压缩 |

设白点上限为 H，曝光后线性分量为 x。linear 将分量截到 [0,H]，reinhard 使用 x/(1+x/H)，aces 将原有的三通道 ACES 拟合应用在 1.4 × RGB/H 后乘以 H。三种选择控制色调映射。最终传递函数遵循所选画布的扩展 sRGB 曲线。内部仍以线性 sRGB 原色计算，场景和显示叠层合成后再转换至 P3 原色。输入没有独立的广色域纹理配置，也没有 PQ、HLG、ICC 软打样或绝对尼特校准。

不要求广色域或扩展输出的源程序继续使用原先的默认设置。请求扩展输出时使用 `rgba16float` 与 `toneMapping.mode = "extended"`，启动时核对浏览器实际配置。若指定的画布配置未生效，给出错误。支持的屏幕可以显示超过参考白的值，实际可见亮度仍由显示器和系统映射决定。详见 [WebGPU 画布配置](https://www.w3.org/TR/webgpu/#canvas-configuration) 与 [Chrome 的扩展范围说明](https://developer.chrome.com/blog/new-in-webgpu-129#hdr_support_with_canvas_tone_mapping_mode)。

## 验证范围

`node --test tests/output-wl.browser.test.mjs tests/film-wl.browser.test.mjs` 检查真实 GPU 配置、灰阶、曝光、饱和度、输出原色、三种色调映射和发布版。单独的 sRGB 截图通道保持每像素 4 字节，超过 1 的分量截白。浮点测试按和画布相同的着色器及格式重新绘制到可读纹理，逐个核对半精度字，不从 8 位截图反推 HDR。

线性亮度 0.25、0.5、1、2、4 的灰条在 P3、linear、H=4 时，红色通道读到 0.53662、0.73535、0.99951、1.35254、1.82422。纯红参考白转换至 P3 后为 (0.91699, 0.20020, 0.13843)。保存截图再重读浮点帧，结果逐字节相同。这里未测实体屏幕的峰值亮度与色差。
