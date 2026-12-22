# docs/RELEASE-CHECKLIST.md — doc2md v1 发布核对清单（D线产物，T6′）

> **红线：发布动作人执** —— git push / tag / gh release / GitHub 网页设置**全部在用户终端执行**；AI 只准备到物料就绪 + dry-run 清单。
> **版本规范**：先 commit 版本 bump → 再 tag（顺序反了 tag 指错 commit）；push **只推本版本**；**禁用 `--tags`**（会带历史脏 tag）。
> 交接口径：复跑验证（npm test / pwa-audit / verify:ocr）在**可启动浏览器的环境**（用户机/CI）执行——本工作区沙箱禁浏览器 spawn（C/M 组以宿主浏览器验收的等效证据见 CONTRACT.md §7 与 design-decisions.md 附录）。

## 0. 发布前物料核对

- 日常全量看 PR CI 的 `npm test -- --test-reporter=tap`，按 `docs/BASELINE.json` 的 `ci_clean_checkout` 对账。组 Y 固定跳过。与 CI 比较时另确认 B5、C2 的私有论文未提供。
- 核对大文件转换时，本机运行 `npm run test:fixtures`。可用 `DOC2MD_BIG_FIXTURES` 指定四档文件所在目录，见 `tests/CONTRACT.md` 组 Y。命令单独核对 `local_with_fixtures`，缺件、跳过或计数不符均失败。不得上传夹具或把结果并入 CI 总数。

| 项 | 状态 | 位置/说明 |
|---|---|---|
| LICENSE（MIT） | ✅ 就绪 | 根目录 `LICENSE` |
| README 终稿（中英 + 功能 + 口径 + 截图 + 测试 + 许可 + 发展） | ✅ 就绪 | `README.md`；截图 ✅ `assets/screenshot.png`；演示 GIF **已拍板不做**（拖放/上传为直觉操作，2026-09-04） |
| GitHub Pages workflow | ✅ 就绪 | `.github/workflows/deploy-pages.yml`（照 <项目B> `deploy-pages.yml` 同款；纯静态零构建；Workflow 跑在 checkout 干净树上，`.gitignore` 已排除 node_modules/.tmp/.npm-cache，不会上传 Pages） |
| `.nojekyll` | ✅ 就绪 | 根目录（Pages 免 Jekyll 处理） |
| 契约测试 | ✅ **254/254**（2026-09-16 实跑） | `npm test`：全量 **256 tests / 254 pass / 0 fail / 2 skip**（含组 T 产物一致性、组 W OCR 输入质量、组 X 方向重试、**组 S S4-8..S4-16 编码判据门**、**组 U U9（P1 行内顺序缩放，含负对照必红）**）；B/C/M 组真实浏览器/手机视口断言全绿；skip = `real-cid-paper`（第三方样例不入库） |
| 产物一致性（本地防线，v0.1.3 纳入） | ✅ 新增 | 契约组 **T**：现场重建产物并比对字节，不一致即 FAIL（治「只改 src 忘 `npm run build` → 本地对着旧产物假绿」）；CI 另有 build-consistency 步骤 |
| 依赖体检（交付面） | ✅ 已制度化（2026-09-16） | `node tools/audit-delivery.mjs`（CI 已接入：只看 `vendor/`+`langs/` 用到的运行时依赖，**未豁免 high/critical 即红**；豁免须写理由 + 日期）；`.github/dependabot.yml` 负责工具链自动 PR；**运行时库升级走人工批次**（重打包 vendor + 许可复核 + `CACHE_NAME` bump + 契约 + 等价性台） |
| 部署白名单 smoke（v0.1.3 纳入） | ✅ 新增 | `node tools/deploy-smoke.mjs _site`：按「引用即必需」核对 index.html / sw.js 同源引用 + 必需顶层文件/目录（治 cp 白名单静默漏发）；实测正例 PASS、负例 exit 1 |
| PWA 静态验收 | ✅ 48/48 | `node tests/pwa-audit.mjs`（manifest/SW/图标/触控/对比度 WCAG AA） |
| 离线 OCR 实证 | ✅ PASS | `npm run verify:ocr`（置信度 93%，HELLO/DOC2MD/2026 全命中） |
| OCR 语言包（T8′ 懒加载） | ✅ 就绪 | **`langs/` 目录必须随 index.html 发布**（eng/chi_sim.traineddata，同源懒加载，DD-14；**缺它则 OCR 功能失效**——上次 16.4MB 单文件已不含语言包） |
| 隐私审查（人工项，2026-10-23 补） | ⬜ 每次发布 | ① `node tools/privacy-gate.mjs --all`（形状规则全量体检）；② 私有 denylist 命中 0（本地 `.私档/隐私-denylist.txt`；CI 用 repository secret `PRIVACY_DENYLIST`）；③ **人工**复核样例/来源描述：不得出现第三方论文题目、作者姓名、单位、联系方式，只写「第三方论文/数据（未授权，不入库）」；④ 注释 / 提交信息 / 文档脚注同样算公开面（全局 AGENTS 隐私 §2.0） |
| SW 缓存版本（CACHE_NAME） | ✅ 硬检查 | **改了 `vendor/` 或 `langs/` 任何文件 → 必须 bump `sw.js` 的 `CACHE_NAME`**（资源走 cache-first，忘 bump = 老用户「新 index + 旧库」混搭；H3 断言锁版本号；2026-09-08 第六轮审查 §3.4 补入） |
| 决策史 | ✅ 就绪 | `docs/design-decisions.md`（DD-4~12 真实案例：OCR blob 化/样例覆盖事故/单文件组装陷阱…） |
| 许可表 | ✅ 就绪 | `docs/licenses.md`——8 库全部宽松（MIT/Apache-2.0/BSD-2），可商用；**Apache-2.0 义务：发布物附许可证文本副本 + 版权声明（licenses.md §2 执行清单，公开前逐条复核一遍）** |
| 在线体验链接 | ⬜ Pages 发布后可访问 | README 已写 `https://sakuraqqq.github.io/doc2md/`（占位） |
| Topics | ⬜ 网页设置 | README「开源配置」：doc2md · doc-to-markdown · pdf · docx · xlsx · ocr · offline · pwa · single-file · web-app |

