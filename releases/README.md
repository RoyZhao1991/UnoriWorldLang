# 0.12.0-alpha.1 跨设备测试

测试基线为 `42a053adbb23733f1dc038da70f957117d3433fa`。测试版不修改该提交的编译器、标准库、渲染器或示例。保留现有 GPU 提交时机。画面读回使用单独的校验页面，普通演示文件不携带对照引擎。完整包内附许可和 SHA-256 文件清单。

## 另一台电脑

下载 [WorldLang-0.12.0-alpha.1.zip](https://raw.githubusercontent.com/RoyZhao1991/UnoriWorldLang/refs/heads/test/v0.12.0-alpha.1/releases/WorldLang-0.12.0-alpha.1.zip)，解压并打开 `index.html`。按[使用说明](../toolkits/cross-device/README.md)操作。无需 Node.js 和 Python。若浏览器不允许本地文件使用 WebGPU，可用包里的 `serve.mjs` 作为备用入口。

## 重新构建

仅开发者重新打包时需 Node.js 22 或更新版本、npm、Python 3 和 Chrome。依赖限定在工具目录。以下命令从仓库根目录执行。

```sh
cd toolkits/cross-device
npm ci
npm run build
npm run smoke
python3 pack.py
```

`npm run smoke` 从本地文件运行浏览器，阻止 HTTP 和 HTTPS 请求，覆盖演示启动、三引擎对照、换字以及 JSON 导出。可通过 `CHROME` 指定浏览器路径。选择 `KIT_LENGTH=full` 跑三轮，选择 `KIT_SIZE=1920` 或 `3840` 只跑一档。若接入新硬件，保留差异报告，不使用本机历史摘要代替新硬件的画面核验。

包内的 `manifest.json` 记录每份演示的编译入口及 Wasm 摘要。ZIP 的时间戳固定到源提交时间。不同压缩库版本可能产生不同的 ZIP 字节流，可核对解压后的文件摘要。
