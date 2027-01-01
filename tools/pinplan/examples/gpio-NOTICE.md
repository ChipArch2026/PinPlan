# GPIO 模型和 MPW7 证据来源

PinPlan 2.4.0 对公开资料作了格式转换、选列及坐标与连通性核对。上游工程的作者未对本工具的推断或任何规划结果作出确认。

- [gpio-corners.json](gpio-corners.json) 来自 [open_pdks 的 12df12e2 版本](https://github.com/RTimothyEdwards/open_pdks/tree/12df12e2e74145e31c5a13de02f9a1e176b56e67) 与 [sky130_fd_io 的 01b18699 版本](https://github.com/google/skywater-pdk-libs-sky130_fd_io/tree/01b18699b4102d8e54ad1406b3991ecb652e5aee)。两份上游 [Apache 2.0 许可原文](../gds/LICENSE-pdk.txt) 逐字节相同。逐项文件名及摘要在每个工况的 `files` 中。
- 选取包装单元 `sky130_ef_io__gpiov2_pad_wrapped` 的三组组合弧、双沿延迟、刻度、模型电平和相关引脚。19 份主表均保留 `dont_use=true`。另有两份 `_nointpwr` 变体各含 55 处未配对的结束标记，只记录来源，未用作额外工况。
- [gpio-paths.json](gpio-paths.json) 的 `sources` 列出 MPW7 输入、提交、文件大小和 SHA-256。工程与许可说明见 [MPW7 归档说明](mpw7-NOTICE.md)。使用位序重建、宏边界网络与局部图形链交叉核对。位置单位是 nm，包括分段端口和合并图形。
- 参考解码来自 [Caravel 控制器 RTL](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/verilog/rtl/gpio_control_block.v)，仅供比较。流片归档的 open_pdks 版本为 `0059588eebfc704681dc2368bd1d33d96281d10f`。控制器参考实现、时序查表库和历史流片分别标记。三者不能拼接为同版工艺保证。

完整验证包另含原始资料索引、许可、局部证据、单独复算脚本及独立验收记录。模型输出仅供核对，必须结合实际 IO 规格书、封装限制和原生签核流程使用。
