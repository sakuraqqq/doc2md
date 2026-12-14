# doc2md — 文档一键转 Markdown（本地 · 离线 · 默认零外发）

<p align="center">
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-green.svg"></a>
  <a href="https://github.com/sakuraqqq/doc2md"><img alt="stars" src="https://img.shields.io/github/stars/sakuraqqq/doc2md.svg"></a>
  <a href="https://sakuraqqq.github.io/doc2md/"><img alt="demo" src="https://img.shields.io/badge/demo-online-blue.svg"></a>
  <a href="https://sakuraqqq.github.io/doc2md/manifest.json"><img alt="pwa" src="https://img.shields.io/badge/PWA-installable-blueviolet.svg"></a>
</p>

> 参考 Microsoft MarkItDown 的「文档 → Markdown」思路，做一个**纯前端网页版**：单目录离线（`index.html` + `vendor/` + `langs/`，双击即用）、断网可用（PWA 缓存全功能）、可装到手机主屏，默认在你的浏览器本地转换。
> 仓库：<https://github.com/sakuraqqq/doc2md>（v1 阶段）。

## 一句话

把 **PDF / DOCX / XLSX / 图片(OCR) / TXT·HTML** 五种文件拖进网页，默认在本地转成干净的 Markdown——**文件不上传任何服务器，断网也能用，手机可「添加到主屏幕」当 App 用**。

## 界面预览

![doc2md 界面（桌面）](assets/screenshot.png)

> **演示动图**：本工具核心操作（拖放 / 点击选择文件 → 转换 → 复制 / 下载 .md）均为浏览器直觉操作，暂不提供演示 GIF（2026-09-04 拍板）。真实转换示例见上方 `assets/screenshot.png`。

## 为什么做

- 市面上的转换工具大多要上传文件、注册账号或装 Python 环境；MarkItDown 是 CLI/服务端思路，网页版体验友好但基本都走云端。
- 大多数「文档转 Markdown」网页版要么在服务器转（有隐私风险），要么依赖 CDN（断网即废）。
- **与同类工具的实测对比**（同批样例、输出逐字符比对，判定准则先声明后判分）：MarkItDown → `docs/doc2md-vs-markitdown-对比报告-2026-09-13.md`；pdf-inspector（MIT，浏览器 WASM 路径）→ `docs/doc2md-vs-pdfinspector-对比报告-2026-09-14.md`。结论：**取值三方一致**，差异集中在段落与标题的组织方式（docx 表头语义 / xlsx 值保真 / 图片离线 OCR 三项本项目占优；**PDF 段落边界与标题识别登记为我方待改进项**）。
- 本项目把这两条路都堵上：**默认零外发 + 单目录离线（index+`vendor/`+`langs/`，同源分文件）+ PWA 离线缓存**，`index.html`（约 102KB 构建产物——应用逻辑 bundle 约 64KB + 模板壳）+ 本地库文件就是一个完整的工具。

## 功能一览（v1）

