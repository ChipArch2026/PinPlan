# TinyTapeout MPW7 资料来源与使用范围

[Google FOSS EDA 的 SKY130 MPW-007 第 001 槽归档](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/)，固定提交 `1615059b1471bb101675f97c4811a0eec71e1aa5`。原工程为 TinyTapeout MPW7，归档采用 [Apache License 2.0](caravel-LICENSE.txt)。归档 LICENSE 文件的 SHA-256 为 `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4`，与随附许可文件一致。

PinPlan 从以下公开资料整理和计算了供只读复核使用的 [38 个 GPIO 提取表](mpw7-programmed.json)。原版图、原网表与作者署名留在上游归档。整理内容包括按 GPIO 编号关联资料、层级变换、接点位置及逐位比对。原作者未对 PinPlan 的解释或候选分配背书。

- [用户定义](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/verilog/rtl/user_defines.v)、[交付 RTL](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/tapeout/outputs/verilog/rtl/caravel.v)、[交付门级网表](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/tapeout/outputs/verilog/gl/caravel.v) 和各默认配置宏。GPIO29 对应的 [1808 门级宏](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/tapeout/outputs/verilog/gl/gpio_defaults_block_1808.v) 将第 3 位接高。
- [用户工程](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/verilog/gl/user_project_wrapper.v)、[扫描控制器](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/verilog/gl/scan_controller.v)、[Magic](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/tapeout/outputs/mag/) 与[最终 OASIS](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/tapeout/outputs/oas/)。以 caravel 坐标为基准，最外层再加 (6, 6) µm。表中坐标单位为 nm。
- 13 位按第 0 位为最低位排列。编程宏的局部证据来自 LI1、MCON、M1、VIA1 和 M2。PAD 局部读取 M3 到 M5 上的同号端和六个电源地端。配置位由接点连通值重建，未用宏名填充。
- 唯一的复位码差异在 GPIO29。接点编码为 `1800`，用户定义中对应双向。预期 `1808` 对应输出。归档没有提供该脚实际运行时状态或硅后故障的证明。不能用此差异替代完整 LVS、原厂结论或实际测试。

[控制器和用户边界端点](mpw7-sites.json)另用同一提交的 [LEF 外框与端子](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/lef/)、[DEF 放置与布线](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/def/) 和最终 OASIS 复核。保存了与 30 条数据网相关的端点、分段与过孔。坐标均换算到 caravel 的 nm 坐标系。扫描控制器的用户端与外围 GPIO 控制器两侧的引脚分别记录。只读候选保留原设计的作者、提交与工程身份。

[局部换位资料](mpw7-routes.json)和[轨道扩展资料](mpw7-expanded.json)以用户模块局部坐标记录，原点对应 caravel 的 (326.540, 1393.590) µm。交换输入位、候选走线和切孔属于本次试验。原设计仅作为对照。

工艺来源沿用归档的 [PDK 版本记录](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/tapeout/logs/pdks.info) 和 [SkyWater 固定版本的规则表](https://github.com/google/skywater-pdk/tree/f70d8ca46961ff92719d8870a18a076370b85f6c/docs/rules/periphery)。金属和切孔尺寸依据 M1、VIA、M2 三份表的普通 AL 条件进行局部核对。150 nm 金属间距是本工具的加严场景。

TinyTapeout MPW7、Tiny Tapeout 2 和独立 Caravel 参考工程具有不同提交及层次。工具不跨工程拼接管脚号或电气证据。
