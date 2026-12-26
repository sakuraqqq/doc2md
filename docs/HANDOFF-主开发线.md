# doc2md 工程基线

> ⚠️ 发布版本、工作树产物和线上部署应分别核对。历史测量不能代替线上验证。
> 📌 **现值快照** 由 [BASELINE.json](BASELINE.json) 生成，更新方法见下文。

<!-- BASELINE:BEGIN -->
> **现值快照（生成块 · 请勿手改）**：以下数字由 `tools/gen-handoff-baseline.mjs` 从 `docs/BASELINE.json` 生成；
> 手改本块（含提交后手改）会被 CI 的 `git diff --exit-code` 步抓住。
>
> - 已发布：**v0.3.1**（tag `v0.3.1` = `c4c4d6cdaa7eb6353da9aa690fc0d260e1f376a8`）
> - 发布物 `index.html`：**413,527 B** / `96C58236953C9B578DCE0E6CF07D342B33003E204EECD4350CAACB6E0BD1E158`
> - 契约（**CI 干净检出**口径）：**676 / 673 / 0 / 3**
> - 交付面（磁盘现算）：
>   - `vendor/`：**189 个文件** / **16,145,764 B**
>   - `langs/`：**2 个文件** / **7,670,131 B**
>   - `icons/`：**4 个文件** / **10,014 B**
>   - `manifest.json`：**730 B**
>   - `sw.js`：**4,986 B**
> - 📍 **本机口径与线上现状不在此块** ⇒ 见 `docs/BASELINE.json` 与 `docs/RELEASE-CHECKLIST.md` §3（本块**不写它们的数字**）。
<!-- BASELINE:END -->

## 复核方法

1. 运行 `node tools/baseline-check.mjs` 核对标签、产物与生成块。若缺少本地标签，先确认检出是否完整。
2. 将日常 TAP 与 `ci_clean_checkout` 对照。大文件夹具用 `npm run test:fixtures` 单独核对 `local_with_fixtures`，两套结果不相加。
3. 基线变化须有对应的实测记录。更新后运行 `node tools/gen-handoff-baseline.mjs`，再检查差异和测试结果。

接口和边界见[测试契约](../tests/CONTRACT.md)。发布与线上核对见[发布清单](RELEASE-CHECKLIST.md)。
