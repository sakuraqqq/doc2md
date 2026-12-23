# 发布清单

## 0. 构建与测试

- 确认待发布的提交、版本和依赖锁。更新 `package.json`、锁文件及页面模板中的版本，核对 Android 版本号递增。运行 `npm run build`，复建后检查 `index.html` 和 `www/` 字节一致。
- 运行 `npm run lint`、`npm run metrics`、`node tools/guard-selftest.mjs` 和 `node tools/baseline-check.mjs`。在干净检出中通过 CI 核对日常测试 TAP、离线 OCR、PWA、Android 权限和交付依赖。
- 日常全量使用 `npm test -- --test-reporter=tap`，与 `ci_clean_checkout` 对账。核对大文件时，设置 `DOC2MD_BIG_FIXTURES` 后运行 `npm run test:fixtures`，与 `local_with_fixtures` 独立对账。缺少样例不得登记为已验证。
- 行为变化需在 Linux 环境至少独立验证一项受影响的行为。检查离线打开、文档转换、预览、下载和移动端操作。涉及外部图片 OCR 时核对默认关闭、逐图确认、取消、错误回退和凭据处理。
- 逐项检查 [许可证据](licenses.md)、第三方声明、资源授权和分发物中的许可副本。复核新功能是否改变数据流和用户承诺。

## 1. 公开前检查

在可信的工作树提供维护者词表，按[隐私检查说明](../.githooks/README.md)执行。确认提交身份、标签说明、截图、元数据、Git 跟踪清单与发布包均适合公开。仅通过公开规则检查时不得签发完整结论。

```sh
git status --short
node tools/privacy-gate.mjs --range origin/main..HEAD
node tools/privacy-gate.mjs --all --strict
```

范围应覆盖本次全部提交。合并后将起止点替换为实际发布区间。空范围、扫描异常和缺失的必要验证均应处理后再发布。

## 2. 版本与发布顺序

分支经 PR 和必需检查后合入 main。确认最终提交已通过 main CI，检查标签名称未被使用。以下命令仅示意顺序，须替换为实际版本和提交，由维护者执行。

```sh
# 发标签前核对部署白名单，确认允许 main 和 v*，需要已认证的 gh
node tools/check-pages-allowlist.mjs
# 核对目标提交后创建本次标签，示例版本仅用于说明
git tag v0.0.0 "${VERIFIED_COMMIT:?}"
git push --dry-run origin v0.0.0
git push origin v0.0.0
```

Pages 由版本标签或手动工作流部署。只推本次标签，避免同时推送其他标签。确认站点、测试和构建工作流分别成功。

### Android 云端 CI 构建路径

[release-build.yml](../.github/workflows/release-build.yml) 支持版本标签和手动构建。确认检出版本及空白环境，核对构建产物中的 APK、校验和、版本、签名证书指纹与包内文件清单。只将复核过的文件附到对应版本。

### Android 本地构建路径（回退保留）

使用干净检出、JDK 21 和项目要求的 Android SDK。确认未混入本地原生库、OCR 资源或签名配置。构建网页后同步 Capacitor 的 Android 工程。在 `android/` 下执行 `./gradlew assembleRelease`，Windows 使用 `gradlew.bat assembleRelease`。签名材料只在受控环境提供，禁止提交或输出到日志。用 Android SDK 的 `apksigner verify --verbose` 核验签名。

从仓库根目录执行以下检查，按实际产物路径指定 APK。版本与包内页面必须和目标版本一致，二进制白名单与体积限制均须通过。没有 APK 或退出码 2 表示未验证。

```sh
node tools/apk-version-check.mjs
node tools/apk-artifact-check.mjs android/app/build/outputs/apk/release/app-release.apk
```

## 3. 发布后验证

更新 [版本记录](RELEASE.md)。先确认预期页面匹配目标标签，再运行 `node tools/verify-release-online.mjs --from-release-md`。若目标并非最后一行，按实际版本传入 `--expect`。验证线上原始字节、页面版本、缓存更新与离线重载。核对 Release 附件的下载字节、SHA256 和签名。分别记录标签、部署和下载状态，不以任一项代替其他项。

## 4. 分发范围

Pages 仅发布工作流列出的静态资源。按实际清单组装 `_site` 后执行 `node tools/deploy-smoke.mjs _site`，检查入口、图标、语言包、脚本和缓存引用。另行核对许可证副本与附件内容。不要发布整个仓库、测试样例、配置和调试记录。

## 5. 观察期

行为变更需要观察，纯文档、CI 和检查工具变更可免。发布当天的冒烟测试不算真实使用覆盖。记录所测版本及改动范围，观察期间可以开发，但不再发布新标签。

以下条件先满足者结束观察期。记录结束原因，工作树上的测试不能替代线上版本证据。

- 覆盖结束。至少一次真实使用覆盖本版改动。
- 反馈结束。至少收到一次外部真实反馈。
- 到期结束。最长三天，零反馈仅表示没有收到信息。
