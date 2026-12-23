# doc2md

文档转换默认在本地完成。保留离线使用和现有格式兼容性，遵循 `README.md` 的隐私约定。提交前运行与改动相关的测试，改动 `src/` 后运行 `npm run build` 并核对生成的页面。

## 开发参考

- 修改转换行为时查 `docs/architecture.md` 和 `tests/CONTRACT.md`。
- 核对测试基线时查 `docs/BASELINE.json`，命令见 `package.json`。
- 准备发布时查 `docs/RELEASE-CHECKLIST.md` 和 `docs/licenses.md`。

如有维护者提供的本地补充说明 `AGENTS.local.md`，开始工作前一并阅读。该文件不随仓库分发。
