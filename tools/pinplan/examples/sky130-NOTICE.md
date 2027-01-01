# SKY130A 真实 IO 库案例

本例包含 [7 个单元的几何信息](sky130-cells.json)、[按字段分类的证据](sky130-evidence.json)及[原许可](sky130-LICENSE.txt)。© 2020 The SkyWater PDK Authors，Apache License 2.0。

依据本机 SKY130A 所记录的 [skywater-pdk f70d8ca4](https://github.com/google/skywater-pdk/tree/f70d8ca46961ff92719d8870a18a076370b85f6c) 和锁定的 [sky130_fd_io 01b18699](https://github.com/google/skywater-pdk-libs-sky130_fd_io/tree/01b18699b4102d8e54ad1406b3991ecb652e5aee)，将上游 definition.json、LEF、[用户指南](https://github.com/google/skywater-pdk-libs-sky130_fd_io/blob/01b18699b4102d8e54ad1406b3991ecb652e5aee/docs/user_guide.rst) 与本机文件的字段逐项对照。原数据经过提取、证据分级和中文说明。未包含 PDK、仿真模型或原生版图。

实际电压、模式和拉灌电流应按适用工况复核。XRES 的本机 LEF 与该上游 LEF 引脚清单不一致，即使外框相同也只保留旁证。本案例确认的 6 个用途、2 个方向、1 个标准不能单独支撑自动选型。
