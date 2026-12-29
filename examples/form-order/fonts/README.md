# 《形态与秩序》用字

本目录的两个 WOFF2 是[沧循体 Unori Sans 预览版 v0.201](https://github.com/RoyZhao1991/unori-sans/releases/tag/v0.201)的作品子集。原件来自本机保存的项目正式发布包，子集保留原字体族名 Unori Sans 02、字重和字形。发布的完整字库每档映射 37,879 个 Unicode 字符。这里仅打包作品所需字符，不需要预先安装字体。

| 使用场景 | 字库 | 原生字重 | 收录编码 | 文件大小 |
| --- | --- | ---: | ---: | ---: |
| 正文、辅助信息 | [B](UnoriSans02-B.woff2) | 500 | 252 | 39,140 字节 |
| 标题、按钮、三维主体 | [C](UnoriSans02-C.woff2) | 550 | 252 | 39,316 字节 |

[字符表](repertoire.txt)包括作品正文、动态数据、控件、导航、图表与错误提示所用汉字和符号，以及全部 95 个可打印 ASCII 字符。另保留字体的 10 个等宽数字替代字形和字偶距。若作者扩展文案，应相应扩充字符表并重新生成子集。网页分发需随附[版权声明和 SIL Open Font License 1.1](OFL.txt)。该文件包含项目 NOTICE 和许可文本，原发布包中的上游许可和 NOTICE 也保留在本目录。此授权适用于字库。

## 从官方原件离线复核

1. 取[项目发布包 UnoriSans-0.201.zip](https://github.com/RoyZhao1991/unori-sans/releases/download/v0.201/UnoriSans-0.201.zip)。归档的 SHA-256 为 `14a18fd666f3a2e7e3292152b7e543f3c2236e19860fa2b7c1d7bc20f668d4e9`。
2. 用项目 `toolkits/fonts/requirements.txt` 指定的 fonttools 4.69.1 和 brotli 1.2.1，在目录副本内运行 `python3 rebuild.py /path/to/UnoriSans-0.201.zip`。脚本不访问网络，直接读取归档、核对归档摘要与包内两份 TTF 摘要，再按字符表重建 WOFF2 和核验记录。
3. 查阅 [B 档记录](UnoriSans02-B.json)和 [C 档记录](UnoriSans02-C.json)。脚本以原始 TTF 为基准，逐个比较解压后的 WOFF2 轮廓点、曲线控制标记、各轮廓末点、前进宽度与左侧距。每档另核对 10 个 `tnum` 数字。脚本同时检查字体命名、版权与许可、字重、每 em 单位数、行度量和布局特性标签。所有比较均须精确相同。逐字表中每行依次记录轮廓数、点数、前进宽度、左侧距和上述字形数据的 SHA-256，单位为 1/2000 em。

字体轮廓一致性只反映字体文件内的数据。浏览器光栅化、三维投影、笔画覆盖和着色需另行验证。