| 输入 | 转换器 | 状态 v1 | 说明 |
|---|---|---|---|
| TXT / HTML | 内置文本 / HTML→MD | ✅ | 自动识别 BOM / UTF-8 / UTF-16 |
| DOCX | mammoth → HTML → Markdown | ✅ | 标题/列表/**GFM 表格**/加粗等（T-5 拍板：保留表格） |
| .doc（Word 97-2003 二进制） | 不支持（友好指引） | ❌ | 已知限制：老版二进制 .doc 请用 Word/WPS 打开后**另存为 .docx** 再转换（v0.1.2 起识别 OLE2 魔数并给出指引，见契约组 O） |
| PDF | pdf.js + tesseract.js OCR | ✅ | 文本层直取；扫描页/无文本层自动 OCR 降级（eng+chi_sim）｜**注意：OCR 需 http 服务（线上/本地）或在线打开；file:// 直开双击下 OCR 不可用——但文本层页不受影响（质量门未过的页保留原文本层 + 提示，v0.1.2），扫描页跳过并提示**——其余格式（PDF 文本层/DOCX/XLSX/TXT·HTML）file:// 双击可用｜已知限制：PDF 表格/竖排布局拍平为文本行（文本层无结构信息），数字字符偶有间隙误判（如 `0103401 2`）不影响可读性；连续空格折叠为单个（ASCII art/代码缩进丢失——第七轮 §2.5）；竖排/旋转文本未计算变换矩阵，run 定位与空格判定可能偏差（第七轮 §2.6）；多栏文档同行混排未做栏切分（第七轮 §2.1，v2 候选）；**图片型 PDF（PPT 导出为图片/扫描件，无文字层）自动走 OCR——中文词间空格已合并（2026-09-09 起），但仍有误识字，建议优先用保留文字层的导出方式** |
| XLSX | 内置流式解析（read-excel-file 兜底） | ✅ | 多 sheet → GFM 表格；**日期格式化**（numFmt 日期样式序列号 → `YYYY-MM-DD`、`t="d"` ISO 日期截断到天）；千分位/百分比等数字样式按原值输出；前 1000 行/前 5 个 sheet 截断提示｜**已知限制（用户拍板接受）**：超大共享字符串表（>4MB）文档走库回退（大表全量解析较慢，如 18s 级案例），常用规模走流式自解析 |
| 图片（PNG/JPG/…） | 默认 tesseract.js，可选 BYO | ✅ 本地模式 | 本地 OCR 使用 eng+chi_sim（LSTM 量化，语言包 `langs/` 同源懒加载）｜**v0.1.6/v0.1.7 起**：长边 >1500px 的大图先等比缩小再识别（只缩不放，更准也更快）；OCR 版面模式固定为「自动版面分析」，**且结果不理想时自动把图顺时针转 90° 重试一次、取更好的那个** —— **横拍/竖拍的整页文档两个方向都能读出**（实测 10 行中文页：正立 / 顺时针 90° / 逆时针 90° 三态均命中 118/123；坏例耗时约 1.75×）｜**已知限制（真机验收 2026-09-15）**：① **手写内容读不出**（手填数据表全败）；② **照片里的表格不保留表格结构**（值大多能读出，但不输出 GFM 表格）；③ **行内公式与示意图内部标注**读不出；④ 形近字偶有误识（如「覆盖」→「才盖」）；⑤ **关键数字请核对原图**——实测个案同一张样张 8 处数值全错；拍摄质量（光照/反光/倾斜/分辨率）直接决定准确率 |
| PWA | manifest + service worker | ✅ | 添加到主屏（standalone）+ 离线缓存（SW precache + 离线回退） |

全部库（mammoth / pdf.js / tesseract.js / read-excel-file）与 OCR 语言包为**同源分文件**（`vendor/` + `langs/`，`index.html` 约 102KB 构建产物——应用逻辑 bundle 约 64KB + 模板壳）；worker/WASM 本地 blob——无任何 CDN 引用。

## 为什么这么定（口径）

- **默认零外发**：常规转换在本地浏览器完成，不上传任何文件/数据；worker 的 `fetch`/`importScripts` 被拦截到本地 blob（决策史 DD-4），语言包 `langs/` 同源懒加载（DD-14）；任何网络能力需在 README + 审查清单显式声明后才可加。
- **不信任扩展名**：按 magic bytes 嗅探（docx=zip+word/、pdf=%PDF、xlsx=zip+xl/…），扩展名只作辅助。
- **范围控制**：v1 只做 5 类格式；音频转录、EPUB、PPTX 等 v2 再议。
- **PWA 先行，Capacitor 后置**：手机体验先走零打包成本的 PWA（已验证离线）；原生套壳（Capacitor）只做了可行性记录（见 `docs/architecture.md` §8.4），是否做待 PWA 上线后按反馈拍板。
- **可追溯**：每版本的契约测试、决策史、发布记录、大小 + SHA256 全留存（见 docs/）。

## 怎么用

**桌面**：打开 <https://sakuraqqq.github.io/doc2md/>（发布后生效；发布前双击 `index.html` 即可）→ 拖入文件或点「选择文件」→ 预览 Markdown → **复制** 或 **下载 .md**。可选多文件（逐个转换）。

**手机（PWA）**：浏览器打开页面 → 菜单「添加到主屏幕」→ 以独立窗口启动（standalone）；首次在线打开后，后续**离线也能打开并使用**（Service Worker 缓存了应用本体；转换本身全程本地，断网不影响）。