## 1. 仓库创建（用户 GitHub 网页操作）

1. 新建 GitHub 仓库 `sakuraqqq/doc2md`（public，不勾 README/gitignore/license——本工作区已有）。
2. `Settings → Pages → Source: GitHub Actions`（部署走 workflow）。
3. `About`：一句话描述 + 网站 URL + Topics（上表）。

> **Pages 部署触发口径（2026-09-16 用户拍板 ②，契约组 H15 守卫）**：`deploy-pages.yml` **只在推 tag 时部署**（`on.push.tags: ['v*']`）+ 手动 `workflow_dispatch` —— **push main 不再上线**，以此保住「**线上 == 发布物**」这条核对口径（反例见 `docs/DEV-NOTES.md` 2026-09-16「依赖 PR 落地批」：push main 曾让线上变成 121,406 B 的 main 构建，而 v0.1.9 发布物是 121,229 B）。想提前把未发版改动上手机试 → Actions → `deploy-pages` → **Run workflow**（可指定 ref）。

## 2. 版本与 git 规范（用户终端执行，顺序不可换）

```bash
# ① 版本 bump（v1 候选 0.1.0 → 0.1.1；先改后提交）
#    package.json "version": "0.1.0" → "0.1.1"；index.html footer「v0.1」字样同步（如涉及）
#    ⚠️ 本项目实测：用 `npm version <ver> --no-git-tag-version` 一次改对 package.json + package-lock.json（不动 git tag）
# ② 发布前核【部署白名单】—— ⚠️⭐ 必须在推 tag 【之前】（2026-10-05 事故：漏这步 ⇒ 线上冻结 19 天 11 小时）
#    node tools/check-pages-allowlist.mjs
#    期望输出：白名单实测 = ["branch:main","tag:v*"]  ⇒ ✅ 通过（exit 0）
#    ⚠️ 本件【需联网 + 需 gh 已认证】（不在 CI 里跑）；红则先修白名单，⛔ 不要先推 tag
#    为什么：能不能部署由【两处】共同决定 —— workflow 触发条件 + 环境的部署白名单；
#      09-16 只改了前者 ⇒ tag 部署每次被拒，而 CI 全绿、全部守卫 exit 0（无门禁能发现）

git add -A
git commit -m "release: doc2md v0.1.1"
git tag v0.1.1                     # ③ 先 commit 后 tag

# ④ push：只推本版本，禁用 --tags（避免历史脏 tag 混入）
git push origin main
git push origin v0.1.1             # 单独推 tag —— ⚠️ **这一步同时触发 Pages 部署**（H15 口径：仅 tag 部署）

# —— dry-run 验证（正式 push 前先 dry-run）——
git push --dry-run origin main
git push --dry-run origin v0.1.1
```

