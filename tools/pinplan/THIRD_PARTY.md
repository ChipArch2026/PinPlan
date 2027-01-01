# PinPlan 的外部资料

芯构原创代码采用 [MIT 许可](LICENSE)。第三方资料、公开工程的提取数据、商标和外部软件各自保留原权利及许可。随包提供的是规划示例与核对数据，未包含商业工艺库、Virtuoso 可执行程序或用户工程。引用上游项目不表示作者为规划结果背书。

| 资料 | 来源说明和许可 |
| --- | --- |
| Caravel 的端口、布局和供电数据 | [转换及来源说明](examples/caravel-NOTICE.md) · [许可](examples/caravel-LICENSE.txt) |
| SKY130 IO 几何及 GPIO 模型 | [几何来源](examples/sky130-NOTICE.md) · [模型来源](examples/gpio-NOTICE.md) · [许可](examples/sky130-LICENSE.txt) |
| Tiny Tapeout 2 和 MPW7 | [TT02 说明](examples/tt02-NOTICE.md) · [TT02 许可](examples/tt02-LICENSE.txt) · [MPW7 说明](examples/mpw7-NOTICE.md) |
| 版图核对示例 | [原始来源记录](gds/sources.json) · [Caravel](gds/LICENSE-caravel.txt) · [PDK](gds/LICENSE-pdk.txt) |
| Tiny Tapeout 接口与板卡 | [封装与网络对照](examples/tt-carriers.json) · [演示板](examples/tt-demo.json) · [板端事实](examples/tt-pcb.json) |
| OrangeCrab 公开板卡及示例 | [版本、来源和提取字段](examples/orangecrab.json) · [硬件许可 CERN OHL v1.2](examples/LICENSE-OrangeCrab-hardware.txt) · [示例许可](examples/LICENSE-OrangeCrab-examples.txt) |

数据文件保留各自的来源、版本、提取范围和可用证据。复用第三方内容时请一并保留对应许可和出处。板卡相关文件为脚位、网络和几何等事实的提取或转换，完整硬件设计请从所列上游项目获取。自带的 IO 库、电气表与项目文件请依原授权在本地使用。
