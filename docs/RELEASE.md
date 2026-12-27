# WorldLang 发布、签名与验证

## 先验证一个作品

在仓库根目录执行下面的命令。示例使用一次性密钥，公钥指纹为 `ff1aae9bf5d6c4c12c274aa241d46c351ed6498203984b9929d1b41f14328849`。这个配对仅用于测试验证流程，不能凭下载包里的一把公钥判断真实作者。

```sh
node wl.mjs check-signature evidence/release-sample/Binary.html --key evidence/release-sample/example.pub --json
```

返回 `VERIFIED` 表示与指定公钥匹配。去掉 `--key` 可看见 `VALID_UNTRUSTED`。浏览器直接打开 HTML 不会验签。如果需要可靠识别原版，请先在独立可信的环境验证，随后打开同一份文件。对预期必须签名的作品，拒绝任何非 `VERIFIED` 状态，包括被去掉签名的文件。验签不能证明作品本身安全。

## 创作者流程

```sh
node wl.mjs keygen --name Studio
node wl.mjs web examples/binary/main.wl --release --verify --sign Studio -o Demo.html
node wl.mjs build examples/binary/main.wl --release --sign Studio -o Demo.wasm
node wl.mjs check-signature Demo.html --key "$HOME/.worldlang/keys/Studio.pub"
```

- 名称使用 1 至 64 位英文字母、数字、下划线或短横线。第一次创建时在终端输入并确认口令。原有密钥不会被覆盖。
- 默认目录为 `~/.worldlang/keys`，可通过 `WL_KEY_DIR` 指定私有目录。请把整个密钥目录放在仓库以外，单独备份加密的 `.pem` 和口令，公开分发 `.pub`。更换密钥时保留旧公钥，按独立可信指纹更新信任配置。
- 已有加密 PKCS#8 P-256 PEM 时用 `node wl.mjs keygen --name Studio --import /path/to/encrypted.pem`。沿用原口令，同时导出公钥。自动化可以由秘密管理器临时注入 `WL_KEY_PASS`，不要把口令写进命令、脚本、日志或构建输出。
- `--release` 与 `--sign` 可以独立使用。未指定时保留开发工具。`wl verify` 和 `--verify` 继续检查编译优化的等价性。它们不会校验作者身份。
- 发布模式移除 Wasm 名称段、私有状态目录、源码位置、逐帧调试记录与浏览器检查接口。保留 `wl.ready`、已声明的 `wl.io`、输入、渲染、骨骼绑定、错误提示及许可信息。依赖 `wl.prog`、`wl.step` 或 `wl.renderer` 的自定义控制页须改用公开输入输出或保留开发模式。
- 常规构建、发布与验签只需 Node 22+。需要把 JavaScript 局部名称进一步缩短时，可在制作环境单独安装 Terser 5.39.0 并给 `web --release` 添加 `--minify`。工具不会自行联网安装。该选项不改变公有属性名。
- 默认网页仍可作为单个离线文件交付。`web --stream` 的所有 `.wlp` 必须与 HTML 放在同一目录，播放依赖已有 HTTP 分块服务。批量验证在本地对文件逐一核对。网页首次读取每块时沿用现有摘要检查。
- 最后一步才签名。发布后不能再次经过 HTML 重排、换行符转换、二次压缩脚本或插入统计代码。签名时间由作者声明，离线验证不提供可信时间戳、实时撤销或账号实名认证。

## 验证状态

| 状态 | 处理 |
| --- | --- |
| `VERIFIED` | 签名、内容、资源与指定的外部公钥全部匹配，进程退出码为 0 |
| `VALID_UNTRUSTED` | 签名数学有效，尚未指定可信公钥 |
| `MODIFIED` | 签名记录仍可验证，但正文或分块摘要已改变 |
| `UNSIGNED` | 识别到可以读取的作品，但没有签名。无法确定是否曾签名 |
| `INVALID` | 签名、封装、输入或公钥异常。指定公钥不匹配会给出 `KEY_MISMATCH` |
| `INCOMPLETE` | 外部分块缺失、不可读或未提供读取能力 |
| `UNSUPPORTED` | 算法、类型或协议版本尚不支持 |