> ⭐ **APK 侧版本（卡 013 立落点 · 卡 048 改口径 = 单源推导）—— ⚠️ 发 APK 前【必跑】这条**：
> ```bash
> node tools/apk-version-check.mjs      # ⭐ 本机构建 APK（gradlew assembleDebug）之后跑
> ```
> - **两条轴都已单源**：`versionName` **与** `versionCode` **都**从 `package.json` 的 `version` 派生
>   （`build.gradle` 的 `doc2mdPkgVersion` → `doc2mdVersionName` / `doc2mdVersionCode`；读失败**抛错**、⛔ 不回落 `"1.0"`）。
>   `versionCode` 公式 = **`major*10000 + minor*100 + patch`**（每段 ≤ 99）—— 例：`0.1.10` ⇒ **110** · `0.2.0` ⇒ 200 · `1.0.0` ⇒ 10000。
>   ⛔ **不再有人工维护的第二个数**（原硬编码 `versionCode 2` 已废）。
> - ⭐ **为什么必须写进本清单**：该守卫**进不了 CI** —— 输入是 **gitignored** 的 `build/intermediates/`，
>   且本仓 CI 不装 Android SDK ⇒ ⛔ "记得就跑" = 等于没有 ⇒ **只能靠本清单**。
> - ⭐ **它同时防两种失效**：**R2-a** = 产物侧读回的 `versionCode` 必须 == `f(package.json.version)`
>   （抓"没接上 / 读错 / Gradle 缓存旧值"）；**R2-b** = 本版 `versionCode` 必须 **严格大于上一个 tag** 的
>   （用 `git show <prev tag>:package.json` 推导上一版）—— **R2-b 才是真正防"忘了 bump `version`"的那条**。
> - ⚠️ **同一版本重发**（改 bug 不 bump）⇒ `versionCode` 不变 ⇒ **不会被识别为新版本** ⇒
>   **约定：重发必须 bump `version`（补丁位，语义化版本的正常做法）**。
> - ⚠️ **不递增的后果**：覆盖安装 `INSTALL_FAILED_VERSION_DOWNGRADE`（⚠️ **通识，本轮未读到官方原文**；
>   卡 013 已用真机**实测反证**一次：装完新包后 `install -r` 装回旧包 ⇒ 必失败）。

