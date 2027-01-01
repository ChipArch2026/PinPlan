# 芯构第十款工具 · PinPlan 芯片 IO 管脚规划

[![PinPlan 工具介绍和操作演示](cover.png)](https://chiparch.com.cn/pinplan-article.html#video)

芯片上的信号要接到哪个封装脚？该用哪种 IO 单元，放在哪一边？PinPlan 把端口、IO 库、模块位置和封装约束放到一起，生成可以对比、调整和交接的管脚方案。

[下载 2.7.0 离线版](https://github.com/ChipArch2026/PinPlan/releases/download/v2.7.0-r1/PinPlan-2.7.0-offline-MIT.zip) · [芯构官网与国内下载](https://chiparch.com.cn/pinplan.html) · [图文指南](docs/guide.md) · [85 秒演示](https://chiparch.com.cn/pinplan-article.html#video) · [版本和校验表](https://github.com/ChipArch2026/PinPlan/releases/tag/v2.7.0-r1)

当前软件版本为 **2.7.0**。发布包 `v2.7.0-r1` 统一了第十款工具的编号与配图，规划代码不变。

## 第一次使用

解压离线包，使用桌面版 Chrome 或 Edge 打开 `PinPlan.html`。从本仓库运行时，打开 [tools/pinplan/PinPlan.html](tools/pinplan/PinPlan.html)。请先下载到本地，GitHub 文件页面只展示源文件。

1. 进入「IO 规划」，用内置演示工程查看分配表和 PAD 环。选一个端口，核对它连接的内部模块、IO 单元和封装管脚。
2. 切换原方案与候选，查看换脚和估算距离。锁定不允许移动的管脚，为差分对和关键信号补充要求，再重新规划。
3. 检查电气能力、供电分布、数模隔离及键合风险。缺资料的项目保留待核。需要检查板端连接时，可加载受支持的 KiCad 板图、网表或触点表。
4. 导出 `planning.json` 保存可复用的工程，按检查结果交付分配表、图形、报告、DEF、Tcl 和 SKILL 文件。切换工程或关闭页面前请主动保存。

离线工作台不需要账号或 EDA 授权，不会自动启动 EDA。使用自己的项目时，请提供端口表或受支持的顶层 Verilog、裸片尺寸、模块坐标、IO 库、电气表与封装限制。真实工艺和商业软件请自行准备并确认授权。

## 工程与验证

| 需要解决的问题 | 文档 |
| --- | --- |
| 端口、单元与管脚怎样绑定 | [绑定规则](tools/pinplan/BINDING.md) |
| 电源地、驱动与敏感信号怎样检查 | [电气预检](tools/pinplan/ELECTRICAL.md) |
| 怎样核对板上网络和目标端子 | [PCB 联合规划](tools/pinplan/PCB.md) |
| 怎样在独立测试单元放置、保存并复开核对 | [Virtuoso 交接](tools/pinplan/NATIVE.md) |
| 更多示例、命令行与输入格式 | [完整手册](tools/pinplan/README.md) |

规划距离是几何估算。电气和封装规则用于预检。Virtuoso 实例放置需要有效的主单元映射、工艺库和运行环境。请先使用独立测试单元。位置核对通过后仍需完成布线、工艺检查、仿真与可靠性签核。

## 从源码构建

使用 Node.js 24，在仓库根目录执行以下命令。浏览器单页构建和 Node 测试不需要安装 npm 包。

```sh
node tools/pinplan/build.mjs
node --test --test-concurrency=4 "tests/pinplan*.test.mjs"
```

构建会更新随包示例和单页。请将自己的工程另存到仓库之外。下面的命令用随包快照复算 PAD 环交接，可在全新的输出目录验证命令行。它不调用 Virtuoso。

```sh
cd tools/pinplan
node io-cli.mjs --input examples/ring32.json --readback examples/native-placement.tsv --saved examples/native-saved.tsv --stream examples/native-stream.json --out demo-check
```

可选的 GDS/OASIS 脚本另有环境要求，详见 [GDS 探针](tools/pinplan/gds/README.md) 和 [原生交接](tools/pinplan/NATIVE.md)。

## 许可

芯构原创代码采用 [MIT 许可](LICENSE)。公开工程提取数据、上游示例及其他第三方资料保留各自的授权条件，详见[第三方来源与许可](tools/pinplan/THIRD_PARTY.md)。请勿在公开问题单中上传私有网表、工艺库或工程数据。
