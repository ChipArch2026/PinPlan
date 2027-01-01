# Tiny Tapeout 2 用户区位置对照

2.2 默认使用 [参考供电分组](tt02-domain.json)。按[构建配置](https://github.com/TinyTapeout/tinytapeout-02/blob/90098b825ac7e1bf1a97555da7a55bf656491ef3/Makefile)对应的 [Caravel Lite 参考边界](https://github.com/efabless/caravel-lite/blob/42eced3c9692c0144bf2f55a97ab75a3935becc3/verilog/rtl/defines.v)保守筛选，保留 36 个排列。该边界用于比较假设，不能推断交付晶圆的实际构建版本。旧输入用于复算 288 个排列。

[TinyTapeout/tinytapeout-02](https://github.com/TinyTapeout/tinytapeout-02/tree/90098b825ac7e1bf1a97555da7a55bf656491ef3) · [项目说明](https://tinytapeout.com/chips/tt02/) · [Apache License 2.0](tt02-LICENSE.txt)

[tt02.json](tt02.json) 从此提交的用户区 DEF、控制器端点和主单元 LEF 提取，单位由 nm 转为 µm，坐标原点为用户区左下角。这里只保留直接连接到控制器的 75 个信号。ball 值是用户区接口名。其余 562 个信号没有可用于这项度量的内部目标，8 个电源地端子另列。未使用其他版本的 PAD 环或封装拼接端到端结果。

锁定、分组和优化目标为本次实验新增。九个 active_select 位按所在边、接口层和终端层分组。允许相同组内交换位义只是一项对照假设，不表示硬件兼容。需同步变更 RTL 与外部驱动才能交换，当前没有改动或重布原设计。