> ⭐⭐ **APK 侧「产物同源 + 二进制白名单 + 体积上限」（卡 052 / 卡 098 A4）—— ⚠️ 发 APK 前【必跑】这条**：
> ```bash
> node tools/apk-artifact-check.mjs android/app/build/outputs/apk/release/app-release.apk
> ```
> - **三条判据**：① 从 **APK 内**解出 `assets/public/index.html` 与仓根 `index.html` 比字节 + SHA256；② 包内 `lib/**` 与 `assets/ocr/**` 条目 + 每项 size 与冻结基线（`FROZEN_NATIVE_ENTRIES` = 0 条）逐项一致（挡住本机残留 `.so`/`.ort` 或依赖悄悄带进新原生库）；③ release APK 体积 ≤ **25 MB**（`26,214,400 B`）。
> - **三态退出码**：`0` = 同源且白名单/体积通过 · `1` = 不同源或白名单/体积违规（真红）· `2` = **未验**（没给 APK ⇒ ⛔ **不是通过**）。
> - ⭐ **为什么必须写进本清单**：输入是 **APK 文件本身**，本仓 CI **不构建 APK** ⇒ ⛔ "记得就跑" = 等于没有
>   ⇒ **只能靠本清单**（与上面 `apk-version-check` 同理）。
> - ⭐ **它守的是什么**：`capacitor.config.json` 的 `webDir = "www"` ⇒ **打进 APK 的是 `www/`**。
>   若 `npm run build`（写仓根）与 `npx cap sync`（拷 `www/`）之间漏了一步，**APK 里就是旧的 web 产物** ——
>   ⚠️ **2026-10-10 实测正是如此**：`v0.1.11` 的 release APK 里是 **`v0.1.10`** 的产物（差 **2,780 B**），
>   而**当时没有任何门禁能发现**（⇒ 卡 052 落了两道守卫：本步 + `npm run build` 的构建内自证）。
> - ⭐ **配套（构建侧，已在必经路径上自动跑）**：`npm run build` 现在**同时写仓根与 `www/`**，
>   并在结束时**从磁盘读回**两处比 SHA256，不等即非零退出 ⇒ 正常情况下本步应当**天生绿**；
>   它红 ⇒ 说明有人**手工动了 `www/`**、或绕过了 `npm run build`（⛔ 别手工改 `www/`，它是产物）。

