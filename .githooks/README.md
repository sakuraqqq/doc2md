# 提交前的隐私检查

在项目根目录执行 `node tools/install-hooks.mjs` 可安装本仓库的 Git 钩子。先阅读脚本，确认本地已有钩子的配置。**注意**：未提供有效私有词表时，`pre-push` 钩子（`--stdin-refs`）会按 fail-closed 退出 2 并阻断推送，不会自动降级。规则自检用 `node tools/privacy-gate.mjs --selftest`，集成测试用 `node tools/guard-selftest.mjs`。

没有私有词表的外部贡献者无需安装依赖词表的推送钩子，可直接运行公开规则自检：暂存区用 `node tools/privacy-gate.mjs --staged`，提交范围用 `node tools/privacy-gate.mjs --range <base>..HEAD --public-only`，全仓报告用 `node tools/privacy-gate.mjs --all`。

| 命令参数 | 范围 | 词表缺失时 |
|---|---|---|
| `--staged` | 暂存区新增行及受限路径 | 仅公开规则，明确提示 |
| `--all` | 跟踪文件的工作树内容，报告模式 | 仅公开规则，明确提示 |
| `--all --strict` | 全仓阻断检查 | 退出 2 |
| `--range A..B` | 逐提交检查新增行及路径 | 退出 2 |
| `--stdin-refs` | pre-push 传入的引用 | 退出 2 |

所有命令均使用 `node tools/privacy-gate.mjs`。维护者通过受保护的 `PRIVACY_DENYLIST` 或本地忽略目录中的 `.私档/隐私-denylist.txt` 提供词表。UTF-8 格式，每行一项，忽略空行和以 `#` 开头的注释。两种来源取并集。加载失败会阻断检查。不要在日志、命令行参数或提交中写入实际词条。

外部贡献者可以显式使用 `--range A..B --public-only` 运行公开规则。已提供的词表仍会生效。外部分支和 Dependabot 的 PR 在没有私有词表时采用此方式，合并前需在可信环境完成严格复核。不要向不受信任的代码提供私有词表。

阻断模式下，发现违规退出 1，缺少必需输入或扫描失败退出 2。公开规则会拒绝本地配置、私档、签名文件等受限路径，即使它们被强制暂存。全仓扫描不检查二进制内容，新增行扫描不覆盖旧历史。图片、打包产物、提交说明和元数据仍需人工审查。仅记录位置、规则和处理结果。