> **手机上的浏览器选择与三条已知限制（真机验收 2026-09-15 / 09-17 实测）**：**不推荐 Chrome** —— 它的文件选择器在应用声明了 `accept`（含图片类型）时会**丢掉「文件」入口**，只能从相册/图片里选，无法选 PDF/DOCX/XLSX（系统自带浏览器实测正常，可正常进入文件管理选任意类型）。三条限制：① **部分定制 Android 系统的 Chrome/Edge 没有「文件」入口**（成因同上，换用系统自带浏览器即可）；② **部分国产定制 ROM 的文件选择器不支持多选** —— 此时请逐个添加文件（应用本身支持多文件，逐个添加同样可用）；③ **聊天 App 内置浏览器（宿主 WebView）**：从微信/钉钉里点开链接时，选择器由宿主提供、**通常只给「照片和视频」** —— 微信内置**只有相册**；钉钉内置**「上传文件」是灰色不可点的**，且在钉钉内置里点「下载 .md」**可能没有任何反应**（真机实测）。⇒ 遇到 ③ 请点右上角 **「⋯ → 在浏览器打开」**，转到系统浏览器/夸克后再选文件（**QQ 内置实测正常**，可作对照）。**另**：Web Share（系统分享面板）在实测的各家手机浏览器上均不可用，故导出仍以「复制 / 下载 .md」为准。

> 手机适配：拖放区 ≥300px 大触控面、按钮/触控目标 ≥44px、字号 ≥12px、文字对比度达 WCAG AA（≥4.5:1）——见 `tests/pwa-audit.mjs`。

### 可选的图片 OCR（BYO）

默认使用本地 Tesseract。要使用自己的 OpenAI 兼容视觉服务，在「设置 → 处理 → 图片 OCR」中填写 Base URL（含服务的版本路径）、Model 和按需填写的 Key，保存后打开开关。应用会追加 `/chat/completions`。仅单独导入的图片适用，PDF 等文档仍在本地处理。

每张图片发送前都会显示目标主机并请求确认。确认后，原图（包括可能含有位置等信息的元数据）只发往指定端点，不跟随重定向。取消或请求失败时改用本地 OCR。关闭开关立即停止后续发送，已经发出的内容无法撤回。

- 推荐 HTTPS。域名和公网必须用 HTTPS。HTTP 仅限内网、回环、链路本地或运营商共享地址的 IP 字面量，图片和 Key 会以明文传输，仅在可信网络中使用。
- 网页端要求服务支持跨域请求（CORS），浏览器也可能阻止 HTTPS 页面访问 HTTP 服务。Android 使用内置的 CapacitorHttp。
- 配置保存在当前来源的 `localStorage`，Key 未加密，界面仅显示末四位。共享设备请用「清除配置」。更换端点时请重新输入 Key。

## 目录结构

```
doc2md/
├── index.html              # 构建产物（≈102KB / 104,064 B：应用逻辑 bundle ≈64KB（注册表/嗅探/UI/挂钩）+ 模板壳；库全部同源分文件引入）
├── manifest.json / sw.js   # PWA：安装清单 + 离线 Service Worker（v3→v4：precache 应用外壳，OCR 大资源运行时缓存）
├── icons/                  # PWA 图标（192/180/512/512-maskable，tools/gen-icons.mjs 生成）
├── vendor/                 # 库同源分文件（mammoth/pdf.js/tesseract/core/read-excel-file；构建件+审查用）
├── langs/                  # OCR 语言包（eng/chi_sim，同源懒加载；SW v4 运行时缓存——首次 OCR 后入缓存）
├── tools/
│   ├── embed-bline.mjs     # 单文件组装（历史：B线资源嵌入；DD-7——T9′ 拆分后仅存档，默认拒绝执行，须 --force）
│   ├── gen-icons.mjs       # PWA 图标生成（零依赖）
│   ├── gen-sample-image.ps1# 契约样例图片生成（Windows GDI+，固定资产）
│   └── verify-ocr.mjs      # 离线 OCR 实证（npm run verify:ocr）
├── tests/
│   ├── CONTRACT.md         # 契约即规格（断言清单/拍板点 T-1~T-5）
│   ├── contract_v1.test.mjs# 契约测试（C/M 组）
│   ├── pwa-audit.mjs       # PWA/手机适配静态验收（48 项）
│   ├── gen-samples.mjs     # 固定样例生成（字节锁于 data/manifest.json）
│   └── data/               # 脱敏样例（sample.* + real-* 真实样例）
├── docs/
│   ├── architecture.md     # 架构与转换器接口契约（§8 PWA 与手机适配）
│   ├── design-decisions.md # 决策史（DD-4~12：OCR blob 化/样例覆盖事故/单文件陷阱…）
│   ├── licenses.md         # 复用库许可核对表（逐库一手证据）
│   └── DEV-NOTES.md        # 工作流程日志
├── .github/workflows/deploy-pages.yml  # GitHub Pages 自动部署（照 <项目B> 同款）
├── LICENSE                 # MIT
├── AGENTS.md               # 本项目协作纪律
└── doc2md-项目规划与指令.md # 立项规划文档
```