> ⭐⭐ **release APK 云端 CI 构建路径（推荐，卡 098 · 2026-12-13）—— 干净检出出包，Release 仍由维护者终端执行**：
> - **一次性前置（用户操作，不经 AI）**：先完成签名密钥离线加密备份（Secrets 只写不可读，不是备份），再在 GitHub `Settings → Secrets and variables → Actions` 配置 4 个 Repository Secrets：
>   - `ANDROID_KEYSTORE_BASE64`（密钥库文件 base64 编码）
>   - `ANDROID_KEYSTORE_PASSWORD`
>   - `ANDROID_KEY_ALIAS`
>   - `ANDROID_KEY_PASSWORD`
> - **触发**：推送 `v*` tag 自动触发 `.github/workflows/release-build.yml`，或手动触发：
>   ```bash
>   gh workflow run release-build.yml -f ref=v0.2.3
>   gh run watch
>   ```
> - **CI 内自动执行**：干净树自证（`jniLibs/` / `assets/ocr/` / `keystore.properties` 均不存在）→ 固定 Node 24 + JDK 21 + Android SDK 36 / build-tools `36.0.0` → `npm run build` + `npx cap sync android` → Secrets 解码密钥库到 `$RUNNER_TEMP`（环境变量传参，不写工作树，`if: always()` 即删）→ `./gradlew assembleRelease` → `apksigner verify`（只输出证书 SHA-256 指纹，不打 DN）→ `apk-version-check` → `apk-artifact-check`（含 `lib/**` & `assets/ocr/**` 白名单与 ≤ 25 MB 兜底）→ `upload-artifact`（`doc2md-<tag>-vc<versionCode>-release-apk`，含 `app-release.apk` 与 `SHA256SUMS.txt`）。
> - **维护者终端发布（人执）**：
>   ```bash
>   gh run download <run-id> -n doc2md-v0.2.3-vc203-release-apk -D ./release-dl
>   # 核对 SHA256SUMS.txt 与日志证书 SHA-256 指纹前缀
>   gh release create v0.2.3 ./release-dl/app-release.apk --notes-file docs/release-notes-v0.2.3.md
>   ```
>
> ⭐ **release APK 本地构建路径（回退保留，卡 049 · 云端不可用时使用）—— ⚠️ 以下步骤由【用户在本机终端】执行**：
> ```bash
> # ① （可选，仅"本地发布"需要）放置签名配置 android/keystore.properties
> #    ⚠️ 该文件**永不入库**（.gitignore 已拦）；键名如下，**值由你填**：
> #      storeFile=<密钥库路径>
> #      storePassword=<…>
> #      keyAlias=<…>
> #      keyPassword=<…>
> #    ⛔ **路径本身也是秘密**（卡 049 用户口径）：建议密钥库放在**仓库之外**，storeFile 写**绝对路径**
> #       ⇒ 连"仓库里/旁边有密钥库"这件事都不暴露；路径与口令一律**不要**粘进聊天 / 文档 / 回执 / 提交
> #    ⚠️⭐ **前置（2026-10-09 实测）**：`JAVA_HOME` 必须是 **JDK ≥ 21**（本机默认 `jdk-17` ⇒ 报「无效的源发行版：21」✗），
> #       且**先 `.\gradlew.bat --stop`** 再构建（旧 daemon 会带着旧 JDK 继续跑 ✗）
> # ①.5 ⭐ **构建前置（2026-12-12 加，v0.2.2 事故）**：确认 **没有** 本地 OCR 试验残留 ——
> #      `android/app/src/main/jniLibs/` 与 `android/app/src/main/assets/ocr/` 必须**不存在**。
> #      它们虽在 `.gitignore` 里，**Gradle 照样打进 APK** ⇒ v0.2.2 首次释出的包因此多了 45 MB（66,091,772 B）。
> #      检查：`Test-Path android/app/src/main/jniLibs` / `Test-Path android/app/src/main/assets/ocr` 都应为 False；
> #      非空则先移出源树（归档到私档）再构建，构建后用 `apk-artifact-check` 复核。
> # ② 构建：cd android && ./gradlew assembleRelease      （Windows：.\gradlew.bat assembleRelease）
> #    ⭐ 建议连 debug 一起构建（`assembleRelease assembleDebug`）⇒ 版本守卫的**默认落点**（debug 合并 manifest）也是新的 ✓
> # ③ 验签（有密钥时）：<SDK>\build-tools\<ver>\apksigner.bat verify --verbose <apk>
> #    ⛔ **不要用 `--print-certs`** —— 它会打印**证书 DN**（含身份信息）✗（2026-10-09 卡 050 A5 口径）
> # ④ 读元数据：<SDK>\build-tools\<ver>\aapt2.exe dump badging <apk>    # 看 application-label / versionCode
> ```
> - ⭐ **两模式都受支持**（判据 A1）：**有** `keystore.properties` ⇒ 产出**已签名** release APK；
>   **没有** ⇒ **仍能构建**（产物**未签名** + 构建日志明确打印「未配置签名」）——
>   ⚠️ 这条**必须保住**：**F-Droid 用它自己的密钥从源码构建** ⇒ 构建链**不得硬依赖**我方密钥
>   （⛔ 别为了"本地能签"改成硬依赖）。
> - ⚠️ **密钥内容与密钥库路径：一律不入库 / 不入回执 / 不进聊天**（凭据红线）：`.gitignore` 拦
>   `*.jks` · `*.keystore` · `keystore.properties` ✓（含 `android/` 与仓根两处 ✓）。

> **⚠️ v0.1.7 实发踩坑（2026-09-15，写死在此防再犯）**：
> 1. **`gh release create` 需要默认仓库**：未设置时报 `X No default remote repository has been set` 而失败 → 修法 = 加 `--repo <owner>/<repo>`，或先 `gh repo set-default <owner>/<repo>`；
>    也可以**直接网页发**（本项目 v0.1.7 即网页发布，最省事）。
> 2. **`--notes-file` 别指向 `docs/RELEASE.md`**（那是**累积**发布史，会把全部版本贴进 Release 页）→ 用**专用说明** `docs/release-notes-v<ver>.md`（先例：`release-notes-v0.1.1.md`）。
> 3. **网页发布时，tag 必须从下拉里"选中已存在的"**，不要手动输入同名 tag"新建"（可能重复或指错提交）。
> 4. **发布后自测注意 CDN 缓存窗口**：刚推完可能仍拿到旧构建 —— 等几分钟，或带 `?v=<ver>` query 打开。

## 3. 发布后验证（Pages 上线后）