除 `VERIFIED` 外全部返回非零。签名标签或文件结构本身被破坏时，可能得到 `UNSIGNED` 或 `INVALID`。自动化按照状态做正向判断，不能把无签名视为原版。

## Integration and format v1

Import `checkFile(path, trustedKey)` or `checkArtifact(bytes, {trustedKey, pageDigest})` from `src/signature.mjs`. Supply a Node public KeyObject obtained independently. For a streamed artifact, the synchronous callback receives only a lowercase SHA-256 filename ending in `.wlp`. Return its verified lowercase hex digest or null for missing content. The file API reads regular sibling files. It never evaluates page scripts, starts a Wasm instance, fetches URLs or consults an online identity service.

The envelope contains one [JWS Compact](https://www.rfc-editor.org/rfc/rfc7515#section-7.1) using [ES256](https://www.rfc-editor.org/rfc/rfc7518#section-3.4). Both JSON objects use compact UTF-8 JSON and all three segments use unpadded canonical base64url. The signing input is the two encoded segments joined by a dot. The P-256 signature is the 64-byte IEEE P1363 representation.

- Protected header fields are `alg` (ES256), `typ` (worldlang+jws) and `kid` (lowercase SHA-256 hex of the public SPKI DER).
- The signed payload contains `v` (1), `format` (html or wasm), `compiler`, `signedAt`, `publicKey` (base64url SPKI DER), `sha256` (lowercase hex digest of the exact unsigned artifact) and `pages` (sorted unique lowercase SHA-256 hex digests of compressed external detail files).
- HTML carries a single `<meta name="world-signature" content="JWS">` immediately following the UTF-8 charset tag. Wasm carries a final, canonically sized custom section named `world.signature` whose data is the ASCII JWS. The verifier excludes exactly this envelope, without reserializing any remaining bytes. Additional or misplaced signature blocks are invalid.
- All rendering code, embedded assets and legal notices remain covered. The signed envelope is inert in the browser. Verification runs exclusively in a separate caller. A credible identity requires a trusted key distributed independently of the artifact.

## 本轮实测

[测试结果与逐次采样](../evidence/release-sample/results.json)包括构建输入摘要、样例体积、签名与校验耗时、浏览器采样和回归结果。完整快照的 179 项非浏览器测试、44 项浏览器测试全部通过，无跳过。另有 10 个示例通过验证。后续着色器与材质变更单独复测 13 项通过，与整轮有重叠，不累加。

11 个单文件网页均能在签名后离线加载，每份签名增加 682 字节。在 Nightport 上，开发版、发布版、签名发布版依次为 1,696,988、1,677,227、1,677,909 字节。内存中预热两次后重复 15 次，签名和校验耗时中位数分别为 2.188 ms 和 1.362 ms，未含命令行启动和读盘时间。独立 WebCrypto 核验覆盖单文件网页、带 44 个外部分块的网页以及 Wasm，三类各 40 次内容篡改均被检出。

| 样例 | 开发版就绪 ms | 发布版就绪 ms | 签名发布版就绪 ms | 签名版帧间隔 P95 / P99 ms |
| --- | ---: | ---: | ---: | ---: |
| Binary | 18.7 | 16.7 | 18.7 | 16.8 / 16.8 |
| Nightport | 109.9 | 105.2 | 107.7 | 16.7 / 16.8 |
| Motion | 80.8 | 65.3 | 60.4 | 16.8 / 16.8 |

Apple M4、macOS arm64、Node 22.22.2、无头 Chrome WebGPU，800 × 450，未启用可选 Terser。每种组合轮换测三次，每次取 90 个帧间隔，表中为三次的中位数。三组浏览器动画回调频率均约 60 Hz。未控制冷缓存，不能据此断言启动提速或推断其他设备的显示帧率。
