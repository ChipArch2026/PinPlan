# 离线核对 GDS 导体与过孔连通性

用 [gds_probe.py](gds_probe.py) 读取自己的 GDS 和一份坐标请求。它根据指定顶层中真实的导体与过孔几何划分连通分量，检查同网开断和指定网对短接。每个采样点都保留独立结果。程序不会执行外部脚本、写入 GDS、启动图形界面或联网。

**结论的边界由顶层、选定层和采样点共同决定。** 未选取的金属、器件、未测端子与未声明隔离对不在检查范围内。几何相连不能证明电流裕量、过孔包围、ESD 通路或完整的 DRC/LVS 合格。

## 先试一个可重建的例子

使用 Python 3.12 与 [KLayout Python 0.30.14](https://pypi.org/project/klayout/0.30.14/)。适配器核对运行版本。安装包须匹配本机 Python 和操作系统。已安装该版本时可直接执行第二组命令。若已备好本机 wheel，可在本目录离线安装。

```sh
python -m pip install --no-index --find-links ./wheelhouse klayout==0.30.14
```

[合成示例生成器](demo_gds.py) 会创建一个新目录。它在两个旋转后的重复子实例里写入相同标签，这两个实例的导体彼此独立。正常结果为 2 网连通、1 对隔离。

```sh
python -B demo_gds.py --out ./try1 --case connected
python -B gds_probe.py --gds ./try1/demo.gds --request ./try1/demo.request.json --out ./try1/report.json
python -B test_gds_probe.py
```

另建目录时可将 `--case` 改为 `short`、`open` 或 `missing`，分别在两实例间加金属桥、移开过孔、把请求中的过孔类型换为不存在的层。输出报告必须是新文件，程序拒绝覆盖。检查有问题时也会保留有效报告。

## 换成自己的版图

1. 核对资料版本、GDS 顶层、实际 DBU 和工艺层映射。使用可信来源的 GDSII 或 GDSII gzip 文件。将原始 GDS 内容的 SHA-256 填入请求。下面的命令会自动识别 gzip，得到解压后的哈希。应另与资料提供者的摘要比对，单独计算哈希不能证明来源可信。
2. 参考 [请求样例](examples/demo-short.request.json) 填入导体层、过孔层、端子位置和隔离对。选取端子内部的金属落点，避开边界和孔洞。采样点的坐标属于该顶层，不使用子单元局部坐标。
3. 执行第二条命令。若需交给 PinPlan 复核，请一并保留请求原文和报告。重新排版请求、调整换行或 BOM 都会改变请求摘要。

```sh
python -B -c "from pathlib import Path; from gds_probe import gds_hashes; print(gds_hashes(Path('design.gds.gz'))[1])"
python -B gds_probe.py --gds design.gds.gz --request request.json --out report.json
```

| 请求字段 | 约定 |
|---|---|
| `schema`、`source` | 固定 `pinplan-gds-request/v1`。source 写资料标识和版次，最多 512 字符 |
| `top`、`dbu` | 显式指定一个 GDS 根单元。dbu 为每个整数数据库单位对应的 µm 数。如 0.001 表示 1 nm |
| `sha256` | 解压后的 GDS 字节摘要，64 位小写十六进制 |
| `layers` | 每层填写 `name, layer, datatype`。层号和数据类型均为 0 至 65535 的整数，多个映射不得重名或重复物理层对 |
| `vias` | 每个过孔层另填 `lower, upper`，指向不同的导体层名称。单层场景可填空数组 |
| `points` | 每点填写 `id, net, terminal, layer, x, y`。ID 唯一，层名须为导体，坐标用有符号整数 DBU。例如 1 nm DBU 下 4.5 µm 写 4500 |
| `isolation` | 每对填写 `a, b`，为已采样的两个不同网名。不可重复或反向重复。空数组表示没有请求网间隔离检查 |

同一端子可有多点，复用同一 `net` 与 `terminal`。不同实例即使有同名端子，也请用完整实例标识区分。网内同一层同一坐标不得重复记成多个端点。不同网同坐标则按实际几何判断。请求不接受未知字段、重复 JSON 键、非有限值、控制字符或公式型名称。

## 报告与退出码

报告 `pinplan-gds-probe/v1` 中，`requestSha256` 是请求文件原始字节摘要，`fileSha256` 是 GDS 输入文件摘要，`sha256` 是解压后的 GDS 摘要。压缩参数改变时后者可保持一致。报告另列运行引擎、资料标识、DBU 和映射。

- `layers[].shapes` 与 `vias[].shapes` 是所选顶层下按实例数展开的图形计数，不包括文字。零代表该物理层不存在或在该顶层没有图形。请先核对层表，不能由零计数直接判开路。
- `points[].component` 为本次报告内按首次命中排序的正整数，未命中为 null。每个 `components[].bbox` 使用顶层整数 DBU，依次为左、下、右、上，取命中的整个分量在已选图层上的递归几何范围。不同文件中的编号不可直接比较。
- `nets` 独立检查同网各端子。无缺层时，命中两个或更多分量判 `open`，即使另有点未命中。若有缺层、只有一个端子或存在未命中且没有确证开断，则判 `unknown`。其余为 `connected`。同一物理端子分裂到不同分量也会显露。
- `isolation` 仅检查请求中实际列出的网对。两网共享分量即判 `short`，即使有其他层或点未测到。没有共用分量但存在缺层或相关网有未命中点则为 `unknown`，其余为 `isolated`。网内已连通仍可能发生跨网短接。
- `summary.unknown` 是待核网数，`summary.unchecked` 是待核隔离对数。短接优先于开断和待核。退出码 2 表示存在短接或开断，3 表示只有待核，0 表示所请求检查全部通过，1 表示输入、哈希、环境或写入出错。退出码 1 不应使用输出做判断。

采用 KLayout [LayoutToNetlist](https://www.klayout.de/doc-qt5/code/class_LayoutToNetlist.html) 的层级几何提取。读取时禁用文字和属性，导体层内部按几何连接，声明的切孔层分别连接上下导体。保留浮空子电路，使用电路、完整子实例路径和局部分量号联合标识，逐层变换全局外框。未用标签、网名或 DEF 声明合并分量。连接按引擎的几何接触规则判定，零面积接触、异常切孔与缺失包围应由工艺检查另行确认。

## 本轮复核

| 请求及报告 | 数据性质 | 实际结果 |
|---|---|---|
| [native 请求](examples/native.request.json) · [报告](examples/native.report.json) | PP_TEST_domain 测试版图导出的合成金属，层号只对应这个测试流 | 324 个图形，22 点，3 网连通，3 对隔离。三个分量外框与源矩形各自求得的范围一致 |
| [Caravel PAD 环请求](examples/caravel-chip.request.json) · [报告](examples/caravel-chip.report.json) | 实际公开 chip_io，仅 met3–met5 与 via3/via4 | 12 点，8 分量，4 网在所选范围内开断，6 对隔离 |
| [Caravel 整片请求](examples/caravel-full.request.json) · [报告](examples/caravel-full.report.json) | 同一版 caravel 顶层，相同的 12 个坐标及层表 | 4 分量，4 网连通，6 对隔离 |
| [短接请求](examples/demo-short.request.json) · [报告](examples/demo-short.report.json) | 自制金属桥 | 两网内部均连通，共用 1 分量，短接优先，退出 2 |
| [缺层请求](examples/demo-missing.request.json) · [报告](examples/demo-missing.report.json) | 自制错误切孔映射 | 2 网与 1 个隔离对待核，退出 3 |

Caravel 的 4 条低压网为 vccd1、vccd2、vssd1、vssd2。只从固定版参考表取有实例号的 12 个 met3 端子坐标，未把标签当成导线。两份报告各比较全部 66 个端点对的同分量关系，分别与 PAD 环的独立平面分组和整片既有层级分组 66/66 相符。整片对照使用同一类几何引擎。PAD 环与整片的判断范围不同，不能将独立 PAD 环观察到的开断直接判作整片故障。

[来源和校验清单](sources.json) 记录 [Caravel 固定提交](https://github.com/efabless/caravel/tree/27cbe49c90ba5362ad52c9968dd98e035c30c74f) 与 [open_pdks 层表](https://github.com/RTimothyEdwards/open_pdks/blob/12df12e2e74145e31c5a13de02f9a1e176b56e67/sky130/klayout/sky130.lyp)。上游许可见 [Caravel](LICENSE-caravel.txt) 和 [open_pdks](LICENSE-pdk.txt)。公开数据经筛选、重命名为坐标请求并重新提取。可在持有 [chip_io.gds.gz](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/gds/chip_io.gds.gz) 或 [caravel.gds.gz](https://github.com/efabless/caravel/blob/27cbe49c90ba5362ad52c9968dd98e035c30c74f/gds/caravel.gds.gz) 的本机使用相应请求复算。目录不包含原始版图库、商业工艺表或 KLayout 安装包。

## 资源边界

单线程提取，不落盘解压 GDS。请求最大 8 MiB，GDS 文件与解压流各最多 512 MiB，报告最大 32 MiB。导体和过孔各最多 32 层，采样点最多 50,000，网络最多 2,048，隔离对最多 4,096，命中分量最多 8,192。最多 10 万单元、64 层层级、500 万个展开实例及 1,200 万个选中图形。计数保护不等于进程内存硬限额，复杂图形的读取与递归外框仍消耗内存。只使用受信任的输入文件，建议先从必要金属层与关键端子开始。