| # | 检查 | 判定 |
|---|---|---|
| 1 | Actions 页 `deploy-pages` 构建绿 | workflow 无红线 |
| 2 | `https://sakuraqqq.github.io/doc2md/` 打开，功能可用 | 首页即应用（根 index.html，无跳转页） |
| 3 | F12 Network：全部请求同源，**零外发**（红线复核，含 SW 预缓存资源） | 列表空/同源 |
| 4 | 手机浏览器：添加到主屏幕 → standalone 窗口；首次在线后断网重开仍可加载（SW 离线） | 安装 + 离线均 OK |
| 5 | 全量回归：`npm test`（C/M 组全绿）+ `node tests/pwa-audit.mjs`（48/48） | 全绿 |
| 6 | 契约样例字节锁复核：`npm run gen:samples` 重跑不产生 diff（覆盖即改口径） | 零 diff |
| 7 | ⭐ **发布闭环回读**：`node tools/verify-release-online.mjs --from-release-md` | **exit 0 = 绿**（线上产物与发布物【逐字节一致】）；⛔ **exit 1 = 红 ⇒ 线上没更新**（查 `deploy-pages` / 环境白名单 / CDN·SW 缓存 / tag 指向）。⚠️ **口径**：线上侧取【原始字节】算 SHA256，⛔ 不得用 DOM 序列化长度之类的不同口径 |

## 4. npm pack 类核对（本项目无 npm 包，等价清单）

