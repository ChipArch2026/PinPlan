# Caravel 位置与供电对照数据

2.2 增加了同一提交内 [两个层级的提取摘要](caravel-domains.json)、[复位配置与 GDS 模板](caravel-instances.json)和[工况限定](caravel-conditions.json)。实例数据由公开 DEF、GDS、Verilog 和公开工艺资料整理并换算，保留原始资料版本和核对范围。默认配置模板未编程，不能推断最终用户设计。另见 [IO 库资料](sky130-NOTICE.md)。

[efabless/caravel](https://github.com/efabless/caravel/tree/27cbe49c90ba5362ad52c9968dd98e035c30c74f) · Copyright 2020 Efabless Corporation · [Apache License 2.0](caravel-LICENSE.txt)

本目录的 [caravel.json](caravel.json) 是为 PinPlan 提取并转换的对照输入。它保留 38 个用户 GPIO 的球位、met5 端口中心和对应用户宏的接口端点。坐标单位 µm，以芯片左下角为原点。来源包括该版本的 [固定排环](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/openlane/chip_io/padframe.cfg)、[封装表](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/docs/source/pinout.rst) 和 [DEF 目录](https://github.com/efabless/caravel/tree/27cbe49c90ba5362ad52c9968dd98e035c30c74f/def)。

转换中增加了本次实验的锁定和交换分组。GPIO 0–11、32–37 固定，其余按供电区域和所在边分组。比较只涉及固定位置与逻辑端点的对应关系，不授权修改硬件、焊线或外部球位定义。该版本的用户宏为空模板。
## 2.1 增加的填充对照

[caravel-gaps.json](caravel-gaps.json) 是从上述同一版 [chip_io.def](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/def/chip_io.def) 与 [open_pdks 对应版本](https://github.com/RTimothyEdwards/open_pdks/tree/12df12e2e74145e31c5a13de02f9a1e176b56e67) 的外框资料提取并转换的 142 段位置数据。从西北角沿四边记录相邻固定实例及填充单元的沿边宽度。单位由 nm 转为 µm，原位置不改动。

811 个周边实例包含 4 个角、138 个功能实例和 669 个填充单元。固定前两类，仅按已有四种宽度复算的件数下界是 665。差异集中在紧邻 disconnect_vdda 的 3 个边段，原序列各有一个特殊命名的 FILLER_SB。此处比较几何宽度的组合，不推定这些单元允许互换，实际方案仍应保留原实例。公开资料的条款以各上游仓库为准。
本例另将 FILLER_SB2、FILLER_SB1、FILLER_SB3 在各自边段的原位置标为保护项。此限制是对照假设。原 DEF 使用普通 5 µm 母单元，名称和相邻关系无法单独证明工艺上必须锁定。按这项假设重新分段求解后，最少仍需 669 个。

供电补充材料含[三条核心局部金属路径](caravel-core-paths.json)和[两条 Q 轨的主单元图形、标签及实例序列](caravel-q-rails.json)。分别来自该提交的 [caravel.gds.gz](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/gds/caravel.gds.gz) 和 [chip_io.gds.gz](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/gds/chip_io.gds.gz)，已提取、换算和精简为 nm 坐标。另附[整片上层取点记录](caravel-upper-q.json)，由同一归档的 M3–M5 上层金属分量独立整理。仅证明所列通路存在，不能排除所有低层短接或验证外部供电能力。

[局部钳位路径](caravel-rail-bridges.json)来自同版独立环和整片 GDS。门级对应关系见固定版本的 [chip_io.v](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/verilog/gl/chip_io.v)，包装宏声明见 [open_pdks 的 sky130_ef_io.v](https://github.com/RTimothyEdwards/open_pdks/blob/12df12e2e74145e31c5a13de02f9a1e176b56e67/sky130/custom/sky130_fd_io/verilog/sky130_ef_io.v#L802-L890)。图形表保留八条路径、原多边形和局部坐标，未打包原版图。