## 测试与质量

- **契约测试**（`tests/CONTRACT.md`，断言即规格）：固定样例 `tests/data/`，断言「关键内容存在 + 无 console error + 转换 <500ms + 桌面/手机 390×844 双视口」。当前：B 组（样例字节锁/格式特征）全绿；C 组（6 用例×双端，含 docx GFM 表格 C6）与 M 组（手机视口 UI 链路）在**宿主浏览器独立验收全通**（QA t12：6 类样例令牌全命中、零外发请求、docx 输出标准 GFM 表格）。运行：`npm test`（需可启动浏览器的环境）；无浏览器时可用 `npm run test:direct`——**注意：test:direct 仅不含浏览器依赖的静态组（A/B/H）可跑**，其余组（C/D/E/F/G/I/J/K/L/M）需浏览器环境。
- **PWA 静态验收**：`node tests/pwa-audit.mjs` —— 48/48（manifest 字段、图标尺寸、SW 语法与策略、触控/字号规格、WCAG 对比度 11 组全部 ≥4.5:1）。
- **离线 OCR 实证**：`npm run verify:ocr` —— 语言包离线识别契约样例，置信度 93%。
- **外部语料**：BLNS（Big List of Naughty Strings，MIT，@ db33ec7）入库 	ests/data/corpus/——「QA 工程师走进酒吧」的正式版破坏性字符串语料；契约组 N 做静态完整性（大小/SHA/脏字符串）+ 浏览器 TXT 全量转换冒烟（实测约 24ms）。
- **决策史**（`docs/design-decisions.md`，真实案例）：OCR 引擎全 blob 化（DD-4）、tessdata 选型（DD-5）、契约样例被覆盖事故与字节锁（DD-3/T-3）、点阵字体 OCR 无解 → 真实字体拍板（DD-6/DD-8/DD-10）、单文件组装脚本陷阱（DD-7）……
- **独立验收**：换环境/换数据重跑（`real-*` 真实样例入库登记）；第三方（第二个模型/视觉模型）只报告不修改；发布前全量回归（见发布核对清单）。

## 许可与合规

- 本项目自身：**MIT**（`LICENSE`）。
- 第三方图标与声明：见 `THIRD-PARTY-NOTICES.md`（Lucide `settings` 图标，ISC 许可）。
- 复用库逐个核对（**全部宽松许可、可商用**，一手证据见 `docs/licenses.md`）：mammoth 1.12.2（BSD-2-Clause）· pdf.js 3.11.174（Apache-2.0）· tesseract.js 6.0.1（Apache-2.0）· tesseract.js-core 6.0.0（Apache-2.0）· tessdata eng/chi_sim 4.0.0_best_int（MIT，上游 Apache-2.0 数据）· read-excel-file 5.8.7（MIT）· markitdown（MIT，仅参考不打包）。
- **分发义务**：内联文件头部注释保留各库版权声明；Apache-2.0 库的分发物附许可证文本副本（licenses.md 执行清单，公共发布前复核一遍）。
- **默认零外发**。本地转换时文件不出设备。可选的图片 OCR 例外见上文。

## 开源配置（Topics，发布时设置）

`doc2md` · `doc-to-markdown` · `pdf` · `docx` · `xlsx` · `ocr` · `offline` · `pwa` · `single-file` · `web-app`

## 发展规划

阶段 0 立项 ✅ → 阶段 1 网页版 MVP ✅ → 阶段 2 契约测试与质量 ✅ → **阶段 3 GitHub Pages 发布 ← 当前** → 阶段 4 手机 App（PWA ✅；Capacitor 待拍板）→ 阶段 5 开源曝光（README 终极版/博客，见 `doc2md-项目规划与指令.md`）。

---

**English summary**: **doc2md** converts **PDF / DOCX / XLSX / images (OCR) / TXT·HTML** to clean Markdown entirely **in your browser** — a single-directory offline package (`index.html` + `vendor/` + `langs/`, same-origin files, no CDN, no server), plus **PWA support** (add to home screen, service-worker offline cache, standalone window). **No file ever leaves your device.** v1 covers all five formats (mammoth for DOCX with GFM tables, pdf.js + tesseract.js for PDF/OCR, read-excel-file for XLSX). Quality gates: contract tests with byte-locked samples and dual viewports, a 48-item PWA/accessibility audit, and offline OCR verification (93% confidence). Licensed **MIT**; all bundled libraries are permissively licensed (see docs/licenses.md).
