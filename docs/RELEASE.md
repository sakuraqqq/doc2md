# 版本与交付记录

## 云端 CI 出包通道（卡 098）

[Android 构建工作流](../.github/workflows/release-build.yml) 从指定提交构建签名 APK，验证版本、内置页面、二进制清单和包体大小，上传供维护者检查的构建产物。发布说明和附件由维护者核对后发布。构建成功不等于发布完成。

## Web 产物

下表按本地 Git 标签计算 `index.html` 的原始字节和 SHA256，用于复核构建与部署。标签本身不能证明页面或附件已经上线。`tools/verify-release-online.mjs --from-release-md` 读取表中最后一份页面作为预期值。核对其他版本时请显式提供目标哈希。

| 标签 | 提交 | 文件 | 大小 | SHA256 |
|---|---|---|---:|---|
| [v0.1.0](https://github.com/sakuraqqq/doc2md/tree/v0.1.0) | `be88bf15d572` | index.html | **16,429,083 B** | `2B3E8A96769803EA5B4BA31A46A76EC9448F2ECC2123625E522A974D79C0421B` |
| [v0.1.1](https://github.com/sakuraqqq/doc2md/tree/v0.1.1) | `0a1ef062d022` | index.html | **95,148 B** | `9B4721FE0660CB609B7DC5CB398BC1F67E93A5218F325CE23144F6DCD46C0C73` |
| [v0.1.2](https://github.com/sakuraqqq/doc2md/tree/v0.1.2) | `1f144f8a502f` | index.html | **104,064 B** | `BB8BA7AD726CE40AD31E2D74E9591DE6FEDE377279F026E242FC251A509C0C56` |
| [v0.1.3](https://github.com/sakuraqqq/doc2md/tree/v0.1.3) | `ca158dd3a98c` | index.html | **112,194 B** | `96452DA055F3083820CFA98B1267EB5C7C5235C566D26914D125B5C1F4714C54` |
| [v0.1.4](https://github.com/sakuraqqq/doc2md/tree/v0.1.4) | `0ba15c9a48b0` | index.html | **118,244 B** | `62B8ADA17028747829C92E5F5BA366331297CBF7CC6385D8C10F75CD79D2786D` |
| [v0.1.7](https://github.com/sakuraqqq/doc2md/tree/v0.1.7) | `acfec5f2888b` | index.html | **120,988 B** | `2EE82D47BDAF7CE0CE7034CB49D1C69422EEC1F046EC109AD5AF5640A33E1CBB` |
| [v0.1.8](https://github.com/sakuraqqq/doc2md/tree/v0.1.8) | `38d8d9cce3e5` | index.html | **120,987 B** | `14773E5FFDE3072A33FCD127C1DDA6E8CF739CB8366F4D17BDDED0A5EBF3F178` |
| [v0.1.9](https://github.com/sakuraqqq/doc2md/tree/v0.1.9) | `e49e06163d3a` | index.html | **121,229 B** | `F80E862639708D7C27CCE6C1A3E388298E8ECF01536B6B0F912539BBBE74F04D` |
| [v0.1.10](https://github.com/sakuraqqq/doc2md/tree/v0.1.10) | `c5e640db7b1d` | index.html | **137,867 B** | `4C083197209C508F353002818A7484CDB1157FBA59509AC05693331F600904D2` |
| [v0.1.11](https://github.com/sakuraqqq/doc2md/tree/v0.1.11) | `e4de60e0708f` | index.html | **144,738 B** | `2E3F9FE0C7C79C572B6E8EE247C4920BC325CDDD6584FD42FF42266DBE524621` |
| [v0.1.12](https://github.com/sakuraqqq/doc2md/tree/v0.1.12) | `3c6e1056de9d` | index.html | **196,090 B** | `68B539A9FA19EFF178200E827115A5450903B467E507832FF9ABF99247001278` |
| [v0.2.0](https://github.com/sakuraqqq/doc2md/tree/v0.2.0) | `0631c9a50515` | index.html | **204,598 B** | `63C608B6FBEA9EDE961F92F1C8097C3AD3A40D2E783CA50CD86A210E4E2A9349` |
| [v0.2.1](https://github.com/sakuraqqq/doc2md/tree/v0.2.1) | `24be27f0c733` | index.html | **207,889 B** | `1B5FE07CB91746D0040C05C1AB593EF00E89A1A08A0DFD17E099729452823EFB` |
| [v0.2.2](https://github.com/sakuraqqq/doc2md/tree/v0.2.2) | `154a7aa6846e` | index.html | **402,344 B** | `7957BB14B7DE2C3B1195A9EE41C97ACECEA9060EA6E28C84C36AA2FEF9231680` |
| [v0.2.3](https://github.com/sakuraqqq/doc2md/tree/v0.2.3) | `ae3473d745ef` | index.html | **401,940 B** | `86990EBFDD4DEF1E9FC83892A68191C094C268A617C7A4D46020E732E6F342E6` |
| [v0.3.0](https://github.com/sakuraqqq/doc2md/tree/v0.3.0) | `3764f9da6d80` | index.html | **413,527 B** | `5137C09FB9F489D81EBAE9094BC3E688333527913243EA8A96C39F29C4ACA76F` |
| [v0.3.1](https://github.com/sakuraqqq/doc2md/tree/v0.3.1) | `c4c4d6cdaa7e` | index.html | **413,527 B** | `96C58236953C9B578DCE0E6CF07D342B33003E204EECD4350CAACB6E0BD1E158` |
| [v0.3.2](https://github.com/sakuraqqq/doc2md/tree/v0.3.2) | `0507f7efd877` | index.html | **470,571 B** | `FEE2B42A8BB0CD0B3BC4FBF9AA5AEA6990D6DF4887307013676B7FC4600026BD` |
| [v0.4.0](https://github.com/sakuraqqq/doc2md/tree/v0.4.0) | `17baad3a3687` | index.html | **559,504 B** | `188ABE5BBBA9EF83D144D808470942E7B2035A1B0E67AC1632A223AF80934829` |

## Android 产物

以下数值供已下载文件比对。历史版本数值来自对应版本的发布记录；**v0.3.1 数值来自 GitHub Release 平台附件元数据**（[v0.3.1](https://github.com/sakuraqqq/doc2md/releases/tag/v0.3.1)，2026-12-19 07:55:00 UTC，非草稿、非预发布），**不等于本地实际下载文件的复算哈希，也不构成 APK 签名核验**。安装或验收前须对实际下载文件另行计算 SHA256，并用 `apksigner verify` 与版本检查脚本核验签名和版本号。特别注意 v0.2.2 的早期包曾包含额外原生资源，核对替换后的产物。

| 版本 | 文件 | 大小 | SHA256 | 证据来源 |
|---|---|---:|---|---|
| v0.1.11 | app-release.apk | 17,456,945 B | `9C8439B036120B2A19438D8C0C5D702E0163893E6DFFDD7FE9D0099F59F5BAFC` | 版本发布记录 |
| v0.2.0 | app-release.apk | 20,286,652 B | `1751F195C89750C3A4347E6BE60851953D449A6BF2E2FCA456144810401FDFE4` | 版本发布记录 |
| v0.2.1 | app-release.apk | 20,287,612 B | `D0E705FD0528E9D85E6F2121A969A1B6F339A6E17127E7A2E5593F98C38DA44F` | 版本发布记录 |
| v0.2.2 | app-release.apk | 20,359,048 B | `32EEFD071F3F2333A020217A09147453F72255190D5AAA6D2DBC28AEA559ADC9` | 版本发布记录 |
| v0.3.0 | app-release.apk | 20,357,432 B | `968EFC62505A4EB3F6ACBB414C3313ECE9AB7B2F13438C3FBC37B7E93EB75EE9` | 版本发布记录 |
| [v0.3.1](https://github.com/sakuraqqq/doc2md/releases/tag/v0.3.1) | app-release.apk | 20,176,512 B | `10F2D3D9149EA3C7EA17EE604CE896E05E948C324F8581F7BE676343397D81A9` | GitHub Release 附件元数据（未本地下载复算/验签） |
| [v0.3.2](https://github.com/sakuraqqq/doc2md/releases/tag/v0.3.2) | app-release.apk | 20,210,602 B | `C42FF7FB1D09CD10229A9A33E581D2DD357E141305942957E56BB9C6ED6F88D1` | 实际下载复算并验签 |
| [v0.4.0](https://github.com/sakuraqqq/doc2md/releases/tag/v0.4.0) | app-release.apk | 20,242,242 B | `F7A7095C26A7F7E40F78B8BD756755F72518BEB9FA5933B05FC91BD471638F5E` | 实际下载复算并验签 |

## 版本说明

- [v0.4.0](release-notes-v0.4.0.md)
- [v0.3.2](release-notes-v0.3.2.md)
- [v0.3.1](release-notes-v0.3.1.md)
- [v0.3.0](release-notes-v0.3.0.md)
- [v0.2.2](release-notes-v0.2.2.md)
- [v0.2.1](release-notes-v0.2.1.md)
- [v0.2.0](release-notes-v0.2.0.md)
- [v0.1.11](release-notes-v0.1.11.md)
- [v0.1.10](release-notes-v0.1.10.md)
- [v0.1.9](release-notes-v0.1.9.md)
- [v0.1.8](release-notes-v0.1.8.md)
- [v0.1.7](release-notes-v0.1.7.md)
- [v0.1.1](release-notes-v0.1.1.md)

发布步骤、产物复核与观察期见[发布清单](RELEASE-CHECKLIST.md)。
