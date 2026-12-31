# doc2md

在浏览器或 Android 上把文档转成 Markdown。默认在设备上完成转换，无需账号。可预览、复制、下载，可以一次选择多个文件，也可以直接选择或拖放一个 ZIP。

[打开网页版](https://sakuraqqq.github.io/doc2md/) · [下载发布版本](https://github.com/sakuraqqq/doc2md/releases) · [开发指南](AGENTS.md)

![doc2md 桌面界面](assets/screenshot.png)

## 界面语言

未选择过语言时，界面默认跟随系统，按设备或浏览器的偏好顺序匹配中文或英文。都不匹配时使用简体中文。可在「设置 → 语言」选择「跟随系统 / 简体中文 / English」。已保存的选择会保留。Android 13 及以上的应用语言设置与应用内选择同步。切换界面语言会保留当前结果，文档和导出的 Markdown 内容保持原样。

By default, **System** uses the first Chinese or English entry in your device or browser preferences. If neither is listed, the interface uses Simplified Chinese. To keep using English, open Settings (设置) and choose **English** under Language (语言). Changing the interface language keeps your documents and Markdown output intact.

## 支持的格式

| 输入 | 转换方式与限制 |
|---|---|
| PDF | 优先提取文本层。扫描页可用本地 OCR，复杂分栏、表格和公式需校对。 |
| DOCX | 转换标题、列表、表格、图片和部分数学公式。旧版二进制 `.doc` 请先另存为 `.docx`。 |
| XLSX | 工作表输出为 Markdown 表格。处理前 5 个工作表，每表最多 1000 行，截断时会提示。数字格式与原表可能不同。 |
| 图片 | 本地 OCR 支持简体中文和英文。手写、密集表格、低清晰度和形近字容易误识别。 |
| TXT、HTML | 识别文本编码，提取 HTML 的正文结构。 |
| ZIP | 在常规选择或拖放时逐个转换包内的上述文档，支持单卷、单层的存储或 Deflate 条目。每个结果可预览、复制或保存，包内图片只用本地 OCR。 |

为了在解压前核对文档数量，ZIP 内只筛选后缀为 `.pdf`、`.docx`、`.xlsx`、`.png`、`.jpg`、`.jpeg`、`.gif`、`.bmp`、`.webp`、`.tif`、`.tiff`、`.txt`、`.htm`、`.html` 的文件，不区分大小写。入选后再按内容识别。无后缀或其他后缀的文件会列为跳过，不解压、不占用 20 个文档名额。可以单独导入这些文件，让应用直接检查内容。

ZIP 文件名标明 UTF-8 时严格按 UTF-8 解码。未标明时优先使用有效的 UTF-8，否则按 CP437 解码。

每个 ZIP 最大 50 MB，最多 200 个条目（含目录和不支持的文件）、20 个待转换文档，解压总量上限 200 MB。声明总量或数量超限、加密、符号链接或不安全路径会导致整包拒绝。解压时按实际输出累计，失败条目也占用预算。

单条超过 50 MB、目录、系统文件、嵌套 ZIP 和不支持的格式会列出跳过原因。损坏条目单独报错，继续处理预算内的其他文档。保存名带有归档和条目的序号，便于区分同名结果。

文件类型主要由内容判断。转换后请检查警告，尤其注意截断、缺失的图片和识别错误。涉及附件时，下载并一起保存压缩包中的 Markdown 与资源目录。

## 保存位置

Android 默认把文件写入 `Download/WenZhuanMD`。在「设置 → 保存位置 → 选择目录」中用系统选择器授权后，Markdown、含图 ZIP、原文副本和诊断日志都保存到该目录。重启后会保留选择，取消选择不改变设置。「恢复默认」只影响以后的保存。

Android 11 及以上无法选择内部存储根目录、受限的 SD 卡根目录、Download 根目录、Android/data 或 Android/obb，请选择系统允许的子目录。选择云端提供方时，文件可能由该提供方同步。网页和 PWA 使用浏览器下载设置。

切换目录会释放旧目录的授权。旧文件和历史记录会保留，如需再次访问，可重新选择原目录。目录移走、删除或授权失效时，保存会报错，请重新选择或恢复默认。重名时请以保存提示中的文件名为准。若提示未能清理，请在对应目录核对未完成的文件。

## 离线使用

- **Android 分享**　在其他应用中选择文件，点「分享」并选择「文转MD助手」。支持 PDF、DOCX、XLSX、图片和 HTML，每次 1 至 20 个，每个不超过 50 MB。新分享会替换尚未完成的上一批。如果发送方没有标明支持的文件类型或未提供可读的文件流，请在应用内选择文件。
- **浏览器**　打开网页版，拖放或选择文件。手机也可以把页面添加到主屏幕。若内置浏览器无法选择文档或下载，请改用系统浏览器。
- **本地文件**　保留 `index.html` 及同级资源目录。双击页面可以处理文本型文档。使用 OCR 时请通过本地 HTTP 服务或网页版打开，浏览器对 `file://` 的访问限制可能阻止模型加载。
- **离线缓存**　库和语言包随项目提供。首次使用网页版需加载资源，OCR 语言包按需缓存。计划断网使用时，请先完成一次本地识别并确认离线可用。

## 隐私

默认模式不上传文档。网页加载、缓存应用资源和模型时会访问同源站点。

### 可选的图片 OCR（BYO）

默认使用本地 Tesseract。要使用自己的 OpenAI 兼容视觉服务，在「设置 → 处理 → AI 增强识图」中填写 Base URL（含服务的版本路径）、Model 和按需填写的 Key，保存后打开开关。应用会追加 `/chat/completions`。仅单独导入的图片适用，ZIP 内图片和 PDF 等文档始终在本地处理。

每张图片发送前都会显示目标主机并请求确认。确认后，原图（包括可能含有位置等信息的元数据）只发往指定端点，不跟随重定向。取消或请求失败时改用本地 OCR。关闭开关立即停止后续发送，已经发出的内容无法撤回。

- 推荐 HTTPS。域名和公网必须用 HTTPS。HTTP 仅限内网、回环、链路本地或运营商共享地址的 IP 字面量，图片和 Key 会以明文传输，仅在可信网络中使用。
- 网页端要求服务支持跨域请求（CORS），浏览器也可能阻止 HTTPS 页面访问 HTTP 服务。Android 由原生插件发送请求。
- Android 在本机用系统 Keystore 保护配置。升级后自动迁移旧配置，确认密文可读后删除网页存储中的旧值。若迁移失败，旧值可能仍为明文，识图暂时改用离线模式。请先重启重试。密钥失效或配置损坏时，可清除后重新填写。
- 网页和 PWA 在当前来源的 `localStorage` 中保存配置，Key 未加密。两端保存后最多显示末四位。关闭开关会保留配置，共享设备用完请点「清除配置」。同一端点留空会保留 Key。切换预设会保留尚未保存的输入。更换端点（包括协议、端口或路径变化）时，请在保存前核对新目标。取消不会改变原配置，确认后需手动开启，留空不会带上原 Key。
- Key 会去除首尾空白。请只在密钥栏粘贴 Key。若模型名等于 Key，或地址中出现完整的较长 Key，应用会阻止保存。若识别正文包含完整的非空 Key，应用会丢弃该正文并改用本地 OCR。此检查无法识别变形后的凭据。

## 开发与验证

项目使用 Node.js 24 或更高版本。在已准备好依赖和浏览器的环境中运行以下命令。依赖版本见 `package-lock.json`，干净环境可用 `npm ci` 安装。

```sh
npm run build
npm run lint
npm run metrics
npm test
```

- [架构与接口](docs/architecture.md) 说明解析流程。应用源文件在 `src/`，构建生成 `index.html` 与 `www/`，Android 工程在 `android/`。
- [测试契约](tests/CONTRACT.md) 记录格式断言和边界用例。[外部文本语料](tests/data/corpus/) 包含 BLNS。大文件样例在本地另行准备，配置 `DOC2MD_BIG_FIXTURES` 后运行 `npm run test:fixtures`。
- [工程笔记](docs/DEV-NOTES.md) 汇总常见问题。[设计决策](docs/design-decisions.md) 说明离线资源、解析和预览的取舍。
- [隐私检查](.githooks/README.md) 说明公开规则与维护者检查的区别。[发布清单](docs/RELEASE-CHECKLIST.md) 和 [版本记录](docs/RELEASE.md) 用于核对交付物。

## 许可

项目代码采用 [MIT 许可](LICENSE)。第三方库、语言数据、字体与图标按各自许可分发，详见[依赖许可](docs/licenses.md)和[第三方声明](THIRD-PARTY-NOTICES.md)。

**English summary** — Convert PDF, DOCX, XLSX, images, text and HTML to Markdown on your device. Select or drop a single-level ZIP to convert its documents individually. ZIP entries are screened by extension before extraction, then identified by content. Files with missing or unlisted extensions are skipped. Import those separately. Local OCR is the default and is always used for images inside ZIPs. Sending a standalone image to a configured OCR service requires opt-in and confirmation for each image.