- **现值快照（2026-09-19，卡 001-C 起）**：交付物 = **静态站**（`index.html` + `vendor/` + `langs/`(OCR 语言包) + `manifest.json` + `sw.js` + `icons/`——全部同源分文件，T9′）。**具体字节 / SHA / 文件数一律以 `docs/BASELINE.json` 为准**（`released` / `online` / `delivery` 三段；由 `tools/baseline-check.mjs` 按 git blob 与磁盘**现算比对**，漂移即 CI 红）—— 本节**不再缓存**具体数字。`package.json` 保持 `private: true`，**不发布 npm 包**。
- ⚠️ **核对一律以 SHA256 为准（不是字节数）**：页脚版本串 `v0.1.7`/`v0.1.8`/`v0.1.9` **等长** ⇒ **字节数不变而哈希必变**（2026-09-15 曾因此**静默过期**）。
- **历史哈希（保留作历史，勿再当现值引用）**：v0.1.9 = `121,229 B` / `F80E862639708D7C27CCE6C1A3E388298E8ECF01536B6B0F912539BBBE74F04D` · P1 修复态（**未发版**，同 121,229 B）= `9EA390B955BBA9C4E62BD5A58DD78073635575F4779572494C89897D36710A11` · v0.1.8 = `14773E5FFDE3072A33FCD127C1DDA6E8CF739CB8366F4D17BDDED0A5EBF3F178` · S4 批 = `4A15BA51…9EEA6` · v0.1.7 = **120,988 B** / `2EE82D47…1CBB`。
- 等价核对：Pages 部署目录清单（工作流上传根目录；部署后核对 index.html/manifest/sw/icons/vendor/*/langs/* 齐 —— **清单齐备性另有 `node tools/deploy-smoke.mjs _site` 守卫**）、发布记录留存：版本 + 测试结果 + 各产物 SIZE + SHA256（见下方记录区）。
- 若未来发布 npm 包：`npm pack --dry-run --json`（**必须 --json**，plain 输出看不见清单）核对 LICENSE/产物/源码/入口都在清单。

## 5. 观察期

> **性质（2026-09-19 改造）**：观察期**不是等时间，是等信息** —— 唯一目的是**验证【本版改动面】在真实使用下没有回归**。
> **发布冒烟（Pages 可玩 / 手机可用 / 离线）已在 §3 完成，不计入观察期。**

**时长 = 条件触发，不固定天数。** 满足以下**任一**即结束（取先到），并**在记录里写明是哪一种**：

| 结束方式 | 判据 | 记录写法 |
|---|---|---|
| **覆盖** | 【本版改动面】被真实使用覆盖 ≥1 次（须写"改了什么 → 用什么验证的"） | `覆盖结束` |
| **反馈** | 收到 ≥1 条**外部**真实反馈（非自测、非推断） | `反馈结束` |
| **到期** | **最长 3 天** | `到期结束（零反馈）` |

- ⚠️ **`到期结束（零反馈）` = 观察期以「无信息」通过，不是「无问题」通过。** 两者必须分开写，**禁止**写成"观察期通过，无问题"。
- ⚠️ **只观察本版改过的东西**：例 v0.1.9 改 PDF `Tm` 缩放 ⇒ 只观察 ① 行内顺序 ② 行距/分列偏差 ③ 既有正常 PDF 逐字节；**不观察 OCR、不观察 xlsx**。

**分级**：**行为变更 → 走观察期** · **纯文档 / 纯 CI / 纯守卫工具 → 免观察期**。
> 分级与豁免口径**沿用 §3.5**（"每批行为变更至少 1 条 Linux 独立验收" 的同款定义 —— 见 `HANDOFF-主开发线.md` §3.5），**本处不另造一套**。

**并行**：**观察期内默认可继续开工**（提交攒在 `main`），只**不发 tag** —— `deploy-pages.yml` 只在 tag 推送时部署（契约 **H15**）⇒ **线上冻结、main 流动**。
- ⚠️ **配套硬要求（版本标注）**：观察期内每一次实测/取证**必须标注被测版本**：
  - 测**线上**（= 已发布产物）⇒ 结论**可用于关闭本版观察期**
  - 测 **`main` HEAD** ⇒ 结论**不得**当作本版结论（main 已含未发布改动）
  - 记录格式：`被测版本 = 线上 <字节> / <SHA256 前16>` 或 `main @ <SHA>`

> 📌 **本条 2026-09-19 改造（用户拍板）**：**删去原 §5 首句**（把"发布当天就做完的冒烟"塞进观察期、给观察期设 ≥3 天硬地板的那条 —— 与 §3 重复，登记见 §6）。依据 = 历史命中率实读：**5 版中 3 版未走完**（v0.1.4 / v0.1.7 / v0.1.8 均被后版取代），且**时间本身不产生信息**。**§3 的发布冒烟口径不变。**

- **v0.1.9（2026-09-16 发布）**：观察期 **09-16 起 ≥3 天 → 09-19 复盘**；本版修复面 = **PDF 文本空间位移/字号乘 `Tm` 缩放**（治 P1：WPS 系导出 PDF「字符全对、行内顺序错乱、零警告」）。重点观察 ① 手机侧真机 WPS 系 PDF 的**行内顺序**是否确已正常、有无新错序样本 ② `Tm.a ≠ 1` 的学术/打印 PDF 是否出现**新的行距/分列偏差**（本版改动面覆盖 `TD`/`Td`/`TL`/字号）③ 与 v0.1.8 相比**既有正常 PDF 的产物应逐字节相同** —— 除已登记的 `real-cid-paper.pdf`（第三方样例，2026-09-16 用户拍板接受）外，同一文件产物变化一律按回归登记。附注：v0.1.8 观察期 **09-15→09-18 未走完即被本版取代**（P1 缺陷在 v0.1.8 线上真实存在，如实登记）。
  - ⚠️ **本版观察期内的已知漂移（2026-09-16 实测 + 拍板 ②）**：push main 曾触发 Pages 自动部署 ⇒ 线上产物一度变成 main 构建（121,406 B / `18EA70E4…`，行为零变更，两台已证），≠ 本版发布物（121,229 B / `F80E8626…`）。用户当日拍板 **②：`deploy-pages.yml` 改为仅 tag 推送时部署**（契约 **H15** 守卫，已落地）；**处置补充（用户 2026-09-17 拍板）：接受现状** —— 线上保持 main 构建（121,406 B / `18EA70E4…`）直到**下次推 tag 时**被发布物覆盖，**不手动 dispatch**。**本版观察期内的线上实测基准 = 121,406 B / `18EA70E4…`**（不是发布物 `F80E8626…`）。
- **v0.1.8（2026-09-15 发布）**：观察期 **09-15 起 ≥3 天 → 09-18 复盘**；重点观察 ① 线上**编码判定**对**短文件/微损坏文件**的行为（本版修复面：不再整篇 gb18030 改写）② **2 字节单汉字 GBK 边界**（契约 S4-14，已知取舍）是否出现真实用户影响 ③ Pages CDN 缓存窗口。附注：v0.1.7 观察期**未走完即被本版取代**（线上曾实际运行带三类静默错的构建，如实登记）。
- **v0.1.7（2026-09-15 发布）**：观察期 **09-15 起 ≥3 天 → 09-18 复盘**；重点观察 ① 线上 **OCR 质量三修 + 方向重试**在真机照片上的表现（坏例耗时 ≈1.3–1.75× 是否可接受）② `.gitattributes`（`* text=auto eol=lf`）在**新克隆**上的效果 ③ Pages CDN 缓存窗口导致的「测试拿到旧构建」现象（本轮踩过 —— 发布后自测请等数分钟或换带 query 的 URL）。
- **v0.1.4（2026-09-14 发布）**：观察期 09-14 起 → ≥09-17 —— **未走完即被 v0.1.7 取代**（中间线上跑的是未发版构建；如实登记）。
- **v0.1.3（2026-09-12 发布）**：观察期 **09-12 起 ≥3 天 → 09-15 复盘**；重点观察 ① Pages 上 `deploy-pages` 的**白名单 smoke 步骤**是否存活（新增防线）② OCR/PDF 在线上 http 环境的可用性 ③ 契约组 T 在 CI 的行为（本地/受限环境的 spawn 前置已在 CONTRACT §7 记录）。
- 汇总反馈 → 拍板 v2 范围（音频/EPUB/批量/OCR 增强）与 Capacitor（可行性记录见 `docs/architecture.md` §8.4，未安装依赖）。

## 6. ⚠️ 已知不一致（发布前请拍板）

- **「观察期」口径变更（2026-09-19 · 为什么变）**：§5 由「固定 ≥3 天」改为「**条件触发**（覆盖 / 反馈 / 到期取先到）+ **分级** + **并行** + **版本标注**」。
  - **为什么变**：① 原 §5 首句把 **§3 的发布冒烟**写成观察期地板，而冒烟**发布当天即完成** ⇒ 这个地板不产生信息；② 实读历史命中率 **5 版中 3 版未走完**（v0.1.4 / v0.1.7 / v0.1.8 均被后版取代，如 §5 记录）；③ 并行开工会让"观察期结论"**失去对象**（窗口内实测看到的可能是 `main` 而非已发布版）⇒ 必须绑定**被测版本标注**。
  - **落地**：本文件 **§5**；分级与豁免口径**复用 §3.5，不另造一套**（避免两处对"什么算纯文档/CI/守卫"给出不同口径）。
  - **不动**：v0.1.3–v0.1.9 的**历史版本记录行逐条保留**（含各自的"重点观察"）。
- ~~`package.json` 的 `"test"` 脚本为 `node --test`，与 CONTRACT.md §5 记录的 `node --test tests/` 不一致~~ → **2026-09-15 结案：当前形式为有意为之，无需改动**。依据：`tests/CONTRACT.md` §5 已记录「Node 24 下 `node --test tests/` 目录参数解析失败（用户机复现）；自动发现匹配 `*.test.mjs`，语义与目录参数等价」；实测唯一匹配文件为 `tests/contract_v1.test.mjs`，`tests/lib/*.mjs` 与 `tests/pwa-audit.mjs` 不会被误跑。**本条不再是发布阻塞项。**

## 7. 环境备注（本工作区实测）

- git / gh CLI 在本沙箱**不可执行**（`git.exe Access denied`，已实测；Node 进程可跑）——所有 git/gh/发布命令由用户终端执行，本清单 §2 已按规范写好。
- npm cache 已在工作区 `.npm-cache/`（不写 AppData）；`node` 可跑（无管道形式的 pwsh 调用）。
