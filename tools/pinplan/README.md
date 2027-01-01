# 芯构第十一款工具 · PinPlan 2.7.0

双击 [PinPlan.html](PinPlan.html) 离线运行。网页只读本机选择的文件，不会自动启动 EDA 或写回工程。更换工程前请导出 `planning.json`。如要复算命令行、生成测试 GDS 或使用 KLayout，请先完整解压离线包。

## 2.7.0 原生 PAD 环交接

[查看本轮 Virtuoso 实测](PinPlan.html#native) · [导入回读](PinPlan.html#native-upload) · [错位拦截演练](PinPlan.html#native-mismatch) · [真实 Caravel 实例](PinPlan.html#caravel-ring) · [操作与复算](NATIVE.md)

在 IO 规划中选择「原生交接」。本版把保存时的放置 TSV、另一进程独立复开 TSV 与可选的 GDS/OASIS 几何报告分开核对。回读失败时保留诊断，阻止本次应用和实施文件导出。实测基于独立合成单元，未验证实际端子连接和工艺。

## 2.6.0 PCB 联合规划和信号反查

从[联合规划](PinPlan.html#pcb)检查封装脚与跨板目标。从[独立反查](PinPlan.html#pcb-check)读取自己的 KiCad 板图、D/E 网表或触点表，不需要完整芯片工程。[换版反例](PinPlan.html#pcb-revision)展示原候选的失配位置。查看[OrangeCrab 两版](PinPlan.html#pcb-orange)或[四板铜线图](PinPlan.html#pcb-copper)可追溯公开案例。自有板图只读取网络声明。输入格式、逐行编辑、复算与边界见 [PCB 使用说明](PCB.md)。

## 2.5.0 封装脚约束与原板兼容性

从[封装脚约束](PinPlan.html#binding)试改端口允许脚号及距离上限。从[实板对照](PinPlan.html#package)查询 QFN、WLCSP 和载板触点，在[换位复核](PinPlan.html#board)对照板网错位，或查看[同版 GPIO29 复位路径](PinPlan.html#reset-chain)。[操作与边界](BINDING.md)说明导入、脚号、复验方法和命令行。

## 2.4.0 电气预检和 PAD 改选

建议先看 [电气使用说明](ELECTRICAL.md)。点工程名，载入「PAD 改选 · 32 脚」，进入「电气预检 → PAD 选型」，可看到四个输出在慢工况下由超限变为满足。选择端口后可独立试算对端和负载。全程保留原方案，只有明确载入或应用操作才改变当前工作台。

- [选型演练](examples/electrical-selection.json) 逐项核对原单元与候选的电平、灌拉电流、总负载和内部距离。新的 `electrical` 分表也可以叠加在已有工程上。
- [完整电气演练](examples/electrical.json) 覆盖多工况共享回流、分边和 N−1 数量检查，以及正负向 ESD 支路。另有[缺项](examples/electrical-missing.json)和[冲突](examples/electrical-faults.json)两组反例。这些都使用合成数值。
- 「真实库核对 → GPIO 时序查表」读取 19 个 SKY130 工况。打开「MPW7 控制路径」可核对 38 个真实 GPIO 的复位码、端点和条件。原始时序表带 `dont_use=true`，控制器参考实现和工艺版本也与 MPW7 不同。证据范围见[来源说明](examples/gpio-NOTICE.md)。

可直接使用网页文件名加 `#pad-choice`、`#electrical`、`#electrical-reserve`、`#electrical-faults`、`#electrical-missing`、`#gpio-model`、`#gpio-paths` 进入对应页面。默认仍从原有 IO 规划工作台打开。

## 2.3.0 的两组真实工程复核

**Caravel 供电通路。** 点「真实芯片 → 供电通路复核」，切换「内核低层路径」或「附加 Q 轨」。`#supply-paths` 和 `#q-rails` 可直达。内核图显示原始金属矩形、起点、已核锚点和孔列。选择三条通路可查每层的完整坐标及 GDS 图形序号。可另存复核报告和当前页的几何输入。

- 整片 M3–M5 上的 395 个核心标注中，392 个连至本网络的供电分量。补查[三条低层路径](examples/caravel-core-paths.json)，各经过 7 个金属矩形与 6 个实切口，由 M4 经 M1 接回另一处已核 M4 锚点。合并后 395 个标注都有可追溯通路。局部显示采用整片坐标，图形按显示窗口裁剪，下面的表保留完整边界。
- 在独立 PAD 环中，38 个用户 GPIO 的 [VDDIO_Q 和 VSSIO_Q](examples/caravel-q-rails.json) 共 76 个端子各自接到 M4 环轨。每轨检查 17 种主单元和 811 处接缝。选 GPIO 可查看包装宏与底层标签、旋转后的坐标和两侧实例。200 nm 为检查采用的公共接触条带宽度。本步仅查 M4 条带，未按网名或用途合并。
- 该固定归档用例先核对四份资料的摘要，再复算图形。四份输入需属于同一公开提交。以下命令返回 3，结果在 `supply-audit.json` 中。这四份输入只包含独立环的 Q 轨，整片取点另见下节。要检查自己的版图，请使用「GDS 复核」和[离线提取说明](gds/README.md)。

```powershell
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --core-paths examples/caravel-core-paths.json --q-rails examples/caravel-q-rails.json --out run-supply
```

**整片上层接入。** 点「整片接入」或打开 `#q-top`，切换嵌入的 `chip_io` 和整片 `caravel`。在同一份 GDS 里分两次提取 M3 至 M5，先按金属和切孔连接，再比对标注。子层次 6,566 个点、整片 6,584 个点全部命中。整片多出的 18 个点为外部供电标注。VDDIO_Q 的 38 个端子与 vddio、vddio_2 两个 M5 焊盘标注同分量，VSSIO_Q 的 38 个端子与 vssio、vssio_2 同分量。两组彼此分离。不同提取中的分量编号不能直接比较。

增加第五份[整片取点记录](examples/caravel-upper-q.json)，将额外生成 `upper-supply-audit.json`。基础报告仍限于原四份输入的范围。两种命令均返回 3，提示还需验证真实工况。上述几何通路不能证明电流承载、噪声、ESD 或其他工艺约束合格。

```powershell
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --core-paths examples/caravel-core-paths.json --q-rails examples/caravel-q-rails.json --upper-q examples/caravel-upper-q.json --out run-upper
```

**定位同分量的实际接点。** 从整片页打开「钳位单元路径」或在本地页面末尾加 `#clamp-paths`。四只高压钳位 PAD 分别有左右两条可追溯路径。选择实例、左右端或放大两个孔位，可以按[局部图形](examples/caravel-rail-bridges.json)复查 M4 接片、VIA3 和 M3 导体。M3 用原始多边形和严格落在其内部的矩形共同表示，检查会拒绝跨越凹口的矩形。

归档的 IO 包装宏中，电源 PAD 将 VDDIO_Q 接入 VDDIO，地 PAD 将 VSSIO_Q 接入 VSSIO。四个实例的门级声明和八条局部金属路径与此相符，16 个 VIA3 切孔逐个核对。局部导体可达不代表钳位实际工作状态或承载能力。以下命令使用六份输入，返回 3，并分开保存独立环、整片上层、钳位单元三个范围的报告。`rail-bridge-audit.json` 的测点采用整片坐标，矩形采用包装宏局部坐标，单位均为 nm。

```powershell
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --core-paths examples/caravel-core-paths.json --q-rails examples/caravel-q-rails.json --upper-q examples/caravel-upper-q.json --rail-bridges examples/caravel-rail-bridges.json --out run-clamps
```

**TinyTapeout MPW7 的逐项线长。** 在「22 与 24 号接入布线」中点「逐项线长变化」，或打开 `#lengths`。选原分配或五个独立布线副本，按管脚编号或逻辑信号名对齐。可筛选换位项、全部端口或四个锁定端口。下载始终保留全部 30 行，`index` 记录索引方式，`before` 和 `after` 为用户区实际走线中心线长度，`estimateBefore` 和 `estimateAfter` 为端点中心曼哈顿距离。网页用 µm，CSV 和 `access-audit.json` 的 `lengths` 字段用整数 nm。

| 以加严优选为例 | 原走线 µm | 新走线 µm | 变化 µm |
|---|---:|---:|---:|
| GPIO22 | 3,730.500 | 3,759.480 | +28.980 |
| GPIO24 | 3,513.650 | 3,375.190 | −138.460 |
| inputs[1] | 3,730.500 | 3,375.190 | −355.310 |
| inputs[3] | 3,513.650 | 3,759.480 | +245.830 |

上两行按管脚，下两行按逻辑信号，是同一次换位的两种算法。各自合计均减少 109.480 µm，不能将四行相加。固定试验不应用临时保留列表。位序有变化时，需要重新核对外部接口、约束、固件和时序。

## 2.2.1 的隔离重排

在「工程管理」选「隔离重排」，或把 `#isolation` 加到本地页面地址末尾。此[独立示例](examples/isolation-retry.json)的模块位置与默认工程不同。勾选「最远回流与最小隔离不退步」和逐根键合保护后，初排最小间距 402.25 µm 成为保护门槛，工程规定的绝对下限为 300 µm。第一次试排只剩 389.75 µm，触发一次受限重排。复核后最近的 `dout[2]` 和 `ain_p` 保持 402.25 µm，7 个 PAD 移动，填充从 118 减到 110，内部估算总距离从 21,364.25 降至 20,885.00 µm。

重排从原始位置开始，按每对高速与模拟端口的间距余量限制两端向对方靠近的幅度，再以最终坐标复核。若关闭额外保护，仍遵守工程下限。两轮合计最多检查 16 万个候选位置、1,200 万次状态转移。超预算或没有合规改进时保留初排。此方法可能漏掉可行解。只要首轮已满足条件，就沿用其结果。

`plan-report.json` 中的 `refinement.isolationRetry` 记录首轮值、复核门槛、端口对数量和受限端口。用下列命令在新目录复算。示例返回 3，提示还需提取本版环网及钳位连接。

```powershell
node io-cli.mjs --input examples/isolation-retry.json --out run-retry
```

另有三个离线直达入口。`#mpw7` 打开复位接点对照，`#io-sites` 打开模块端点与绑定，`#rewire` 打开局部改线的加严方案。切换工程前请先保存当前输入。

## 从端口到供电分区

1. 打开 [Bridge_Domains32](examples/domains32.json)。初始只有 5 个锁定管脚，PAD 位置表为空。候选为 29 个 PAD、4 个角单元与 118 个填充单元。上方的原方案统计保留输入缺项。候选统计显示重新规划的结果。
2. 点「供电轨道」。VDD18 和 VDD33 各占一段，VSS 绕满一圈。点击图中的网络高亮轨道，再次点击取消。两个红色编号对应下方隔断表。此处各处间隙均为 6 µm。示意线宽经过放大。
3. 点「优化位置」，在同一组绑定上比较三种偏好。默认按 0.25 µm 步长、100 µm 半径试排，并保护最远回流和最小隔离。「预览」在工作台中载入新候选，原方案可撤销。新位置的旧连接报告作废，必须重新提取。
4. 点「真实芯片」，查看同版 Caravel 在 PAD 子模块与整片上的实际金属分量、隔断截面、默认配置及电气条件。点「GDS 复核」可对照两层级的提取结果，或上传自己的请求和报告。
5. 点「核对回读」检查 Virtuoso 实例。分区方案还可以导入同一测试单元的第二份金属 TSV。导出报告同时记录实例快照匹配、图形比对、网内分量和跨网隔断。

默认工程是合成示例，包含 22 条信号保护路径的演练证据。可在工程菜单切换到[跨接反例](examples/domains-bridged.json)或[缺证据输入](examples/domains-missing.json)。旧的[整圈规划](examples/ring32.json)、[断路示例](examples/ring-broken.json)和[普通规划](examples/planning.json)均可单独打开。旧项目不自动加入分区或位置优化。

### 位置优化如何取舍

固定单元、绑定、边位与顺序，保留锁定项、手工和导入位置以及供电和地线 PAD。相邻差分对整体平移，其余差分对保持原位。每个端口到模块中心的曼哈顿距离不得变长。搜索会检查内引线、角部、间距、填充可达性和回流限制，再按完整规划、贴边、分区与金属几何重新核对。若没有可接受的改进，保留初排并记录原因。

| 保护回流与隔离时的候选 | 移动 PAD | 填充数 | 总距离 µm | 最远回流 µm |
|---|---:|---:|---:|---:|
| 初排 | 0 | 118 | 22,222.25 | 1,145.389 |
| [填充优先](examples/guarded-fillers.json) | 13 | 96 | 21,655.25 | 1,145.389 |
| [折中](examples/guarded-tradeoff.json) | 13 | 98 | 21,545.25 | 1,145.389 |
| [距离优先](examples/guarded-distance.json) | 13 | 117 | 21,508.50 | 1,145.389 |

初排和表中三案最小高速与模拟隔离均为 402.25 µm。最大键合投影为 1,038.513 µm，最大角度为 42.961°，交叉数为零。回流按信号 PAD 到声明回流网上最近地 PAD 的直线距离估计。该数值的变化不能代替实际回路阻抗或噪声分析。

[优化参数](examples/refine.json)中 `step` 和 `radius` 的单位为 µm，分别为移动步长和最大单边位移。半径最多 250 µm，单向最多 1024 步。`objective` 选 `fillers`、`distance` 或 `tradeoff`。前两种分别优先最少件数与最短加权距离，再用另一项打破平局。折中方案最小化加权距离与件数折算距离之和，例中 `fillCost=10` 表示每个填充折合 10 µm，这是演练偏好。沿同一边进行离散动态规划，未搜索跨边重新绑脚、不同单元或全局布线路径。

界面的 `preserveReturn` 默认勾选，另外限制最远回流距离和最小隔离不得退步。分表中省略此项只按工程限值。[只按工程限值的紧凑方案](examples/domains-compact.json)减少到 93 件填充，内部距离为 21,635.25 µm，最远回流增加到 1,162.789 µm。该方案用于独立原生测试，需同时评估减少的件数与增加的回流距离。

勾选「每根键合投影均不增长」或设置 `preserveBond=true` 后，工具会按管脚逐根比较 PAD 中心到内引线端的平面直线距离，先过滤移动点，再用完整坐标复核。该项默认关闭。弧高、线长与模流需另行分析。结果中的 `bondTotal` 是所有投影之和，`shifted-pads.csv` 中的 `bondBefore` 和 `bondAfter` 是每个移动 PAD 对应的投影，单位为 µm。

| 折中设置 | 填充数 | 内部总距离 µm | 键合投影总长 µm | 变长根数 |
|---|---:|---:|---:|---:|
| 初排 | 118 | 22,222.25 | 25,125.437 | 0 |
| 回流与隔离保护 | 98 | 21,545.25 | 25,208.187 | 7 |
| [再加逐根保护](examples/protected-tradeoff.json) | 112 | 21,859.75 | 25,048.754 | 0 |

最大投影相同仍可能有个别键合变长。两项都勾选时，折中方案 6 根缩短，23 根不变。距离优先会增加至 122 个填充单元，内部总距离缩短到 21,826.00 µm。预览前可展开每根的变更。

### 分区输入与隔断

[domains.json](examples/domains.json) 按 `pinplan-domains/1` 声明。每条轨道的 `id` 唯一。`offset` 为轨道中心距边带外沿的距离，`width` 为线宽，`gap` 为分区入口的隔断长度，单位均为 µm。`regions` 每项指定一个 `net` 和起始实例 `start`。从西边向南，沿南边向东、东边向北、北边向西。每个区域从首实例开始，止于下一个首实例之前。单一区域表示闭环，间隙必须为零。多区域必须留出正间隙，且不能占完整个入口段。

每条声明的电源地网占一整圈或一个连续区域。同轨道不能混用供电和回流。所有供电端子及钳位声明引用的电源、地必须位于相应区域。缺少显式区间、轨道相触、越界、跨区或旧版快照都会提示。等深矩形边带模型不处理不同深度的实际工艺单元，真实 GDS 可走独立探点流程。

导出区包含 `rail-partitions.csv`、`rail-breaks.csv`、`metal-plan.svg`、`metal-reference.json`。版本 2 的[连接报告](examples/domains-nets.json)记录规范化轨道参数，隔断处 `joined=false` 且两侧实际分量不同。仅有不同网名，或仅有一个过孔标签，都不构成隔离证据。`verified` 表示该网符合声明，`closed` 专指整圈连通。

### 独立原生试验

`create-ring.il` 仅放置实例。`create-metal-test.il` 已包含同版放置脚本，在全新的测试单元中调用下面的入口。两份脚本不能依次在同一个目标单元上执行。执行前请核对测试技术、主单元、单位和文件路径。原有单元及输出文件不得覆盖。

```lisp
load("create-metal-test.il")
ppMetalCreateTest("PP_TEST_demo" "PP_RING_demo" "/tmp/ring_new.tsv" "/tmp/metal_new.tsv")
```

测试轨道使用 M5，探针使用 M6，VIA5 以 360 nm 方形切口示意。示例用 5 nm 网格，每个切口在两层上分别查 80 nm 包围。仅适用于采用对应层与尺寸的独立测试，不能把这些条件套到公开 SKY130 工程。形状编号用于逐项复核，连通分量从几何独立计算。同层正面积重合或正长度共边可连通，孤立点接触待核。过孔须在两层分别有正面积接触。局部缺失、跨接与隔断侵入单独报告。

测试探针位于合成主单元上方。即使图形与实例回读全部相符，仍不能确认主单元端子、器件级 ESD 路径和放电能力。单独的 `connections` 证据仍须导入。本工具不代替 DRC、LVS、EM/IR、噪声、寄生或可靠性签核。

### 从已编程版图复核 GPIO

在「真实芯片」中打开「已编程实例 · MPW7」。这个独立实例取自 [TinyTapeout MPW7 公开归档](examples/mpw7-NOTICE.md)，和 Caravel 参考模板使用不同的顶层与提交。选择任一 GPIO 或任一位，页面会显示角色、接点位置和门级与版图的电平。界面可下载[提取表](examples/mpw7-programmed.json)与复算结果。

38 个 GPIO 的 RTL 与门级值逐一相同。逐个读取最终 OASIS 的 13 位连接后，37 个 GPIO 完全相同，494 位中有 493 位相同。GPIO29 的第 3 位预期接高，实测归档接点接低。MCON 67/44 框左下角在 caravel 坐标 (51.410, 3231.825) µm，最外层坐标 (57.410, 3237.825) µm。框为 170 × 170 nm。该例的命令行退出码为 2，报告保留差异。复位码、用户模块的输入输出方向和固件运行时状态须分开看待。

命令行只读同一套 38 口结构。检查实例、坐标、区域、模式和接点后，从低位到高位重建编程字，再独立比较门级与复位定义。即使输入汇总或宏名声称一致，也会报告逐位差异。该步骤复算输入的接点数据，原始 OASIS 追线需要另行执行 KLayout 提取。

### 用实际模块引脚评估分配

打开「真实芯片 → 已编程实例 · MPW7 → 模块端点对照」。选择 GPIO 后，绿色路径高亮原 DEF 走线。橙色虚线只表示候选距离。点「保留此脚」会按新增锁定条件重新分组，原工作台和真实芯片数据不变。四种模式可以一并导出。

[原始端点与走线表](examples/mpw7-sites.json)保留 30 条用户数据网和 150 个实际端点。控制器到用户模块边界、边界到 GPIO 控制单元、控制单元到 PAD 分三段核对，均为 30/30。第一段有 178 条 DEF 线段、131 个过孔，归档 OASIS 逐段、逐孔覆盖。后两段仅核连通。不把控制单元内部有源路径视为直通导线。

扫描控制器尺寸为 230 × 100 µm，左下角在 caravel 坐标 (406.54, 1473.59) µm。用户区尺寸为 2920 × 3520 µm。边界引脚的矩形跨边，实测 30 个中心均外伸 1.2 µm。保持真实坐标。DEF 原始中心线合计 103,474.110 µm，未计过孔高度。下表从引脚中心估算曼哈顿距离。走线可以接在引脚框边缘，估算值并非实布下界。

| 约束与偏好 | 改绑数量 | 端点总距离 µm | 最长距离 µm | 变长数量 | 最大增量 µm |
|---|---:|---:|---:|---:|---:|
| 逐口不变长 | 0 | 103,207.890 | 5,973.840 | 0 | 0 |
| 总距离优先，同值时少改绑 | 2 | 102,930.970 | 5,973.840 | 1 | 79.110 |
| 总距离优先，同值时降峰值 | 4 | 102,930.970 | 5,893.870 | 2 | 973.360 |
| 峰值优先，同值时缩短总距离 | 4 | 102,930.970 | 5,893.870 | 2 | 973.360 |

两脚改绑交换 22 和 24。四脚改绑再交换 15 和 18。默认锁定 10、11、29、37，分别是独立时钟、控制、配置差异和独立输出。其余 26 个数据端按总线、用户方向、电气区域、控制归属、复位码、输出使能和控制实例名前缀分为 7 组。在同组内进行一一分配。若局部线网、外部任一段或者编程证据缺失，对应脚保留。附加锁定后，峰值目标仅对剩余可交换端求解，全体峰值另列。候选会改变外部位序，原设计保持不动。封装要求、固件、时序与实际布线均需复核。

命令行可附加 `--hold 15,22`，不得重复。此组数据已知有一个复位码冲突，仍可进行只读对照，命令行退出码为 2。对自有的固定位置对照，`--benchmark` 也支持 `guardIndividual=true` 和目标 `peak-sum-changes`。前者约束每个端口自身的目标距离之和，后者先压低可交换端口的峰值。

### 从端点估算到实际改线

在模块端点对照中点「22 与 24 号实际改线」。该页只读验证归档的固定换位试验，独立于临时保留列表。窗口坐标以 `user_project_wrapper` 左下角为原点。切换干线或输入位可在相同比例下对照原图与候选。点击「529 组筛选明细」可逐格查看同层和跨层间距。局部副本仅含用户区走线和端口金属，原工程和归档均未改写。

| 方案 | 两网中心线 µm | M1 / M2 最小间距 nm | 移动过孔 | 金属增删面积之和 µm² |
|---|---:|---:|---:|---:|
| 原布线 | 7,244.150 | 140 / 260 | 0 | 0 |
| [沿用原轨道，改动最小](examples/mpw7-routes.json) | 7,134.670 | 140 / 260 | 2 | 16.1104 |
| [扩展轨道，加严优选](examples/mpw7-expanded.json) | 7,134.670 | 480 / 260 | 4 | 73.5824 |

按固定边界编号统计，GPIO22 线长增加 28.980 µm，GPIO24 缩短 138.460 µm。两网合计缩短 109.480 µm，过孔合计仍为 7 个，30 网总长变为 103,364.630 µm。这里是两条实际走线在独立布线副本中的改动量。前一表的 276.920 µm 则是按逻辑端口跟踪、从引脚中心估算的变化量。两者计量口径不同。

- 原轨道只允许 191.250 和 192.950 µm 两个 Y 值，四种组合均符合研究的基础条件，均未达到 150 nm 加严金属间距。添加邻障后按 340 nm 节距枚举 23 × 23 组，检查区域向外扩展 3.2 µm。347 组重叠，101 组金属间距不足，27 组切孔间距退步，余下 54 组。
- 加严优选让两段互不相接的 M1 位于 Y = 193.970 µm。目标线的 M2 间距仍为 260 nm，VIA1 按方形扩展量测的间距仍为 2,610 nm。先比较两网总长、移动过孔数和增删金属面积之和，最后以轨道坐标打破平局。完整复开只覆盖原布线、原轨道的四案和扩展优选。其余点为几何筛选。
- 同版公开 SKY130 普通金属规则中的 M1、M2 最小线宽和间距均为 140 nm。150 nm 在此是额外的金属间距实验目标，另有 VIA1 切孔边长 150 nm 的独立尺寸要求。加严结论只针对两条目标线。外围未改动的邻线仍有小于 150 nm 的间距。不能据此认定整个窗口达标。
- 每次复开核对 30 对端点和独立分量、178 段线及 131 个过孔。网页从已提取的矩形和走线重算局部图形、长度、间距、改动面积及排序。完整复开、全片 LVS、工艺 DRC、噪声、寄生与时序需要专用环境。外部位序改变，保留原设计，候选不自动写入约束或固件。

### 复算与导出

每次运行使用全新的输出目录。普通运行退出码 0 表示所选预检通过，1 表示输入或执行失败，2 表示冲突，3 表示资料不足。有意保留的模板差异、缺少真实连接证据或未覆盖的端子，会影响对应命令的状态。GDS 模式只对所列探点和隔离对下结论。

```powershell
node io-cli.mjs --input examples/domains32.json --out run-a
node io-cli.mjs --input examples/domains-bridged.json --out run-bridge
node io-cli.mjs --input examples/guarded-tradeoff.json --out run-trade
node io-cli.mjs --input examples/protected-tradeoff.json --out run-protected
node io-cli.mjs --programmed examples/mpw7-programmed.json --out run-mpw7
node io-cli.mjs --programmed examples/mpw7-programmed.json --sites examples/mpw7-sites.json --out run-sites
node io-cli.mjs --programmed examples/mpw7-programmed.json --sites examples/mpw7-sites.json --hold 15,22 --out run-held
node io-cli.mjs --programmed examples/mpw7-programmed.json --sites examples/mpw7-sites.json --routes examples/mpw7-routes.json --search examples/mpw7-expanded.json --out run-wires
node io-cli.mjs --input examples/domains32.json --readback ring_new.tsv --metal metal_new.tsv --out run-pair
node io-cli.mjs --extraction examples/caravel-domains.json --profiles examples/caravel-instances.json --out run-chip
node io-cli.mjs --probe-request gds/examples/caravel-chip.request.json --probe-report gds/examples/caravel-chip.report.json --out run-local
node io-cli.mjs --probe-request gds/examples/caravel-full.request.json --probe-report gds/examples/caravel-full.report.json --out run-full
```

[离线提取说明](gds/README.md)包含工艺层表、端子采样、多点端子、隔离对、原始 GDS 摘要与命令。Python 适配器依赖 KLayout。网页与 Node 命令行只需原始请求和对应的报告，会核对请求原始字节的 SHA-256。更改换行或重新排版请求后，应重新提取。复算只验证观测记录的一致性，不能为外部资料的真实性背书。

### 真实工程的读法

[Caravel 分层提取](examples/caravel-domains.json) 与[同版 GPIO 配置](examples/caravel-instances.json) 均来自固定提交 27cbe49。独立 PAD 子模块有 6,504 个主网端子可查，14 条主网中 10 条分别位于单一分量。整片限定 M3 至 M5，6,490 个边环端子覆盖 14 条独立主网。4 条低压网在子模块各分两段，在整片才接通。原分层表未覆盖的 3 个内核探点与 76 个 GPIO 附加端子，在「供电通路复核」中分别补查低层路径和独立 PAD 环。北侧隔断 VDDA 和 VSSA 的 M5 截面间隙分别为 4.365 与 4.670 µm。

38 个 GPIO 的位置和 304 个主供电端子均与公开资料对齐。复位意图与未编程模板有 115 / 494 位不同，不能由此推断最终用户配置。[工况说明](examples/caravel-conditions.json)核对 21 份 Liberty，其中 3 份文件同时位于两路资料所列电压范围。不同方向的条件电流没有被改写成驱动档位。点「真实库核对」另查本机 SKY130A 与上游 IO 单元的字段来源。[公开工程出处](examples/caravel-NOTICE.md) · [IO 库出处](examples/sky130-NOTICE.md)

## 使用自己的角单元、填充库与电气资料

在「规划输入」中按需载入下列表格。完整规划工程可用 `planning.json` 存取。普通 `candidate.json` 仅含已规划的 IO PAD 与常规工程，角单元、填充和证据保存在规划工程和交接文件内。切换原方案与候选时，外圈和连接检查默认针对候选。改变管脚、单元或位置后须重新核对证据。

| 输入 | 使用方法 |
|---|---|
| [kit.json](examples/kit.json) | `edge` 为裸片边缘至边带外沿的距离，`depth` 为边带深度。SW、SE、NE、NW 四个角各指定库、主单元和朝向。填充表写入沿边宽度及西南东北各边的 OA 朝向。单位 µm。 |
| [capabilities.json](examples/capabilities.json) | 每项包含 `cell,scope,field,value,source,ref`。`scope=pad` 对应外部 PAD 级能力。工作条件、内部引脚、配置与说明仅作参考。原声明与证据冲突时停止选用。`driveOptions` 为离散 mA 数组，指定后按档位精确匹配。 |
| [connections.json](examples/connections.json) | 示例含合成证据。实际工程从「环与 ESD」导出本版空白模板，使用同一次提取的真实分量 ID、端子及接点证据填写。切勿将合成数据改名后用于实际工程。 |

外圈模型要求四角为深度相同的正方形，四边 PAD 与填充单元贴齐同一条等深边带。使用 1 nm 整数边界，允许半格实例中心，原有 PAD 不移动。按边逐段搜索最小未填长度，再最小化单元数。若有剩余、重叠、尺寸不符或朝向冲突，可查看诊断，不能导出放置文件。最多 4096 个实例、128 个填充规格，超出计算范围会提示拆分或简化规格。

电气证据表是可选输入。导入后，参与自动选型的单元必须具备对应能力证据。输入单元需确认用途、方向、标称电压和标准，输出及双向数字单元还需驱动上限。模拟、电源及地按各自用途核对。实际工况、电压容限、模式和驱动规格由资料提供者确认。未启用此表的旧工程沿用原单元声明。

## 电源环与 ESD 证据

未提供供电分区时，按 2.1 的完整单圈模型核对每条电源地网。连接模板从西边自北向南，经西南角沿南边向东，再经东边和北边返回西北角。分段供电需要使用上文的分区表及版本 2 连接模板。

- `instances` 绑定工程名、实例、库、主单元、朝向与位置。`ports` 绑定端口、封装管脚、PAD 端子及实际连通分量。
- `segments` 为每个网络的每个实例记录入口和出口端子。`through` 表示单元内实际贯通，`joined` 表示出口与下一实例入口已连接。`true` 需要提取证据，`false` 表示断开，空值表示待核。单凭同一个节点号不能证明路径形成闭环。
- `paths` 对应信号端、钳位类型和实例、电源及回流地的端子与分量。`source` 请填写可追溯的报告标识，`synthetic` 须如实声明。工具不会从外框贴合、网络名称或脚本执行成功推定导通。
- 缺证据时可先导出独立放置测试所需资料，CLI 退出码为 3，不能应用为通过的候选。已知断路、短路、错版或其他冲突时退出码为 2，停发 SKILL、DEF、Tcl、放置表。要在新布局上重新提取，可用「移除连接证据」明确撤掉旧记录，保留原工程副本。
- 命令行复算示例如下。请为每次运行使用全新的输出目录。

```powershell
node io-cli.mjs --input examples/ring32.json --out verified-demo
node io-cli.mjs --input examples/ring-broken.json --out open-demo
node io-cli.mjs --input examples/ring-missing.json --out pending-demo
node io-cli.mjs --input examples/ring-missing.json --connections examples/connections.json --out imported-demo
node io-cli.mjs --input examples/planner-empty.json --name Bridge_Ring32 --kit examples/kit.json --capabilities examples/capabilities.json --connections examples/connections.json --out split-demo
```

默认示例用到 PP_DEMO 和 PP_EDGE 两个合成库。后者提供一个方形角主单元及 11 个填充主单元。离线包不含版图库、工艺设计套件或许可证。放置脚本 create-ring.il 没有布线，也不执行 DRC、LVS、寄生提取、ESD 电流或可靠性签核。`pad-placement.csv` 的 `role` 标识 pad、corner 或 filler。`rail-continuity.csv` 和 `esd-paths.csv` 记载输入连接证据的核对结果，不能代替生成后布局的验证。

## 继续使用基础 IO 规划

从左上角工程菜单选择合成示例 [Bridge_Plan32](examples/planning.json)。在「IO 规划」比较原方案和候选，选中 PAD 查看关联模块、可行管脚数、电压与驱动要求。点击「调整约束」指定边、单元、权重或管脚。手动改绑到已占用的管脚会交换两个端口。勾选锁定可让后续规划保留该绑定。

「工程对照 → Caravel · 填充对照」复算[开源版图中的实际间隙](examples/caravel-gaps.json)。固定功能实例和四角，只比较原有宽度集合能否用更少的单元填满同样长度。输入以每个间隙的 `side/from/to/width/original` 记录芯片边、前后实例、间隙长度和原填充宽度序列，单位 µm。每段可额外指定 `locks`，以 `index`（从 0 开始）和 `instance` 固定原序列里某个填充单元的位置。仅按宽度时 669 件可降至 665 件。固定紧邻供电分区断点的三个实例后仍需 669 件，应保留原设计。可用 `node io-cli.mjs --gaps examples/caravel-gaps.json --out run-gaps` 复算。该工艺的外框深度与供电分区不同于默认示例。结果不会生成替换脚本或改变实际版图。来源及适用范围见[开源资料说明](examples/caravel-NOTICE.md)。

## 从空 PAD 表开始

1. 打开「规划输入」，在「完整工程」中选择 [planner-empty.json](examples/planner-empty.json)。该例有 5 个锁定管脚、7 个模块、29 个端口和 32 个封装位置，初始没有 PAD 实例。先试算，再点「载入并预览」。
2. 切换原方案与候选，检查 29 个新 PAD、差分对、电源地、数模分区和内引线。白点表示锁定。方框是模块中心标记，连线表示归属。缩短指标按中心之间的曼哈顿距离计算，未计绕障、过孔和实际布线路径。
3. 在「供电与隔离」检查电源地的需求、分边和实际数量，查看模拟与高速 PAD 中心的最近直线距离，以及到指定回流网最近地 PAD 的距离。未使用外圈连接证据时，ESD 预检仅核对钳位与供电回流声明。噪声、寄生、实际钳位连通和放电能力要另行提取、仿真与验证。
4. 导出 `planning.json` 保留原工程、约束与原始库证据。此文件可含完整 LEF 和 OA 快照，请按原始资料的保密级别管理。`candidate.json` 仅保存常规工程与候选结果。确认预检通过后可应用，Ctrl+Z 撤销。关闭前请主动导出，页面不自动保存。
5. 点击左上角工程名可切回 Bridge_Anchor32 等旧示例。原版管脚、ASIC、供电、Virtuoso 和封装联检入口保留。已带 OA 绑定或物理键合资料的工程不自动重排，建议从独立的未绑定规划工程开始。

## 使用自己的资料

选择「规划输入 → 空白工程」，按下表逐项读入文件或粘贴文本。选择当前工程时只覆盖编辑过的表。选择完整工程时以该文件替换整个输入，再叠加分表。导入前可试算。所有 CSV 使用 UTF-8，坐标以裸片中心为原点，X 向右、Y 向上，单位 µm。表格和原生映射可用默认示例的「下载模板」查看。

| 输入 | 用途与边界 |
|---|---|
| 顶层 Verilog 或端口表 | 常见可静态展开的端口声明。先展开宏和参数。另有端口约束时逐位核对名称和方向，缺失电气参数待核。 |
| 封装管脚、内引线、尺寸 JSON | 以封装图纸声明位置和管脚能力。可选补算仅适用于连续编号的四边封装，必须由图纸复核。 |
| 单元电气 CSV、LEF、OA 快照 | 电气表提供用途、方向、标称电压、标准、驱动与沿边宽深。用 LEF 的 PAD 宏、OA 实例外框及显式朝向交叉核对。LEF 限 24 Mi 字符。仅有几何的宏不可自动选用。 |
| [模块位置](examples/modules.csv) | `name,x,y`。模块中心须在裸片内。 |
| [端口关联](examples/links.csv) | `port,module,weight,side,cell`。权重为正数，默认 1。边 W/S/E/N 和指定单元可留空。锁定绑定在端口表中声明。 |
| [原生映射](examples/io-masters.csv) | `cell,lib,master,west,south,east,north`。按实际主单元和每条边的 OA 朝向填写，不推断工艺许可。 |
| 电源、分区、钳位和 [隔离规则](examples/noise.json) | `fast` 列出额外高速数字端口，时钟自动纳入。没有额外高速端口时显式填空数组。`isolation` 为隔离下限，`returnLimit` 为同网地距离上限。|
| 已有 PAD | 可从空表生成。保留手工、导入坐标和锁定位置。 |

按管脚用途、电压、方向、标准、驱动、所在边、锁定、分区与键合投影过滤，再将差分 P/N 作为整体进行分组最小成本匹配。优先满足绑定数，在可行位置间缩短加权距离。排环后按实际中心重新计算并检查。新增物理冲突会撤回本次排环，隔离和回流等额外检查有问题时禁止应用与放置文件导出。候选是一次筛选和匹配结果，不保证全局布线最优。过大的分组会提示拆分。

## 命令行复算

解压离线 ZIP，在解压目录运行。使用 Node.js 24 测试，运行时不需要安装第三方包。每次指定新的输出目录，命令拒绝覆盖。

```powershell
node io-cli.mjs --input examples/planning.json --out run-a
node io-cli.mjs --input examples/planner-empty.json --out run-b
node io-cli.mjs --input examples/planner-base.json --modules examples/modules.csv --links examples/links.csv --masters examples/io-masters.csv --oa examples/bridge-oa.tsv --noise examples/noise.json --out run-c
node io-cli.mjs --benchmark examples/caravel.json --out run-d
node io-cli.mjs --benchmark examples/tt02.json --out run-tt
node io-cli.mjs --help
```

退出码 0 表示当前模式的规划预检通过或对照已完成，1 表示读写或格式错误，2 表示冲突或回读差异，3 表示资料不足。原生及后端输出另看 `plan-report.json` 中的 `nativeReady`、`native.issues` 和 `backend`。缺项时保留候选、报告、对照图和可编辑表格供核对，不生成未通过门槛的放置文件。常规工程仍使用原有 `cli.mjs`。

## 后端及原生布局

- `pad-ring.def` 按裸片左下角为原点，以 1000 DBU/µm 和 FIXED 记录变换后外框左下角。朝向按 [LEF/DEF 5.8 COMPONENTS 对照表](https://studylib.net/doc/28074271/lefdef-5.8-language-reference) 转换。需提供同名、同尺寸、轴向和原点相符的 LEF。只含实例放置，无网络布线。
- `io-constraints.tcl` 在 Tcl 8.5+ 中定义 `::pinplan_io` 字典，包含 ports、pads 和 rails。位置相对裸片中心，单位 µm。可用 `dict get $::pinplan_io ports {reset_n} pad` 查询。该字典供后端脚本读取，未自动执行布局、时序或工艺命令。
- `create-ring.il` 只定义函数。请先准备独立、已绑定目标技术的 `PP_TEST_` 测试库和真实主单元。示例里的 PP_DEMO 是专用测试库，离线包不含版图库或 PDK。用实际路径加载脚本，再显式执行下面的调用。目标必须是全新单元，TSV 也必须是全新路径。

```lisp
load("/path/to/run-b/create-ring.il")
ppRingCreateTest("PP_TEST_demo" "PP_RING_demo" "/path/to/new-readback.tsv")
```

脚本检查主单元外框、放置、保存并只读复开校验。用「核对回读」导入 TSV，或运行 `node io-cli.mjs --input examples/planner-empty.json --readback new-readback.tsv --out run-e`。脚本只放置实例。启用外圈时包含角单元与填充单元，仍未生成供电环布线或 ESD 连线。无法据此认定通过 DRC/LVS、可靠性或签核。

## 公开工程对照

「工程对照」直接复算 [Caravel 位置数据](examples/caravel.json)，也可导入同格式 JSON。原工程的 38 个用户 GPIO 对应 143 个目标端点。按本次假设锁定 18 个端口，其余在相同供电区和同一边的 4 个分组内交换。逐端点等权计算后，原值与最小值均为 84,609.575 µm，无需换脚。该工程的用户区为空模板。详见[来源、转换和许可](examples/caravel-NOTICE.md)。自定义输入中的球位和名称必须唯一，每个端口须有目标点。所有坐标须共用原点并落在 1 nm 网格，每个可交换分组最多 160 个端口。此模式只比较既定位置，不向工程写回。

切换至 [Tiny Tapeout 2](examples/tt02-domain.json) 可以复算真实用户区 75 个有内部连接的接口。按默认构建的参考供电区边界保守分组，固定 69 个，只允许 6 个选择位在两组内交换。保留 [2.0 的原输入](examples/tt02.json)供复算。`sum-peak-changes` 先最小化总距离，再最小化可交换端口中的最长距离，最后减少改绑数。总值 234,206.210 µm 不变，可交换组的最长值从 5,933.840 降到 5,866.820 µm。全体 75 个接口的最长值仍为 5,938.900 µm。此假设需要同时改变位义、RTL 和外部驱动，不能直接使用。详见[来源和测量边界](examples/tt02-NOTICE.md)。

## 三维焊点定位公差联检

从工程菜单选择 [Bridge_Anchor32](examples/anchor32.json)，沿用 1.8 调整后的线弧、线径和净距要求。B17A 与 B17B 的标称净距为 9.5110 µm。固定焊点、仅考虑线弧和结构公差时，可达净距为 9.3817 µm。再允许两端独立偏移，净距可降至 7.4087 µm，低于 8 µm 的要求。

1. 点“播放”或拖动滑杆，查看两根线和最近点。点“临界位”定位这条样本路径上一处净距等于要求的位置。双击或按 Home 复位视角。“位移明细”列出双方的两个端点、各自中间点的变化和最近点，可导出单项 JSON。
2. “本线 XY”编辑选定线在裸片端和封装端的水平位移半径，输入沿用[逐线公差表](examples/tolerances.csv)的 diePosition、landPosition。“双端 Z”设置工程级两端高度偏差。示例半径各 0.5 µm，高度偏差分别为 ±8、±6 µm。0 表示固定，留空表示资料不足。两端标称高度仍由 wireLoops 提供。
3. “调整预览”只平移本线的中间点 Z，在弧高范围内按跨度的 1/16 依次搜索相邻档位并尝试两侧边界。预览后才修改。示例将 B17A 的中间点从 220 降至 210 µm，双端可达净距升至 8.2798 µm。全工程最紧线对随后是 B26A 与 B26B，样本余量 +0.2498 µm。此搜索只保证给出的候选经过复核，不保证找到所有可行调整。无关线的已有问题可能继续保留。
4. 点“弧高”查看每根线相对于较高焊点的高度范围。再切换“结构”，搜索 B17B 或 R17，检查端点偏移对封装净空的影响。“固定焊点”可查看上一版的装配检查。已有装配工程点表格下方“启用双端定位”即可开启，关闭联检可保留原始资料。
5. 点工程名切到 [Bridge_AnchorMissing32](examples/anchor-missing32.json)。仅 B17B 缺少封装端水平位移半径，相关 29 个线对和 3 项结构保留待核。盖板与弧高不依赖水平位移。Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保留修改。

每个端点的可动区域由水平圆盘和独立高度区间组成，中间点 XY 固定、Z 沿用装配公差。在线段内部根据位置插值允许范围。按最大全线径计算外缘距离。复核逐项寻找可重放的样本，安全判断依据覆盖允许范围的下界。样本明确超限即判为可达超限，不能判定时保留区间未决。各项最坏位置不一定同时发生。未叠加二维线扫、塑封变形和统计相关性，真实封装须另做工艺验证。

### 命令行和输出

解压后在包目录执行，选择未占用的输出目录。预期退出码依次为 2、0、3 和 0。

```sh
node cli.mjs --project examples/anchor32.json --out before
node cli.mjs --project examples/anchor32.json --fit-anchor B17A --out adjusted
node cli.mjs --project examples/anchor-missing32.json --out missing
node cli.mjs --project examples/anchor-base32.json --anchors examples/anchors.csv --fit-anchor B17A --out from-tables
```

启用后增加 [anchors.csv](examples/anchors.csv)、`anchor-proof.csv` 和 `anchor-proof.json`。本例常规导出共 59 份，另选 `--verify-space` 后为 61 份。报告中的 `baseSummary` 保留原检查结果，`anchorProof` 给出联检摘要，`summary` 合并两部分的风险及待核项。555 项净距与净空和 30 项弧高分别计数。批量联检上限为线对与结构合计 8192 项、段与段和段与边组合合计 100000。超限时停止批量计算，避免将截断的结果视为完整检查。

## 封装结构最坏位置复核

点左上角工程名打开 [Bridge_Reach32](examples/reach32.json)。先看 B17B 与旋转盒 R17，再从“结构”下拉框切到凹棱柱 P17。两项的统一预留量都不足。逐段复核表明，R17 确实存在净空不足的位置，P17 在给定公差下仍满足要求。

1. 点“播放”，或拖动滑杆从标称位置移到可达样本。画面与右侧的最近点、线段、边界及净空会一起更新。虚线表示标称轮廓，方向盘指示 XY 平移方向。用鼠标拖动或按方向键旋转三维图，双击或按 Home 复位。也可切换俯视和截面，腔体与盖板可看侧视。
2. 点“临界位”定位本条路径上净空等于要求的一处位置。R17 约在 65.8% 处达到 11 µm。只有标称净空大于要求、样本低于要求时才显示这个按钮。百分比是位移比例，不能用来推算时间、概率或良率。路径可能多次穿过阈值。
3. 点“复核明细”查看证明下界、样本净空与两个最近点，导出 `structure-sample.json`。下方表格保留统一筛查的余量，对预留不足项另列复核结论。“全部复核”会计算所有线与结构的组合，可筛选“预留不足”，点“定位”回到位移图。
4. 点“调整预览”，确认后只改变 B17B 中间点 Z，从 260 降到 254.375 µm。调整后 120 项结构复核均满足要求，435 对线距和 30 项弧高通过装配筛查。Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保留修改。
5. 点工程名切到 [Bridge_ReachMissing32](examples/reach-missing32.json)。缺少结构 XY 位移上限时，90 项显示“资料不足”，禁用对应的位移重放。30 项盖板检查仍能给出结论。

| 线与结构 | 要求 / µm | 标称净空 | 统一预留下界 | 可达净空 | 可达余量 | 结论 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| B17B 与 R17 | 11 | 12.7433 | 7.7184 | 10.0928 | −0.9072 | 可达超限 |
| B17B 与 P17 | 13 | 16.0636 | 11.0386 | 13.4505 | +0.4505 | 已证满足 |
| 调整后与 R17 | 11 | 16.8761 | 11.8511 | 14.2617 | +3.2617 | 已证满足 |
| 调整后与 P17 | 13 | 20.1550 | 15.1301 | 17.5944 | +4.5944 | 已证满足 |

### 复核依据

净空均以 µm 计，按中心线距结构的距离扣除一次最大线半径。示例中，R17 允许平移向量为 (−2.5, +4.3301, 0)，B17B 中间点同时升高 0.5。最近点位于第 2 段与第 3 条侧边。此时仍有 10.0928 的间隙，低于要求，尚未接触。

- 两端焊点固定。各线弧中间点的 Z 偏差在给定区间内独立变化。某段任意位置的 Z 偏差由其两端偏差插值得到，可用所有中间点同向移动来复现该处的偏差。
- 结构 XY 平移受一个圆盘约束，示例半径 5。盖板 Z 可偏移 ±8，中间点 Z 可偏移 ±0.5。逐一复核腔体侧壁与底面、盖板、直角盒、旋转盒和直棱柱。对实体分别检查有限边与内部，保留凹口。各项样本独立求取，不能假设多项极值同时发生。
- `lower` 是允许偏差范围内最小净空的证明下界，`upper` 是某个可复现位置的净空，`margin` 为后者减要求。下界不低于要求时为“已证满足”。找到明确低于要求的样本时为“可达超限”。数值误差或剩余区间不足以判断时为“区间未决”。缺少关键输入为“资料不足”。计算使用原始精度，表格显示值取舍后可能相同。
- 复核不改变原始装配筛查、调整预览的通过条件和命令行退出码。页面上的预留风险数仍按统一规则计数。批量上限为 8192 项和 100000 个段与边组合。超出时提示改为单项回查，不输出截断的批量结论。
- 模型不含端点三维偏移、结构角度公差、真实曲线形变或联合工艺分布。实际工程需由封装方确认尺寸、公差、轨迹及安全要求。

### 复核文件与离线复现

“导出 → 加入结构复核结果”或“全部复核 → 导出全部文件”会增加 `structure-proof.csv` 和 `structure-proof.json`，并在 `report.json` 写入 `structureProof` 摘要。本例常规导出 56 份，扩展导出 58 份。单项与批量结果均使用原工程坐标系，`shift` 为结构平移，`wireShift` 为中间点 Z 偏移，`point` 与 `boundary` 为样本的中心线和结构最近点。

解压离线包后，在包目录内使用 Node.js 执行以下命令，分别选择新的输出目录。四次的预期退出码依次是 2、0、3 和 0，代表检出预留风险、通过、资料不足和通过。最后一条用[独立公差表](examples/reach.csv)重建相同结果。

```sh
node cli.mjs --project examples/reach32.json --verify-space --out before
node cli.mjs --project examples/reach32.json --fit-loop B17B --verify-space --out adjusted
node cli.mjs --project examples/reach-missing32.json --verify-space --out missing
node cli.mjs --project examples/reach-base32.json --assembly examples/reach.csv --fit-loop B17B --verify-space --out from-tables
```

## 三维装配公差

点击左上角工程名打开 [Bridge_Assembly32](examples/assembly32.json)。沿用上一版调整后的折线与四个封装结构，增加一组全工程公差。示例数值只供演示。点击“编辑公差”即可换成封装方提供的数值。已有标称结构工程可在“结构净空”页点“启用装配公差”。

1. 在“线对”表选择 B17A 与 B17B。上方显示当前可调整的本线，点“切换本线”可交换两根线。先看“余量对照”，再用“标称线对”查看几何位置。下方三张表均可搜索和筛选，风险优先显示。
2. 点“分段复核”查看逐段的净距下界和可达样本，并下载本对线的 `assembly-proof.json`。本例统一预留量不足，但这一对线在给定 Z 偏差下的最小可达净距约为 8.7437 µm，满足 8 µm 的要求。红色提示是预留量风险，不能据此认定发生了碰撞。
3. 如需满足统一预留规则，选 B17B 为本线，点“调整预览”。候选仅将其中间点 Z 增加 4.375 µm，检查全工程是否引入新问题。此时线间余量增加，但与 R17 的净空余量减小。检查对照图和表格后再应用。Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保存 JSON。
4. 切到“结构”，依次检查 CAV、LID、R17 和 P17。切到“弧高”核对各线允许范围。调整后最紧线对为 B26A 与 B26B，统一预留后余量约 +0.2201 µm。
5. 点左上角工程名打开 [Bridge_AssemblyMissing32](examples/assembly-missing32.json)。缺少结构 XY 位移上限时，腔体、旋转盒、棱柱共 90 项保留待定。盖板 30 项、弧高 30 项、线距 435 对仍可核对。点“编辑公差”填入 5 并检查预览，或在“导入公差”中读取[单行示例](examples/assembly.csv)。

| B17B，长度单位 µm | 当前 | 调整后 |
| --- | ---: | ---: |
| 中间点 Z | 250 | 254.375 |
| 允许偏移后的弧高区间 | 169.5 至 170.5 | 173.875 至 174.875 |
| 与 B17A 的标称净距 | 8.9150 | 9.5110 |
| 与 B17A 的统一预留下界 | 7.9150 | 8.5110 |
| 与 B17A 的分段复核下界 | 8.7437 | 9.3817 |
| 与 R17 的预留后净空余量 | +7.0896 | +3.8511 |

### 输入和计算约定

工程 JSON 可选字段 `assembly` 依赖 `packageSpace`。未提供这一整项时沿用标称结构检查，不新增装配判定。启用后，下列上限为非负数，显式填 0 表示不偏移，空值表示待核对。长度均为 µm，来源 `source` 可选。已有工程中的二维位置公差和线扫仍独立检查。

```csv
xy,lidZ,loopZ,source
5,8,0.5,合成装配规范 Rev A
```

| 字段 | 适用位置 | 含义 |
| --- | --- | --- |
| `xy` | 腔壁、轴对齐及旋转禁入盒、多边形棱柱 | 水平平移向量的长度上限，允许任意方向 |
| `lidZ` | 盖板 | 盖板沿 Z 轴的双向偏差上限 |
| `loopZ` | 各线各中间点 | 每个点独立上下偏移，XY 和两个焊点固定 |

- 弧高取最高点相对于较高焊点的高度。将所有中间点分别移到最低、最高位置，重算上下界。盖板净空取最低盖板对最高线弧，腔壁逐面减去水平位移上限，腔底按最低线弧点核对。
- 两线中心距扣除各自 Z 偏差上限之和。线与禁入实体的中心距扣除 `sqrt(xy² + loopZ²)`。两种中心距均以 0 为下限，再扣最大线身半径，线对扣两根线的半径。线对采用双方较严的要求。这个统一下界覆盖所有允许位置，最不利位移未必能沿最近点连线发生。
- 分段复核只用于所选线对。对每一对线段，以端点允许的最高、最低位置构成可达范围，沿候选方向投影整个范围，得出距离下界。同时用允许的偏移寻找可达样本，得到最小距离的上界。下界达标说明这一对线在该模型下满足要求，样本超限说明存在可达的违规情形，两者都不满足则需进一步核对。全工程的预留规则与退出码保持独立。
- 调整时把允许弧高区间分成 32 等份，由近到远尝试网格点，保持端点和中间点 XY，按比例改动所选线相对较高焊点的高度。重新核对所有已启用的规则，拒绝数据不完整、目标线仍有风险或出现新冲突的候选。有限搜索无解不代表连续范围内无解。
- 完整示例有 56 项导出。在 `report.json` 的 `assembly` 中查看汇总。`assembly.csv` 可重新导入，`assembly-check.csv` 列出弧高区间和最小余量，`assembly-details.csv`、`assembly-pairs.csv` 分别列出结构和线对明细。`nominal` 为标称值，`gap` 为预留下界，`margin` 为下界减要求。两种明细分别最多保留原始次序的前 8192 项，全量计入汇总。可选择本线和相应对照项回查。所选线的分段复核文件另行下载。
- 装配上限是输入假设。预检不含焊点三维漂移、塑封变形、倾斜和工艺相关性，不能用于封装签核。

解压离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。每次指定新的输出目录。下面四条命令预期退出码依次为 2、0、3、0。最后一条展示用[基础工程](examples/assembly-base32.json)和公差表重现相同调整。

```powershell
node cli.mjs --project examples/assembly32.json --out assembly-before
node cli.mjs --project examples/assembly32.json --fit-loop B17B --out assembly-adjusted
node cli.mjs --project examples/assembly-missing32.json --out assembly-missing
node cli.mjs --project examples/assembly-base32.json --assembly examples/assembly.csv --fit-loop B17B --out assembly-tables
```

## 旋转盒与多边形棱柱

点击左上角工程名，选择 [Bridge_Prism32](examples/prism32.json) 的“键合联检”。同一根 B17B 键合线的第 2 段碰到了绕 Z 轴旋转 30° 的盒体 R17，第 1 段与凹多边形棱柱 P17 之间还有空隙，但不足 8 µm。两处冲突对应不同的线段，需分别复核。

| B17B，单位 µm | 当前 | 调整后 | 要求 |
| --- | ---: | ---: | ---: |
| 中间点 Z | 280 | 250 | 绝对坐标 |
| 弧高 | 200 | 170 | 100 至 240 |
| R17 旋转盒外缘净空 | −1.6618 | 20.1145 | ≥ 8 |
| P17 棱柱外缘净空 | 1.9055 | 23.3692 | ≥ 8 |
| 与 B17A 的线间净距 | 11.1676 | 8.9150 | ≥ 8 |
| 结构净空检查通过 | 118 / 120 | 120 / 120 | 120 项 |

1. 点下方“逐项”并筛选“有冲突”。选择 R17 或 P17，也可点约束检查中的“定位”。右侧会给出线段编号、对应的结构边号、线弧中心与结构上的两处最近坐标。
2. 在“三维”图中拖动或按方向键旋转，双击或按 Home 复位。“轮廓”放大真实 XY 边界，突出最近边。顶点少且空间充足时会标出编号。“侧视”展示整条线与所选结构的投影，“总图”展示全封装位置，“净空”展示沿最近连线计算的线身半径和净空。三维图透明显示实体，投影可能重叠，请按空间数值判断碰撞。
3. 点“调整预览”检查同一视角、同一比例下的两种位置。候选仅将 B17B 的一个中间点 Z 降低 30 µm，两端焊点、中间点 XY、线径、限值和封装结构都不变。应用后，120 项结构检查和 435 对三维线距均通过。B17A 与 B17B 的线间余量降至 0.9150 µm。按 Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保存本地 JSON。
4. 点左上角工程名打开 [Bridge_PrismMissing32](examples/prism-missing32.json)。此例在调整后清空 P17 的轮廓。90 项仍可核对，其余 30 项待定。选中 P17，点“编辑棱柱”，在“轮廓顶点 XY”中填入下方示例，核对实时轮廓，检查预览后应用。

### 定义两种新形状

在“新增禁入区”中选择形状，或在“结构表”导入 [旋转盒与棱柱示例 CSV](examples/prism-space.csv)。结构表有任一新形状时使用 12 列，原有腔体、盖板和轴对齐禁入区仍可使用 10 列文件。两个新类型均需填写 `id`、`zMin`、`zMax`、`minGap`，可选填 `source`。XYZ 坐标与键合线使用同一绝对坐标系，单位 µm。角度单位为度。

| `kind` | 轮廓输入 | 约定 |
| --- | --- | --- |
| `rotated` 旋转盒 | `xMin,xMax,yMin,yMax,angle` | 先定义未旋转矩形，再绕其中心旋转。顶视逆时针为正，范围 −360° 至 360°。0° 为明确的零角，角度空白表示待定。`points` 留空 |
| `prism` 多边形棱柱 | `points` | 填 3 至 64 个按边界顺序排列的绝对 XY 点，沿 Z 轴从下限挤出至上限。允许凹角和任一绕行方向。`xMin,xMax,yMin,yMax,angle` 留空 |

P17 的轮廓如下。编辑框也可一行一对坐标。CSV 的各点用竖线分隔，JSON 用 `[[x,y],[x,y],…]` 数组。末点自动连接首点，允许最后重复一次首点。自交、重复点、折返边、退化或自接触轮廓会被拒绝。未知轮廓请整项留空。

```text
1165 -1050|1190 -1050|1190 -1015|1215 -1015|1215 -985|1165 -985
```

- 按实体计算线段至侧面、上下底面、棱和角的最短三维欧氏距离，并扣除最大线身半径。凹槽保持空置。中心线接触或穿入时距离取 0，负净空不表示实际穿入深度。若部分尺寸已足以证明违规，会同时提示超限与缺值。
- `space-details.csv` 中的 `face` 用 `side:3` 表示从顶点 3 指向顶点 4 的边对应的侧面，末边连接第 1 点。旋转盒按未旋转时左下、右下、右上、左上依次编号，旋转后编号不变。上下底面的内部标为 `zMin` 或 `zMax`，实体内部标为 `inside`。同距优先较早段和段内较早位置，边界与底面同距时优先侧边，角点取较小边号。
- 完整示例仍导出 52 项，含 `space.svg`、`space-check.csv`、`space-details.csv`、`package-space.csv` 和 `report.json`。当前只支持沿 Z 拉伸、无孔的简单多边形和绕 Z 轴旋转的长方体。检查使用标称线弧与最大线径，未计入三维公差、真实塑封变形或曲面，不能替代封装签核。

解压离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。下列命令使用不同的新目录，预期退出码依次为 2、0、3、0。最后一条为 [基础工程](examples/prism-base32.json) 加载结构表再调整。

```powershell
node cli.mjs --project examples/prism32.json --out prism-before
node cli.mjs --project examples/prism32.json --fit-loop B17B --out prism-adjusted
node cli.mjs --project examples/prism-missing32.json --out prism-missing
node cli.mjs --project examples/prism-base32.json --package-space examples/prism-space.csv --fit-loop B17B --out prism-tables
```

## 封装腔体、盖板与三维禁入区

点左上角工程名，打开 [Bridge_Space32](examples/space32.json) 查看基础示例。30 根线的弧高和 435 对三维线距都合格，仍有一根线与两处封装结构的净空不达标。示例用键合线最大半径检查整个线身，包括线段内部。

| B17B，单位 µm | 当前 | 调整后 | 要求 |
| --- | ---: | ---: | ---: |
| 中间点 Z | 280 | 250 | 绝对坐标 |
| 弧高 | 200 | 170 | 100 至 240 |
| 腔体 CAV 净空 | 50 | 50 | ≥ 20 |
| 盖板 LID 净空 | 4 | 34 | ≥ 12 |
| 禁入区 K17 净空 | −4.4397 | 16.9120 | ≥ 8 |
| 与 B17A 的线间净距 | 11.1676 | 8.9150 | ≥ 8 |

1. 点下方“逐项”，筛选“有冲突”。两行分别对应盖板和禁入区。点选一行或点约束检查中的“定位”，可直接查看该结构的最近位置。按裸片端到封装端的顺序，线段从 1 开始编号。
2. “沿线侧视”将水平轴对准两端的 XY 连线，显示腔底、盖板和已选禁入区。点“俯视总图”查看全部线弧与结构的平面位置。图中投影有重叠时，按右侧三维计算值判断。点“局部净空”查看沿最近连线的线身半径和结构边界。盒体棱角处用最近点的支撑平面示意。点“三维线弧”可旋转查看与邻线的关系。
3. 点“调整预览”，对照结构净空和线间余量。应用后两处冲突均消除，90 项结构检查通过。B17A 与 B17B 之间的余量缩小至 0.9150 µm。此次只改变 B17B 的一个中间点 Z，保留其他线、两端焊点、中间点 XY、线径和全部限值。按 Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保存本地 JSON。
4. 点左上角工程名打开 [Bridge_SpaceMissing32](examples/space-missing32.json)。调整后清空 K17 的 Z 下限，60 项腔体与盖板检查仍可核对，另有 30 项待定。选中 K17，点“编辑禁入区”，将 Z 下限填回 234，检查预览后应用。

### 录入封装结构

已有三维线弧工程可点“启用结构净空”。在“结构表”粘贴或选择 [结构表 CSV](examples/package-space.csv)，检查预览后整表替换。也可使用空白模板建立腔体和盖板，再单独新增、编辑或删除禁入区。需提供一条腔体、一条盖板及零至 254 条禁入区。关闭结构检查保留三维线弧。移除线弧或其上游必要规则时同步移除封装结构。

JSON 使用 `packageSpace` 数组，依赖 `wireLoops`。每行的 `id` 为唯一结构编号，`minGap` 为非负的最小线身净空，`source` 可记录来源与版次。结构、线弧使用同一绝对坐标系和 Z 零面，单位 µm，Z 向上。结构坐标可以为负。下限须小于上限，腔底须低于盖板，不适用的字段留空。支持 UTF-8 CSV 或 TSV，最多 4 MiB。

| `kind` | 应填写的坐标 | 判定方法 |
| --- | --- | --- |
| `cavity` 腔体 | `xMin,xMax,yMin,yMax,zMin` | 四面竖墙及腔底，取朝内的最小有符号距离。中心线越界为负 |
| `lid` 盖板 | `zMax` | 水平盖板下表面 Z 减线弧中心线最高 Z |
| `keepout` 禁入区 | `xMin,xMax,yMin,yMax,zMin,zMax` | 轴对齐实心长方体，取有限折线到盒体的最短欧氏距离。中心线接触或进入时为 0 |

- 线身净空等于中心线至结构的距离减掉最大线径的一半。净空为负表示线身侵入。净空余量等于净空减去该结构的 `minGap`。刚好达到要求可通过。中心线穿入禁入区时，负净空不代表实际穿入深度。
- “逐线”区分最近结构与净空余量最小的结构。未知坐标和要求请留空，工具不会按零值补齐。剩余数据足以证明违规时仍报告冲突。资料不完整时不自动调整线弧。
- 调整沿用有限弧高候选搜索，只按比例改变所选线的中间点相对 Z，复核所有已启用的检查。无合格候选时保留原工程。可能需要修改键合方案或补充结构数据。
- 此基础示例检查标称折线、最大线径、平面腔壁与盖板和实心长方体。二维端点位移与线扫检查仍独立保留。未计入三维制造公差、真实线弧形变、塑封流动、焊球与封装实体干涉或任意曲面结构，不能替代封装签核。

### 结构导出与复现

启用后在 `report.json` 增加 `space`，另有 `package-space.csv`、`space-check.csv`、`space-details.csv` 和 `space.svg`。`point` 为中心线最近点，`boundary` 为对应结构点，`face` 表示腔壁、盖板、盒体或棱柱对应的面。明细按线序和结构表顺序保留前 8192 项。统计值覆盖全部组合，也可在逐线视图选择结构回查。未启用结构的旧工程保留原有导出项。

解压离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。下列命令使用不同的新目录，预期退出码依次为 2、0、3、0。最后一条为 [原线弧工程](examples/space-base32.json) 导入结构表再调整。

```powershell
node cli.mjs --project examples/space32.json --out before
node cli.mjs --project examples/space32.json --fit-loop B17B --out adjusted
node cli.mjs --project examples/space-missing32.json --out missing
node cli.mjs --project examples/space-base32.json --package-space examples/package-space.csv --fit-loop B17B --out from-tables
```

## 三维线弧、弧高与空间净距

点左上角工程名打开 [Bridge_Loop32](examples/loop32.json)。在“键合联检”中查看同接 17 号脚的 `B17A` 和 `B17B`。按两端连线进行的二维检查全部合格。输入三维路径后，`B17A` 的弧高超限，两根线在中间点附近的空间净距也不足。

| 检查项，单位 µm | 当前 | 调整后 | 要求 |
| --- | ---: | ---: | ---: |
| B17A 中间点 Z | 280 | 220 | 相对同一基准面 |
| B17A 弧高 | 200 | 140 | 100 至 180 |
| B17A 三维线长 | 1147.4004 | 1102.7452 | 计算值 |
| 两条中心线的最短空间距离 | 23.5402 | 31.1676 | 计算值 |
| 线身外缘净距 | 3.5402 | 11.1676 | 至少 8 |
| 净距余量 | −4.4598 | +3.1676 | 至少 0 |

1. 拖动线弧图旋转视角，或点“俯视”“侧视”。选中图后也可按方向键，双击或按 Home 复位。圆环标出三维中心线最近点。“最近点放大”把两点间的线段转至水平方向，按线径显示局部净距。数值从空间坐标直接计算，切换视角不会改变结果。
2. 点“线对”，筛选“有冲突”。`B17A` 的第 2 段与 `B17B` 的第 1 段在段内最接近。右侧显示两个最近点的 XYZ 坐标。点“二维检查”查看同一对的线扫或原净距结果，点“三维线弧”返回。顶部工程统计包含所有已启用的检查。
3. 选中 `B17A`，点“调整预览”。候选只把该线中间点 Z 从 280 改为 220 µm，保留中间点 XY、两端焊点、线径、限值和其他线。点“应用到本地工程”后，最近位置移到两根线各自的第 1 段，30 根线和 435 个线对均通过。用 Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保存本地 JSON。
4. 点工程名切到 [Bridge_LoopMissing32](examples/loop-missing32.json)。此例清空调整后 `B17A` 的中间点，原二维检查仍完整，三维检查有 29 对待核对。点“编辑线弧”，在中间点一栏填入 `1280 -1062.125 220`，预览后应用，覆盖由 406 / 435 恢复到 435 / 435。

### 使用自己的线弧

已有线距工程可点“启用三维线弧”，按当前线号建表、粘贴或读取 [三维线弧表](examples/wire-loops.csv)。整表预览后替换，修改单根线用“编辑线弧”。JSON 数组 `wireLoops` 依赖 `wireSpacing`，可以独立于线扫表启用。移除线扫表保留三维数据。移除线距表则会同时移除线扫和三维规则。

| 字段 | 填法 |
| --- | --- |
| `wire` | 唯一线号，区分大小写，与逐线表一致 |
| `dieZ`、`landZ` | 裸片端和封装端的绝对 Z 坐标，可为负。两端 XY 取工程中的标称焊点中心，包含当前已设偏移 |
| `minHeight`、`maxHeight` | 弧高的非负上下限，弧高从较高端点算起。下限不得大于上限 |
| `points` | 沿裸片到封装方向填写 1 至 16 个中间点，不重复填写两端。CSV 例如 `1280 -1062.125 220|1450 -1210 150`，JSON 用 `[[1280,-1062.125,220],[1450,-1210,150]]` |
| `source` | 可选，记录线弧程序、封装规范或坐标资料的版次 |

所有点共用工程绝对坐标系，单位 µm。XY 沿用以芯片和封装中心为原点的顶视坐标，Y 正向朝北。所有 Z 必须共用同一零面，Z 正向朝上。支持 UTF-8 CSV 或 TSV，最多 4 MiB、4096 行。留空表示资料待定。缺少任一弧高限值时，已知的另一侧仍可判超限。中间点缺失时不会自动补成直线。

### 计算口径和边界

- 路径按输入顺序逐段连接。弧高等于路径最高点 Z 减去两端较大的 Z，三维线长为各段欧氏长度之和。线段从裸片端起按 1、2、3… 编号。
- 空间中心距取两条有限折线之间的最短距离，包含段内、端点、平行、交叠和退化为点的情形。扣除两根线的最大半径之和得到线身外缘净距。净距为负表示线身包络发生重叠。要求取两条线中较严的一项。最近点可能有多组，页面和导出展示其中一组。
- 逐线表按最小净距余量选择最紧邻线。调整优先试弧高范围的中值，再尝试其他有限候选。以较高端点为基准，按比例缩放所选线中间点的相对 Z，复核三维和原工程诊断。资料不完整、弧高为零或没有合格候选时请手动编辑。实际键合程序还需核实能否实现该路径。
- 本页按提供的三维折线和最大线径核对标称路径。二维投影、端点公差、线扫及两端焊点仍独立检查，三维结果不会消除原有冲突。未拟合真实弧线、模拟塑封变形或叠加三维工艺公差。示例均为合成数据。

### 三维导出与命令行

启用后在 `report.json` 增加 `loops`，另有 `wire-loops.csv`、`loop-check.csv`、`loop-pairs.csv` 和 `loops.svg`。线对表中的 `pointA`、`pointB` 为最近点，`segmentA`、`segmentB` 是所在段号。逐对明细按输入顺序保留前 8192 对。全量检查和逐线最紧余量覆盖所有线对，其余线对可在逐线视图指定对照线复算。旧工程未提供线弧表时仍保留原检查与导出项。

解压完整离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。以下四条命令使用不同的新目录，预期退出码依次为 2（冲突）、0（通过）、3（待定）、0（通过）。最后一条为[原二维工程](examples/loop-base32.json)加载独立线弧表并应用相同调整。每次只能使用一种 `--fit-*` 调整。

```powershell
node cli.mjs --project examples/loop32.json --out loop-before
node cli.mjs --project examples/loop32.json --fit-loop B17A --out loop-adjusted
node cli.mjs --project examples/loop-missing32.json --out loop-missing
node cli.mjs --project examples/loop-base32.json --wire-loops examples/wire-loops.csv --fit-loop B17A --out loop-enabled
```

## 预检横向线扫带来的间距风险

点工程名切到 [Bridge_Sweep32](examples/sweep32.json)。在“键合联检”中查看同接 17 号脚的 `B17A` 和 `B17B`。这两根线的端点公差、线径和原线间净距均合格。若每根线的线身最多可再横向偏移 2 µm，净距的保守下界将低于 8 µm 要求。

| B17A 与 B17B，单位 µm | 当前 | 调整后 |
| --- | ---: | ---: |
| 线扫前的最坏中心距 | 31.7530 | 32.2870 |
| 两线的偏移上限之和 | 4.0000 | 4.0000 |
| 线扫前的最坏净距 | 11.7530 | 12.2870 |
| 计入线扫的净距下界 | 7.7530 | 8.2870 |
| 相对 8 µm 要求的余量 | −0.2470 | +0.2870 |

1. 切到“线扫前”查看原净距。点“计入线扫”返回，再点“线对”，筛选“线扫新增风险”。只有 1 对新增风险，涉及 2 根线。上方示意图用虚线表示未偏移中心线，弧线只说明偏移方向。下方两幅局部图按相同比例对照净距。工程统计始终包含全部已启用的检查。
2. 选中 `B17A`，点“调整预览”。候选仅将该线的两个端点同时沿 Y 正向移动 0.75 µm，最大投影长度与偏角保持不变，该线双端焊点的最坏余量由 +0.7365 降至 +0.2062 µm。复核后可点“应用到本地工程”。此时 30 根线通过，435 对全部核对。可用 Ctrl+Z 撤销、Ctrl+Y 重做。用“导出 → 保存工程”保存本地 JSON。
3. 点工程名切到 [Bridge_SweepMissing32](examples/sweep-missing32.json)。此例在调整后清空 `B17A` 的线扫上限，原线间净距仍完整，线扫检查有 29 对待核对。点“编辑线扫”填回 2，检查预览后应用，覆盖从 406 / 435 恢复到 435 / 435。

### 使用自己的线扫上限

在已有线距工程中点“启用线扫”。可以按当前线号建表、粘贴或导入 [线扫表示例](examples/wire-sweep.csv)。整表预览后替换，逐根修改用“编辑线扫”。JSON 用可选数组 `wireSweep`，依赖 `wireSpacing`。移除线扫表会保留原线距检查。移除线距或其上游规则时会同时关闭线扫检查。

| 字段 | 填法 |
| --- | --- |
| `wire` | 唯一线号，区分大小写，与逐线表一致 |
| `maxSweep` | 线身相对其两端连线的最大额外横向偏移，绝对值，单位 µm。已知无附加偏移时填 0，缺少资料时留空 |
| `source` | 可选，记录工艺规范、批次或版次 |

支持 UTF-8 CSV 或 TSV，最多 4 MiB、4096 行。上限按单根线填写，避免重复计入端点位移或线径偏差。示例使用合成上限，实际使用请换成经确认的封装工艺数据。

### 如何理解下界

用 `D` 表示已计入两端球心位移的最坏中心距，`s₁` 和 `s₂` 表示各自的横向偏移上限，`d₁` 和 `d₂` 表示最大线径。按两线独立向彼此靠近的保守情况计算。

- 中心距下界为 `max(0, D − s₁ − s₂)`，线身净距下界再扣除 `(d₁ + d₂) / 2`。要求取两根线中较大的最小净距。下界为负时提示投影可能重叠。
- 下界低于要求表示仅凭当前上限无法保证净距，不能据此认定实际短路。模型未预测塑封流动、真实偏移方向、沿线变形或三维线弧，尤其在最近点靠近固定端点时可能偏保守。
- “新增风险”只计原线距通过、计入线扫后出现风险的线对。原有冲突仍保留，工程诊断不重复计数。若任一上限未知，完整下界留空。已知数据足以提示风险时也会标出，因此待核对和风险对数可能有重叠。
- “最近邻线”按净距下界选取，“最紧邻线”按净距余量选取。逐线表的线扫前净距与净距下界对应同一条最紧邻线。调整优先尝试平移所选线，再尝试单端偏移，复查所有已启用的检查。搜索有限，未找到合格候选会保留现有工程。

### 导出与命令行

启用后在 `report.json` 增加 `sweep` 结果，保留原 `spacing`，另有 `wire-sweep.csv`、`sweep-check.csv`、`sweep-pairs.csv` 和 `sweep.svg`。线对表中的 `baseGap` 是线扫前净距，`gap` 是计入线扫的下界，`newRisk` 表示新增风险。逐对明细按输入顺序保留前 8192 对。全量检查和逐线最紧余量覆盖所有线对，其他线对可在逐线视图选择对照线复算。原 1.2 工程未提供线扫表时仍导出原有项目。

解压完整离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。以下四条命令使用不同的新目录，预期退出码依次为 2（风险）、0（通过）、3（待定）、0（通过）。最后一条为[原线距工程](examples/sweep-base32.json)加载独立线扫表并应用同一调整。每次只能使用一种 `--fit-*` 调整。

```powershell
node cli.mjs --project examples/sweep32.json --out sweep-before
node cli.mjs --project examples/sweep32.json --fit-sweep B17A --out sweep-adjusted
node cli.mjs --project examples/sweep-missing32.json --out sweep-missing
node cli.mjs --project examples/sweep-base32.json --wire-sweep examples/wire-sweep.csv --fit-sweep B17A --out sweep-enabled
```

## 两根线没有交叉，净距够吗

点工程名切到 [Bridge_Spacing32](examples/spacing32.json)。先看同接 26 号脚的 `B26A` 和 `B26B`。两根线的中心投影没有交叉，两端焊点也都合格。按最大线径 25 µm、最小净距 12 µm 计算，标称净距合格。计入每个端点 0.5 µm 的独立位移后，这对线的净距可能不足。

| B26A 与 B26B，单位 µm | 标称 | 计入位移 | 调整后计入位移 |
| --- | ---: | ---: | ---: |
| 中心线最短距离 | 37.6069 | 36.6069 | 37.2201 |
| 线身外缘净距 | 12.6069 | 11.6069 | 12.2201 |
| 超出 12 µm 要求的余量 | +0.6069 | −0.3931 | +0.2201 |

1. 点“线对”，筛选“公差新增冲突”。只剩 1 对，涉及 2 根线。上图旋转到所选线水平，保留顶视比例。下图沿最短间距方向单独放大，虚线标出中心，色块表示线径。可切换对照线，或从约束检查点“定位”。
2. 选中 `B26A` 点“调整预览”。示例只把这根线的两个端点各向左移 0.75 µm。投影长度和偏角保持不变，双端焊点最坏余量由 +1 降至 +0.25 µm。确认这项取舍后点“应用到本地工程”。此时 30 根线通过，435 对全部核对。可撤销、重做，用“导出 → 保存工程”保留修改。
3. “最近邻线”看最小净距，“最紧邻线”看最小余量。逐线表的标称净距、最坏净距、要求和余量均对应最紧邻线。调整后全工程净距最小的是 `B17A / B17B`，为 11.7530 µm，该对只要求 8 µm。余量最小的仍是 `B26A / B26B`。
4. 点工程名切到 [Bridge_SpacingMissing32](examples/spacing-missing32.json)。此例在调整后清空 `B26A` 线径，中心距仍可计算，涉及它的 29 对线身净距待核对。点“编辑线径”填回 25，检查预览后应用，覆盖从 406 / 435 恢复到 435 / 435。

### 线距表与计算范围

- 在已有投影工程中点“启用线距检查”，可按当前线号建表、粘贴或读取 [线距表](examples/wire-spacing.csv)。整表预览后替换，逐根修改用“编辑线径”。工程 JSON 的 `wireSpacing` 数组依赖 `projection: true` 和逐线公差表。旧工程未提供线距表时仍保留原检查与导出项。移除线距表保留投影检查，关闭投影检查则同时移除线距表。
- 每根线一行，UTF-8 CSV 或 TSV，最多 4 MiB、4096 行。`wire` 为区分大小写的唯一线号，`diameter` 为包含制造偏差的最大线径，必须大于 0。`minGap` 为最小外缘净距，可填 0。两项单位均为 µm，留空表示待定。`source` 可选，建议填线材规范及版次。焊球尺寸另填，不能代替线径。
- 用两段直线的最短距离计算标称中心距。每根线两端的球心可在各自位移圆盘内独立变化，两个圆盘的凸包给出该线中心投影的可达范围。两个凸包的最短距离为最坏中心距，接触或相交时为 0。标称和最坏中心距分别减去两根线最大半径之和得到净距。负值表示投影重叠。余量等于净距减去两根线中较大的最小净距要求。
- 数据缺失时保留仍可计算的量，已知参数足以证明违规时仍报冲突。请同时查看待核对对数与最小已知余量。调整会先尝试平移所选线，再尝试单端移动，逐个复查焊点、投影、线距和工程问题。搜索范围有限，找不到候选时保留原工程。
- 报告 `report.json` 增加 `spacing`，另有 `wire-spacing.csv`、`spacing-check.csv`、`spacing-pairs.csv` 和 `spacing.svg`。逐线明细中的 `nearest / gap` 是最近邻线及其净距，`peer / worstGap / margin` 对应最紧邻线。全量扫描所有无序线对，表格、报告和线对 CSV 按逐线顺序保留前 8192 对。其余线对计入汇总和逐线最小值，可在逐线视图选择对照线复算。
- 结果用于二维直线投影预检。横向线扫上限需另行启用。未建模三维线弧、弧高、局部变径或封装厂的具体工艺。示例数值只供演示，实际工程请使用经确认的工艺数据。

### 命令行复现

解压完整离线包，在含 `cli.mjs` 的目录中用 Node.js 运行。以下四条命令使用不同的新目录，预期退出码依次为 2（冲突）、0（通过）、3（待定）、0（通过）。最后一条为[原投影工程](examples/spacing-base32.json)加载独立线距表，并应用同一调整。每次只能使用一种 `--fit-*` 调整。

```powershell
node cli.mjs --project examples/spacing32.json --out spacing-before
node cli.mjs --project examples/spacing32.json --fit-spacing B26A --out spacing-adjusted
node cli.mjs --project examples/spacing-missing32.json --out spacing-missing
node cli.mjs --project examples/spacing-base32.json --wire-spacing examples/wire-spacing.csv --fit-spacing B26A --out spacing-enabled
```

## 检查位置偏差下的投影

点工程名切到 [Bridge_Projection32](examples/projection32.json)。在“键合联检”中选中 `B08`。它的标称投影和最坏焊点净距都合格，计入位置偏差后，最大投影长度和最大偏角分别超过上限。

| B08 | 标称 | 计入位移后的范围 | 调整后的范围 | 上限 |
| --- | ---: | ---: | ---: | ---: |
| 投影长度 (µm) | 1043.514 | 1036.514 – 1050.514 | 1027.552 – 1041.552 | 1047 |
| 相对外法线的偏角 | 44.9126° | 44.5283° – 45.2970° | 44.0249° – 44.8003° | 45° |

1. 点“投影设置”查看与 ASIC 键合页共用的长度、偏角上限。点“编辑公差”查看两端位移。裸片端和封装端的球心最大位移分别为 3 和 4 µm。投影图按顶视坐标绘制，紫色表示位移包络。两个刻度分别放大到各自的范围，圆点代表标称值，竖线标出范围内的上限，红段表示可能超限。
2. 点“调整预览”，对照最大长度、最大偏角和两端净距余量。应用后，只把 `B08` 的封装端 Y 偏移从 0 改为 +12.75 µm。此例 30 根线均通过，435 对投影完整核对。可用 Ctrl+Z 撤销、Ctrl+Y 重做。用“导出 → 保存工程”保存修改。
3. 点“双端净距”切换到同一根线的焊窗、封装禁区和球间净距。点“投影范围”返回。筛选“新增交叉风险”可仅列出存在新增风险的线，点“查看”跳到首条风险邻线。问题列表中的“定位”回到对应线。
4. 点工程名切到 [Bridge_ProjMissing32](examples/proj-missing32.json)。该例仅清空调整后 `B08` 的裸片球心最大位移。该线保留标称值，最坏净距与投影范围分别待定，投影覆盖为 406 / 435 对。在“编辑公差”中补回示例值 3 可恢复完整检查。

### 如何核对范围与风险

- **长度和偏角**依赖两端球心位置。两端独立在各自位移圆盘内移动，两个半径之和记为 R，标称投影长度记为 L。长度下界为 max(0, L − R)，上界为 L + R。R < L 时最大方向变化为 asin(R / L)，从标称偏角分别减去和加上该值，结果限制在 0° 至 180°。角度以 PAD 所在边的外法线为基准。两个指标的最坏值可以出现在不同位置。
- **端点退化与反向**单独检查。R = L 且 L > 0 时最大方向变化取 90° 的极限，R > L 时方向可以任意变化。若两端可重合，或沿外法线的最小外向距离不为正，会提示相关风险。缺资料时保留仍可计算的项目，已经能证明的违规仍会报出。
- **可能交叉或接触**按每根线两端位移圆盘的凸包判断，支持两端半径不同。标称相交的线对继续计入原有交叉项。新增风险只计标称未交叉、允许位移后可能接触的线对。每对仅计一次，两条相关线均可定位。请同时查看线对覆盖数和待定项。
- **调整预览**只尝试移动所选线的一个端点，不更改阈值、球径或公差。候选还要复查两端净距、其他键合线与全工程诊断。搜索范围有限，未找到合格候选时仍可手动编辑。投影范围检查只看中心线，另行启用线距检查可核对线径和最小外缘净距。实际弧长、三维线高需另行验证。

### 旧工程、导出与命令行

已有逐线公差表的工程可从“双端联检 → 启用投影检查”进入，预览后应用。也可在 JSON 中启用 `projection: true`。未提供或关闭时保留原检查与文件集合。移除公差表会一并关闭投影公差检查。启用后在 `report.json` 中增加 `projection` 结果，并增加 `projection-check.csv`（逐线明细）和 `projection.svg`（逐线投影图），原有 `bonding` 仍保留标称结果。报告和 CSV 中的计算角度沿用原有导出精度，最多保留 12 位小数，内部比较使用未舍入的数值。

解压完整离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。以下命令使用不同的新目录，预期退出码依次为 2、0、3、0。最后一条为[原双端公差工程](examples/proj-base32.json)启用投影检查。`--fit-projection` 与其他自动调整选项互斥。

```powershell
node cli.mjs --project examples/projection32.json --out proj-before
node cli.mjs --project examples/projection32.json --fit-projection B08 --out proj-adjusted
node cli.mjs --project examples/proj-missing32.json --out proj-missing
node cli.mjs --project examples/proj-base32.json --projection --fit-projection B08 --out proj-enabled
```

## 从标称净距到最坏净距

1. 点工程名切到 [Bridge_Tolerance32](examples/tolerance32.json)。在“双端联检”中切换“标称”和“计入公差”。30 根线的标称净距都通过，公差下有 1 根线的两个端点都冲突。上方工程统计始终包含公差诊断，切换视图只改变图、列表和列表统计。
2. 筛选“公差新增冲突”，查看 `B04B`。紫色虚线是焊点最大占用包络。点“编辑公差”可以修改当前线的四项参数和资料来源，点“公差表”可下载示例、按当前线号建表或导入整表。预览后再应用，继续编辑会使旧预览失效。
3. 点“调整预览”，对照最坏净距和标称投影。应用后裸片 Y 偏移从 1.5 改到 0 µm，封装 Y 偏移从 27 改到 23 µm，其余线、球径和规则不变。此时 30 根线通过，最小余量为 +0.5 µm。可用 Ctrl+Z 撤销、Ctrl+Y 重做。用“导出 → 保存工程”保存本地 JSON。
4. 点工程名切到 [Bridge_TolMissing32](examples/tol-missing32.json)。该例仅缺 `B04B` 的裸片球心最大位移。裸片端有 29 对球距待核对，封装端仍检查全部 435 对。可在“编辑公差”里补回示例值 1 µm，预览确认后应用。

| B04B 检查项，单位 µm | 标称 | 计入公差 | 调整后的最坏值 | 要求 |
| --- | ---: | ---: | ---: | ---: |
| 裸片焊窗边缘 | 4.5 | 3 | 4.5 | ≥ 4 |
| 封装禁入区 K4_TOP | 10.6173 | 8.6173 | 12.0814 | ≥ 10 |
| 裸片端最近球距 | 28.5 | 26 | 24.5 | ≥ 10 |
| 封装端最近球距 | 18 | 15 | 11 | ≥ 10 |

### 给已有工程加入公差

已有双端规则的工程可从“双端联检 → 公差表”或“导入 → 导入逐线公差”开始。可用[未加公差的同一工程](examples/tol-base32.json)和[逐线公差表](examples/tolerances.csv)复现上表。CSV 或 TSV 使用 UTF-8，最多 4096 行、4 MiB。按线号匹配，预览后整表替换。工程 JSON 中的 `tolerances` 是可选数组。移除公差表保留标称检查。删除裸片或封装规则会同时删除依赖它们的公差表。

| 字段 | 填法 |
| --- | --- |
| `wire` | 唯一线号，区分大小写。单线改名或删除时同步更新。 |
| `diePosition`、`landPosition` | 裸片端、封装端的球心最大径向位移，单位 µm。若供应商分别给出 X 和 Y 上限，应先确认可采用的径向上界。 |
| `dieDiameterPlus`、`landDiameterPlus` | 两端相对于标称直径的最大正增量，单位 µm。请填增量值。 |
| `source` | 可选的资料名称和版次，每根线一条，最长 128 字符。 |

四项公差均为非负数，已确认无偏差时填 0。空白表示待定。缺失分量不会用零代替，已知分量足以证明违规时仍报告冲突。局部状态、未覆盖球对和全工程问题应同时查看。

假设各球心在各自圆盘内独立移动，最大直径可以同时出现。每一端的径向预留等于最大位移加直径正公差的一半。用标称边缘净距减去径向预留，核对焊窗、外轮廓和禁入区。负值表示包络越界，不能直接当作实测侵入深度。对同侧每对球，先从标称中心距中减去两球允许的位移，最低取零，再减去两球最大半径之和。球距要求取双方较严者。最近球和余量最紧的球可能不同。

自动调整仅搜索所选线有冲突的端点，保留通过端。候选必须通过该线的标称与公差检查，且整体复核无新增问题。资料不全、投影无法完整复核或找不到合格候选时，请先补资料或手动调整。有限的候选搜索不能证明全局无解。未启用投影公差检查时，投影长度、偏角和交叉按标称坐标计算。此工具未验证三维线弧、实际设备分布或量产良率，所有示例限值须以实际封装厂资料替换。

### 导出与命令行复现

启用公差后增加 `tolerances.csv`（输入）、`tolerance-check.csv`（逐线对照）、`tolerance-ends.csv`（两端明细）和 `tolerance.svg`（包络图）。`report.json` 中的 `tolerance` 保留两端和联合结果，原有 `dual`、`die`、`landing` 为标称值。没有公差表的旧工程保留原导出集合。

解压完整离线包，在包含 `cli.mjs` 的目录中用 Node.js 运行。每次使用新的输出目录。下面四条命令预期退出码依次为 2、0、3、0。`--fit-loop`、`--fit-sweep`、`--fit-spacing`、`--fit-projection`、`--fit-tolerance`、`--fit-dual`、`--fit-landing` 只能选一种。`--tolerances` 用于导入逐线公差，`--tolerance` 仍用于核对 OA 实例中心偏差。

```powershell
node cli.mjs --project examples/tolerance32.json --out tol-before
node cli.mjs --project examples/tolerance32.json --fit-tolerance B04B --out tol-adjusted
node cli.mjs --project examples/tol-missing32.json --out tol-missing
node cli.mjs --project examples/tol-base32.json --tolerances examples/tolerances.csv --fit-tolerance B04B --out tol-tables
```

## 试一次双端联检

1. 点工程名，切到 [Bridge_Dual32](examples/dual32.json)。上方两张图对应同一根线，左侧是裸片焊窗，右侧是封装落点。两图独立缩放，尺寸单位均为 µm。表格可按线号、PAD、焊窗、管脚或端口查找，也可筛选两端同时冲突的线。
2. 选中 `B04B`。它从 `PAD_4` 的 `W2` 出发，接到 4 号脚。裸片端直径为 20 µm，窗边净距只有 1 µm，要求为 4 µm。封装端直径为 28 µm，到禁区 `K4_TOP` 的净距为 3.6891 µm，要求为 10 µm。全工程的两项冲突落在同一根线上。
3. 点“调整预览”。裸片端回到焊窗中心，Y 偏移由 5 改到 0 µm。封装端采用同脚对称点，Y 偏移由 35 改到 23 µm。窗边净距增至 6 µm，封装禁区净距增至 14.0814 µm。点“应用到本地工程”后，30 根线两端均通过。用 Ctrl+Z 撤销，Ctrl+Y 重做。用“导出 → 保存工程”保存 `project.json`。
4. 点“编辑两端”可分别修改裸片和封装偏移，点“编辑焊点”可只改裸片规则。点“封装详情”可编辑封装轮廓、禁区、逐线直径和基准点偏移。“查看键合图”显示按实际焊点计算的线长、偏角和交叉。点问题旁的“定位”回到对应线。
5. 点工程名切到 [Bridge_DieMissing32](examples/die-missing32.json)。只有 `B04B` 缺裸片直径，29 对相关球距待定。封装端 435 对仍可核对。选中该行，点“补充资料”填入示例值 20，检查预览后应用。真实直径必须以工艺与封装资料为准。

### 从旧工程启用双端联检

先提供 ASIC 尺寸与 PAD、内引线、含实例映射的 OA 快照、[多窗定义](examples/openings.csv)、逐线表和封装落点规则。已具备这些资料的 0.8 工程可在“封装落点”点“双端联检”，也能从导入菜单进入。导入[裸片规则](examples/die.csv)或按当前线号建表，核对预览后应用。旧工程未提供裸片规则时保留原检查与文件集合。

| 裸片规则列 | 含义 |
| --- | --- |
| `wire` | 唯一线号，区分大小写，对应 `oa.wires`。单线改名和删除会同步更新该行。 |
| `dx,dy` | 裸片球心相对计划焊窗中心的偏移。先完成实例朝向变换，再沿顶视全局轴加偏移，X 向右，Y 向上。 |
| `diameter` | 裸片端圆形足迹直径，必须为正。与封装端直径独立。 |
| `minEdge` | 焊点外缘到焊窗四边所需的最小净距，非负。 |
| `minGap` | 同一端的两焊点外缘最小净距，非负，每对取双方要求中的较大值。 |

工程 JSON 中的 `die` 是可选数组。表格接受 UTF-8 CSV 或 TSV，最多 4096 行、4 MiB。空值表示待定，零偏移或零净距须填写 0。缺偏移时不补零，该线不参与投影。已知中心但缺直径时仍可核对投影。无效或复用的焊窗不能作为已知起点。只有表头时保留空表检查。移除裸片规则可恢复原来的焊窗中心投影和独立封装检查。

### 如何理解余量与投影

- 矩形焊窗宽、高分别减去焊点直径和两倍最小窗边净距，得到**球心可用范围**。任一方向不足则无法容纳。恰好为零时，球心在该方向只有一个允许坐标。图中绿色虚框表示这一范围，黄色带表示外缘需留出的距离。
- 裸片球心从已变换的计划焊窗中心量起，封装球心从该脚的内引线基准点量起。两端各自检查同侧的所有焊球组合，包含跨 PAD 或跨脚的相邻焊点。距离从圆外缘量起。最近邻和最小规则余量对应的邻点可能不同。
- 双端状态按冲突、待定、通过的优先顺序合并。最小已知余量取两端的边缘余量与最小球间余量中最小的一项。**余量为正时也要检查待定状态和球距覆盖数。** 投影、映射、电气等其他问题在全工程检查中单列。
- 自动调整只修改选中线的违规端，保持通过端、其他线、焊窗、管脚和工艺规则。裸片端依次尝试中心、允许边界和有限采样点，封装端沿用下述区域算法。球距覆盖不全或缺少投影角度、长度限值时不提供候选。候选必须通过两端检查、恢复完整投影，且不能引入新的检查问题。未找到候选不代表不存在可行位置。
- 当前模型限于按已导入实例方向变换的矩形裸片焊窗、圆形焊点和二维投影。参考 OA 坐标保持原值。未验证实际钝化开窗层、三维线弧、材料、载流与装配资格。

### 命令行复现和导出

在解压后的离线包目录运行，每次指定新的输出目录。下面四条命令预期退出码依次为 2、0、3、0。最后一条为已有封装工程添加裸片规则。`--fit-dual` 和 `--fit-landing` 不能同时使用。

```sh
node cli.mjs --project examples/dual32.json --out dual-before
node cli.mjs --project examples/dual32.json --fit-dual B04B --out dual-adjusted
node cli.mjs --project examples/die-missing32.json --out dual-missing
node cli.mjs --project examples/region32.json --die examples/die.csv --fit-dual B04B --out dual-tables
```

示例工程共可导出 30 项。`die.csv` 可导回，`die-check.csv` 保存每条线的窗中心、球心、可用范围、四边净距和相邻球距。`dual-check.csv` 汇总两端状态和最紧约束，`dual.svg` 为逐线分图。`bonding.csv` 保留 `windowX_um,windowY_um` 两列，另用 `startX_um,startY_um` 保存实际投影起点。`report.json` 的 `die`、`landing`、`dual` 和 `bonding` 分别提供两端明细、联检与投影数据。

## 试一次旋转轮廓和禁入区检查

1. 点击左上角工程名，选择 [Bridge_Region32](examples/region32.json)。在“封装落点”看 4 号脚。可打线区域为逆时针旋转 30° 的 12 点凹多边形，红色斜线是禁入区 `K4_TOP`。同脚两根线 `B04A` 和 `B04B` 的直径分别为 36 和 28 µm。
2. 选中 `B04B`。焊球外缘到外轮廓为 20.5 µm，到禁区仅 3.6891 µm，要求为 10 µm。边缘余量为 −6.3109 µm。在右侧可筛选“禁区冲突”“自定轮廓”“逐线直径”，也可以搜索最近禁区的编号。
3. 点“调整预览”，对照同脚两球的位置。候选将 `B04B` 的全局 Y 偏移从 35 改到 23 µm，外轮廓净距增至 26.5 µm，禁区净距增至 14.0814 µm。两球净距从 26 降到 14 µm，仍高于 10 µm。点“应用到本地工程”后，30 根线全部通过。可按 Ctrl+Z 撤销，Ctrl+Y 重做。
4. 点“编辑轮廓”，可修改局部顶点、旋转角、禁区或所选线的直径。图随输入更新。点“检查预览”核对全工程，点“应用规则”保存。切换工程前请导出 `project.json`。
5. 点左上角工程名，打开 [Bridge_NoSize32](examples/nosize32.json)。4 号脚无默认直径且 `B04B` 没有独立值，只有这根线待定。可复核 406 / 435 对，29 对待定。选中它，点“编辑轮廓”填入 28 µm 并应用，观察覆盖数恢复。此处数值仅适用于示例。

### 准备自己的区域表

先在“规则表”提供每脚的原点、默认直径和净距要求。点“区域表”可单独粘贴或载入以下任意一张表，检查预览后一起应用，其他页签保留当前内容。只留表头可清空该表。“移除区域表”恢复基础矩形和默认直径，未提供的尺寸需要另行补齐。

| 输入 | 列与单位 | 用途 |
| --- | --- | --- |
| [基础规则](examples/region-landing.csv) | `pin,dx,dy,width,height,diameter,minEdge,minGap`，µm | 原点等于内引线基准点加全局偏移。多边形可留空宽高。 |
| [外轮廓](examples/shapes.csv) | `pin,angle,points`，度和 µm | 每脚最多一行。角度范围 −360 至 360°，正向逆时针。顶点留空时旋转基础矩形。 |
| [禁入区](examples/keepouts.csv) | `pin,id,points`，µm | 同脚允许多个多边形，编号须在该脚内唯一。和外轮廓共用局部原点及旋转角。 |
| [逐线直径](examples/balls.csv) | `wire,diameter`，µm | 每个线号最多一行，正值覆盖该脚默认直径。缺省时回退到默认直径，两处都缺时标为待定。 |

封装顶视图 X 向右，Y 向上。先将局部顶点绕原点旋转，再平移到规则原点。线表中的偏移直接加在内引线基准点上，不随轮廓旋转。图中的黄色带表示外边与禁区的净距要求。每个禁区独立核对，图上斜线只显示落在外轮廓内的部分。

- CSV 或 TSV 使用 UTF-8。顶点按顺序填写，格式如 `-40 -60|40 -60|40 60|-40 60`。可顺时针或逆时针，支持凹形。闭合点可省略。每个多边形 3 至 128 点，拒绝自交、重复点、折返或退化轮廓。每张扩展表最多 4 MiB、4096 行和 65536 个顶点。
- 工程 JSON 可选 `regions` 对象，包含 `shapes`、`keepouts` 和 `balls` 三个数组。JSON 顶点为 `[[x,y],…]`。旧工程不自动填入新规则。单线改名会同步修改该线的独立直径。整表替换时，无对应管脚、规则或线号的记录会提示待定。
- 球心到实际轮廓线段的最近距离包含凹角和端点。允许侧取正，越界侧取负，再减焊球半径。外轮廓和最近禁区中较小的净距减去 `minEdge` 即边缘余量。禁区内的球心、焊球侵入和净距不足会分别提示。
- 开启区域表后，`landing-check.csv` 增加 `shape,angle,diameterSource,outerEdge,keepoutEdge,keepoutId,limiting,edgeX,edgeY`。最后两列是限制边界最近点的全局坐标，`report.json` 中为 `edgePoint`。矩形四边按局部方向记录，多边形请看外轮廓和禁区两项。
- 单线候选按同脚对称点、局部原点、限制边界附近和有限网格试算，再执行全工程复查。搜索未找到候选时仍可手动编辑。搜索不保证找到所有可行点或最优解。

在完整离线包内运行以下命令。每次指定新的输出目录。四次预期退出码依次为 2、0、3、0。最后一条展示用四张表为旧工程补齐规则。

```sh
node cli.mjs --project examples/region32.json --out region-before
node cli.mjs --project examples/region32.json --fit-landing B04B --out region-adjusted
node cli.mjs --project examples/nosize32.json --out region-missing
node cli.mjs --project examples/landing32.json --landing examples/region-landing.csv --shapes examples/shapes.csv --keepouts examples/keepouts.csv --balls examples/balls.csv --fit-landing B04B --out region-tables
```

## 试一次基础矩形落点调整

1. 点击左上角工程名，选择 [Bridge_Landing32](examples/landing32.json)。在“封装落点”页，右表按线号列出直径、边缘净距、余量和最近球距。选择一根线，左图显示同一封装脚上的所有焊点。也可在下方点“定位”回到问题线。
2. 选中 `B04B`。4 号脚的矩形宽 88、高 112，焊球直径 32。球心比矩形中心高 35，上边净距为 56 − 35 − 16 = 5 µm。示例要求 10 µm，因此边缘余量为 −5 µm。圆心仍在区域内。
3. 点“调整预览”。候选只将 `B04B` 的 Y 偏移从 35 改为 23 µm。边缘净距增至 17 µm，与 `B04A` 的球间净距从 26 降至 14 µm，两项均满足示例中的 10 µm 要求。确认后点“应用到本地工程”。按 Ctrl+Z 撤销，Ctrl+Y 重做。关闭网页前请导出 `project.json`。
4. 试一次球间冲突。在调整后的 `B04B` 上点“编辑偏移”，把 Y 偏移改为 12 µm，点“检查预览”。两球中心距为 35 µm，外缘之间只剩 3 µm。取消即可保留原方案。
5. 点左上角工程名，切到 [Bridge_Missing32](examples/missing32.json)。4 号脚缺少规则，`B04A`、`B04B` 均待定。在全部 435 对中，有 378 对可按两脚规则复核，另有 57 对涉及缺失资料。打开“规则表”，载入 [示例规则](examples/landing.csv)，检查预览后应用，可恢复完整检查。

### 使用自己的封装资料

旧工程不会自动套用示例参数。先准备 ASIC 尺寸、PAD 和内引线基准点。切到“封装落点”，点“导入规则”或“填写单脚”。也可在“导入”菜单打开规则表。单窗和外框估算模式也可检查封装端，自动调整只适用于带独立线号的逐线工程。

[落点规则](examples/landing.csv) 以 `pin` 为唯一键，保存在 `project.landing` 数组中。每张表最多 4096 行、4 MiB，可读取 UTF-8 CSV 或 TSV。所有长度单位均为 µm，封装顶视图 X 向右、Y 向上。**空值表示待定。零偏移或零净距要求须显式填 0。**

| 字段 | 含义 | 限制 |
| --- | --- | --- |
| `pin` | 封装脚号，对应 `pins.csv` 和 `leads.csv` 的 `pin` | 必填，不重复 |
| `dx,dy` | 矩形中心相对内引线基准点的偏移 | 可正可负，沿全局 X、Y 轴 |
| `width,height` | 该脚可打线矩形的宽、高 | 正数，与全局坐标轴平行 |
| `diameter` | 该脚封装端默认圆形占用直径 | 正数 |
| `minEdge` | 圆外缘到矩形每条边的最小净距 | 非负 |
| `minGap` | 圆外缘到其他焊点外缘的最小净距 | 非负，逐对采用两脚中较大值 |

- `leads.csv` 给出标称基准点。**规则表的偏移移动可打线区域**，[逐线表](examples/landing-wires.csv) 的偏移移动各线的球心。两者各自从基准点量起。单线旧工程直接采用基准点为球心。改变基准点会让矩形和球心同时移动。
- “按当前脚号建表”可生成当前已用脚号清单，匹配的旧规则会保留。使用“编辑单脚”只改一行。“应用规则”会采用预览中的整表。仅表头会启用空表并报告待定。“移除规则”同时移除区域表并关闭本项检查，保留原有打线偏移。
- 圆外缘到四条边的最小有符号距离为边缘净距，减去 `minEdge` 得到边缘余量。绿色区与黄色留空带的分界表示圆外缘允许到达的位置。还会检查可用区域越过封装外框或触及裸片、圆心越界、圆外缘越界和焊点重叠。计算容差为 10⁻⁷ µm。
- 球间检查覆盖同脚及跨脚组合。球间净距等于圆心间距减去两半径之和。最近焊点与规则余量最小的焊点可能不同。已知净距违规仍会报错。资料不全时请同时看待定线和“球距”覆盖数。缺直径的焊点不参与最近球距统计。
- “调整预览”只为选中的问题线试算。依次尝试同脚对称点、区域中心和最近的允许边界。只有选中线通过落点检查、投影有效且全工程没有新增检查问题时才给出候选。保留所有管脚、焊窗、其他线和规则。没有候选时可手动检查偏移和输入资料。

### 复现及导出

解压完整离线包，在包含 `cli.mjs` 的目录中运行。每个 `--out` 都使用一个尚不存在的目录。下列命令预期退出码依次为 2、0、3、0。

```sh
node cli.mjs --project examples/landing32.json --out before
node cli.mjs --project examples/landing32.json --fit-landing B04B --out adjusted
node cli.mjs --project examples/missing32.json --out missing
node cli.mjs --project examples/multi32.json --wires examples/landing-wires.csv --landing examples/landing.csv --fit-landing B04B --out from-tables
```

`--landing` 可为已有 ASIC 工程添加或替换规则。与 `--swap-landings` 联用时先交换同脚落点，再执行 `--fit-landing`。未提供调整参数时只核对输入。

- `landing.csv` 保存规则，可导回。`landing-check.csv` 保存每根线的球心 `x,y`、区域中心 `cx,cy`、四边净距、最小边距 `edge` 和余量 `margin`。`gap,nearest,gapRule,gapMargin` 描述最近的可测焊点，`worstGapMargin,worstNeighbor` 描述规则余量最小的组合。
- `landing.svg` 按脚独立缩放，每脚优先突出问题线或边缘余量最小的线。图上脚与脚之间的距离没有物理意义。`report.json` 的 `landing.summary` 记录所有组合 `pairs`、可测组合 `measuredPairs`、具备双侧限值的组合 `ruledPairs` 及缺资料组合 `unknownPairs`。
- `project.json` 可以完整复开，`wires.csv` 保存调整后的逐线偏移。`bonding.csv` 和 `bonding.svg` 反映调整后的二维投影。

**适用范围**　示例的直径、内引线、尺寸与阈值都是合成数据。真实工程需要封装厂确认区域、足迹和限值。封装端使用圆形焊点和二维直线边界。椭圆或楔形焊点、线弧、三维净空及装配工艺签核仍需另行验证。网页在本机运行，不回写 Virtuoso。

## 试一次同脚双线

1. 点左上角工程名，选择 [Bridge_Multi32](examples/multi32.json)。26 个 PAD 接出 30 根线。筛选“多线 PAD”，可查看 4、13、17、26 号 PAD 的 8 根并联线。用线号搜索，也可以从下方检查结果点“定位”。
2. 选中 `B04A`。同一 PAD 上的 `W1` 和 `W2` 分别接到 4 号脚的两个落点。两根线在顶视图中交叉。左下方的顺序示意按芯片所在边排列，括号表示相对内引线基准点的偏移，示意图不按比例。
3. 点“交换落点”，核对两个落点、投影长度和偏角。点“应用到本地工程”，交叉从 1 处降为 0。仅交换两根线的封装端偏移，线号、焊窗、管脚和 PAD 位置均保留。Ctrl+Z 撤销，Ctrl+Y 重做。关闭网页前请导出 `project.json`。
4. 点左上角工程名切到 [Bridge_Fanout32](examples/fanout32.json)，筛选“备用脚分接”。`PAD_13` 上的 `B13B` 接主脚 13，`B13A` 接备用脚 15。“封装管脚”中 15 号脚显示“打线占用”，可以按线号查找。供电预算仍按具有有效主线的独立主接点核算，VSS 的主接点为 VSS1、VSS2 共 2 个。增加线数不会提高每脚额定电流。

**分接条件**　同一 PAD 并联或增加备用脚仅支持电源与地。主脚应保留至少一根线，主端口、IO 单元与管脚的类型、电压需要一致。分接时，主端口与备用脚还应唯一归属同一条供电规则的 `ports` 与 `slots`。备用脚应未被其他端口、PAD 或其他 PAD 的分接线占用。电压相同也需明确指定同网。

### 导入多焊窗和逐线表

使用 [只读 SKILL 脚本](virtuoso/pinplan.il)。将库名、单元名、图层、用途与输出路径换成实际值。在同一保存版本的 Virtuoso 顶层上运行，使用尚不存在的文件名。

```lisp
load("/path/to/pinplan.il")
ppOAExport("LIB" "TOP" "/path/top.tsv")
ppOAMultiWindows("LIB" "TOP" "LAYER" "PURPOSE" "/path/openings.csv")
```

脚本仅读取顶层直接实例引用的主单元上指定层与用途的矩形。按未旋转主单元中矩形中心的 X、再按 Y 升序编号为 W1、W2 等。无矩形、相接、重叠、混有其他形状或视图变体不明确时跳过整组。请检查 CIW 提示。增删或移动矩形后，编号可能改变，须重新核对逐线表。示例用 M3/drawing 上的合成矩形，真实开窗层及用途应由目标工艺确认。

在“ASIC 键合 → 焊窗与线表”或“Virtuoso → 快照与映射”中导入 [顶层快照](examples/bridge-multi.tsv)、[主单元映射](examples/masters.csv) 和 [实例映射](examples/bindings.csv)。填写裸片中心和容差，再切到“多窗”和“逐线表”。启用多窗后，单窗表不再参与计算。更换顶层会清空旧映射与线表，同一顶层刷新后请复核对应版本。

| 输入 | 字段 | 坐标与标识 |
| --- | --- | --- |
| [多窗定义](examples/openings.csv) | `lib,cell,window,dx,dy,width,height,layer,purpose` | 库名、单元名和焊窗编号共同标识一个开窗。偏移相对未旋转主单元的外框中心，宽高均为正。实例朝向会变换偏移和宽高。 |
| [逐线表](examples/wires.csv) | `wire,pad,window,pin,dx,dy` | 线号在工程内唯一。每根线绑定一个 PAD 上的一个焊窗和一个封装脚。偏移相对该脚的标称内引线点，沿封装顶视图全局 X、Y 轴相加。 |

以上尺寸与偏移均为 µm。两表分别保存为 `oa.openings` 和 `oa.wires`，与单窗 `oa.windows` 互斥。每张 CSV 最多 4096 条记录、8 MiB，已绑定实例展开后最多 65536 个焊窗。顶层快照沿用 TSV v1。示例中 [Virtuoso 原生参考](examples/multi-reference.csv) 以 OA 原点为基准，中心先减去 (1000, 1000) µm 再对照工程。

- 逐线模式需要列出所有键合线，包括单窗信号。“补单窗线”只为唯一、可定位且主脚未占用的单窗 PAD 生成草稿。Bridge_Multi32 从空线表可补 22 根。多窗 PAD 和备用脚请逐根指定。
- 工具会报告重复占窗、重复落点、主线缺失、跨网分接、偏移后落点越界或进入裸片等问题。端点无法确定时会标出原因。检查交叉、长度和偏角前，请先确认完整投影根数。
- `openings.csv` 和 `wires.csv` 可导回。`window-centers.csv` 逐窗列出计划中心与 OA 中心。`bonding.csv` 按线号列出焊窗、主脚、目标脚、落点偏移、端点和几何结果。`pinout.csv` 中仅打线占用的脚标为 `wire-only`，有冲突或待定时优先显示问题状态。`report.json` 记录逐线问题。`project.json` 可恢复本地工程。
- 多窗示例未带落点规则。切到“封装落点”可按资料复核圆形占用与净距。弧高、三维净空、实际载流和装配工艺仍需另行验证。

### 命令行复现

解压完整离线包后，在包目录内运行。第一条命令因示例交叉返回 2，后面三条应返回 0。每个 `--out` 使用一个新目录。

```sh
node cli.mjs --project examples/multi32.json
node cli.mjs --project examples/multi32.json --swap-landings B04A,B04B --out checked
node cli.mjs --project examples/fanout32.json --out fanout
node cli.mjs --project examples/asic32.json --oa examples/bridge-multi.tsv --masters examples/masters.csv --bindings examples/bindings.csv --openings examples/openings.csv --wires examples/wires.csv --origin-x 1000 --origin-y 1000 --tolerance 1 --use-oa-pads --swap-landings B04A,B04B --out from-tables
```

首次启用时请同时提供 `--openings` 和 `--wires`。已有多窗工程允许单独替换其中一表。`--swap-landings` 限于同一 PAD、同一管脚、不同焊窗的两根有效线。

## 从焊窗中心检查键合线

1. 点击左上角工程名，切换到 [Bridge_Window32](examples/window32.json)。在“Virtuoso → 焊窗”查看 2 号脚。深色矩形表示 PAD 外框，浅色切角标记主单元的左上角，金色矩形表示焊窗。图中十字是外框中心，圆点是键合起点。
2. 主单元 DIO18 的焊窗偏移为 (7, 21) µm。放置方向 R90 将偏移变为 (−21, 7) µm，宽高从 52 × 64 变为 64 × 52 µm。计划外框中心 (−890, 306) 对应计划焊窗中心 (−911, 313)，OA 快照的焊窗中心是 (−911, 517)。从“全部起点”选择“镜像实例”，可再看 5、10、20、27 号脚。
3. 点“查看键合线”，检查从计划焊窗到封装内引线落点的二维投影。回到“Virtuoso”，点“生成候选 → 应用到本地工程”。这次对齐 2、3 号 PAD 的外框，位置偏移归零。焊窗随 PAD 一起平移，位置锁、净距和最小中心距仍以 PAD 外框为准。
4. 导出 `project.json` 可恢复全部资料。`windows.csv` 是主单元定义，`window-centers.csv` 的 `dx,dy` 是局部偏移，`offsetX,offsetY` 是变换后偏移，`width,height` 是变换后宽高，`x,y` 是计划焊窗中心，`actualX,actualY` 是 OA 焊窗中心。`bonding.csv` 保留 `padX_um,padY_um`，新增 `windowX_um,windowY_um,orient,windowStatus`。长度和偏角用计划焊窗中心计算。检查保留原始精度，JSON 和 CSV 中的计算偏角最多保留小数点后 12 位。`report.json` 的 `bonding.start` 记录起点依据。

**示例资料**　[顶层快照](examples/bridge-window.tsv)、[焊窗表](examples/windows.csv) 与 [Virtuoso 原生坐标](examples/window-reference.csv) 来自同一次自建单元导出。原生参考用 `dbTransformBBox` 变换矩形，坐标相对于 OA 原点，先分别减去 (1000, 1000) µm 再对照工程。示例用 M3/drawing 上的矩形模拟焊窗，这一图层选择不适用于推断真实芯片的钝化开窗。

**比较两种起点**　采用候选后，在“ASIC 键合 → 资料与规则”临时把最大偏角改为 44°，检查预览并应用。回到“Virtuoso → 焊窗”，筛选“偏角超限”，可见 1、8、9、17、24、25 号脚。点击“焊窗表”，取消勾选并应用，按外框中心估算时没有偏角超限。可用 Ctrl+Z 撤销改动。44° 仅用于对比，工程限值应由封装工艺确定。

## 从 Virtuoso 核对 PAD 环

1. 点左上角工程名打开 [Bridge_OA32](examples/oa32.json)，复现 [仅有外框的原始快照](examples/bridge-oa.tsv)。左图的青绿色矩形是 OA 实例外框，金点是计划中心，红色箭头从计划指向 OA 中心。
2. 在右边选择“位置偏差”，可看到 `test_en` 和 `irq`。点脚号、图中的 PAD 或表格行，查看详情，可切到对应键合线。切换“主单元”查看库名、单元名和已记录连接的端子，切换“原始端口”查看各视图方向和网名。
3. 点击“生成候选”，对照两个 PAD 的坐标及更新前后的键合图。示例用 OA 实例外框中心更新本地计划，移动 2 个 PAD，另有 19 个只更新位置锁。原来的 5 个位置锁保持不变。点击“应用到本地工程”后，端口对照由 24/26 变为 26/26，键合投影交叉由 1 处变为 0。按 Ctrl+Z 撤销，Ctrl+Y 重做。
4. 导出 `project.json` 保存可复开的工程。`oa-compare.csv` 和 `oa-compare.svg` 分别给出逐端口对照和位置叠图。`oa-inventory.csv` 汇总主单元和实例数，`oa-ports.csv` 列出两视图的端口。`oa-snapshot.tsv` 由已归一化的原始记录重新生成，不含原点、容差、映射和焊窗表。若需原始文件逐字节证据，请另存首次导出的 TSV。

**只读范围**　网页在本机读取用户选择的文件，不会连接 OA 数据库。SKILL 脚本由用户在 Virtuoso 中显式加载并导出快照。导出的顶层记录只代表指定时刻的已保存视图。所有“应用”操作仅更新浏览器内的 PinPlan 工程，不会保存、改动或覆盖 Virtuoso 版图。

### 导出自己的顶层

使用 [pinplan.il](virtuoso/pinplan.il)，也可在“Virtuoso”页右上角的帮助按钮下载同一脚本。将它放在可从 Virtuoso 主机读取的目录内。在 CIW 运行下列命令，替换为实际路径、库名和顶层单元名。选择一个尚不存在的输出文件，父目录需已存在且可写。

```lisp
load("/path/to/pinplan.il")
ppOAExport("LIB" "TOP" "/path/to/new-top.tsv")
ppOAWindows("LIB" "TOP" "LAYER" "PURPOSE" "/path/to/new-windows.csv")
```

最后一行请按当前工艺与项目已确认的焊窗层、用途替换 `LAYER` 和 `PURPOSE`，与顶层快照取自同一保存版本。脚本扫描顶层直接实例引用的主单元，仅接受指定层和用途上直接绘制的唯一矩形，不展开子层次。多个形状、非矩形、缺窗、未保存的主单元、缩放或同一库名单元名对应多种视图或变体时跳过。CIW 输出 `PINPLAN_WINDOWS_OK`、导出及跳过数，最多打印 20 条跳过原因。仅表头表示没有可用焊窗。层用途的物理意义仍需设计人员确认。

成功时 CIW 输出 `PINPLAN_OA_OK` 和端口记录数、实例数、连接记录数。脚本只读打开同一单元的 `schematic` 与 `layout`。只存在其中一个视图时仍可导出，缺失视图在报告中待核对。若检测到未保存的编辑、非微米版图或顶层阵列 mosaic 会中止。脚本不会退出 Virtuoso，不会创建或保存单元。导出受阻时请使用新文件名再试，缺少 END 行或计数不符的文件无法导入。

### 导入与映射

先打开相应的 PinPlan 工程。点击“Virtuoso → 快照与映射”，选择 TSV。填入**裸片中心在 OA 中的坐标**和允许的中心距离偏差，单位均为 µm。示例中心为 (1000, 1000)，容差 1。切换不同的库名或单元名时会清空旧映射与几何设置。同一顶层刷新后仍需核对版本。

| 资料 | 内容 | 处理方式 |
| --- | --- | --- |
| [主单元映射](examples/masters.csv) | `lib,cell,ioCell,padTerm` | 以库名与主单元名联合匹配。`ioCell` 是当前工程的 IO 库标识，`padTerm` 是实例上通向外部焊点的端子名。内部实例无需映射。 |
| [焊窗定义](examples/windows.csv) | `lib,cell,dx,dy,width,height,layer,purpose` | 在“焊窗”页导入。每个库名和主单元名组合一条记录，偏移以未旋转主单元的外框中心为原点，宽高为正，单位 µm。 |
| [实例映射](examples/bindings.csv) | `instance,pad,side,locked` | 明确实例、计划 PAD 名和所在边 W、S、E、N。`locked` 表示采用后锁定位置，空值按 true 处理。重复实例或 PAD 会被拒绝。 |

没有实例映射时，可在“实例映射”页点击“按唯一连接补映射”。该操作以已明确的主单元外端和版图顶层网为依据，只生成可复核的草稿。多义别名、复合网名、缺少连接或计划侧别时需要人工补充。点“检查预览 → 应用快照与映射”后再生成候选。若计划 PAD 尚不存在，需显式导入实例映射、IO 单元库和几何规则。

**焊窗核对**　导入或粘贴焊窗表会启用焊窗计算，先检查预览，再应用。以 R0 为局部基准，支持 R0、R90、R180、R270、MX、MY、MXR90、MYR90，组合朝向先镜像再逆时针旋转。缺少定义、原点、实例或匹配的外框尺寸时，对应线保留待核对，线长和偏角留空。焊窗超出单元或裸片时报告冲突。无完整投影时，交叉数只覆盖可计算的线。切换顶层会清空旧焊窗表，已启用的模式保留。刷新同名顶层时请重新核对工艺、视图、映射和焊窗表版本。取消勾选后应用，会移除焊窗表并恢复外框估算。未启用焊窗的旧工程沿用原有计算方式。

**位置核对**　计算 OA 实例外框中心，再分别减去指定原点得到计划坐标系中的 X、Y。偏移向量等于实际值减计划值，欧氏距离超过容差时报告冲突。单元沿边尺寸与法向深度同旋转后外框不符时保留待定。原有锁定位置不会被候选移动。采用 OA 中心时仍会复算键合和供电等已启用的检查，候选若含问题，应逐项处理。若想按内引线落点另做重排，切换“ASIC 键合 → 规划 PAD 环”，仅解锁允许调整的计划位置。OA 快照会继续作为对照基线。

**连接核对**　按端口名和方向对照原理图、版图与工程。`din<3>` 可与 `din[3]` 对照。仅在可明确对应时逐位展开单维数字范围。检查实例外端是否连接到同一份版图中对应顶层端口的网。不同视图可以有不同内部网名。没有端子连接、缺视图、位号多义或缺映射时保留待定。随手画出的金属即使视觉接触，若数据库未记录连接，也不能据此判定通过。

**适用边界**　支持已保存的平面顶层记录。单份快照最多 32 MiB、16,384 条端口、16,384 个实例和 65,536 条连接。每张映射表最多 8 MiB、4096 行。单图优先绘制选中及有问题的记录，超过 768 条时以逐行表格为准。实例外框中心可能偏离实际焊窗，坐标系需保持顶视与相同轴向。此工具未做层次网表展开、版图提取、LVS、DRC、实际打线或电气签核。工程 JSON 与报告可能含内部单元和网名，分享时请核对权限。

## 试一次供电补脚

1. 点击左上角工程名，切换到 [Bridge_Power32](examples/power32.json)。左边是裸片四周的 PAD，外侧色条代表信号分区。虚线标记代表已指定的空闲备用脚。点网络行或 PAD，可查对应端口、单元、侧别和已绑定的管脚。
2. 右侧“供电预算”显示 3 根数量缺口和 2 处缺边。点击“补齐供电”，先看当前与候选分布，再核对端口、管脚、单元和所在边。取消不会更改工程。
3. 点击“应用候选”，供电接点由 4 根增至 7 根。VDD18_B 绑定南侧 15 脚，VDD33_B 绑定北侧 29 脚，VSS3 绑定北侧 30 脚。原有 26 个绑定和 PAD 坐标保持原样。可用 Ctrl+Z 撤销，Ctrl+Y 重做。
4. 在“数模分区”查看各边信号分布。在“ESD 声明”查看 22 条信号连接声明。通过“导出”保存工程 JSON、预算表、供电分区 SVG、键合图和完整报告。关闭网页前请保存工程，浏览器不会自动保留修改。

| 网络 | 总电流预算 | 每脚降额限值 | 必须覆盖 | 数量下限 | 原有 | 补入 |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| VDD18 | 72 mA | 45 mA | 西、南 | 2 | 1 | 15 |
| VDD33 | 56 mA | 35 mA | 东、北 | 2 | 1 | 29 |
| VSS | 128 mA | 50 mA | 南、北 | 3 | 2 | 30 |

上表为示例输入。实际使用时，请根据电源设计填写各网各自的预算，并以 IO 单元、键合线、封装和设计裕量确定允许的每脚降额限值。工具不会从输出驱动强度反推供电能力，也不假定同电压的端口属于同一网络。

## 在自己的工程中使用

先从“导入 → 恢复工程 JSON”打开 0.1.0 或 0.2.0 工程。没有物理资料时，在“ASIC 键合”中添加尺寸、单元库、PAD 和内引线落点。切到“电源与分区”，逐项添加规则，或在对应页的“规则表”中下载示例、选择 UTF-8 文件或粘贴内容，检查预览后应用。各表整表替换，只有表头时会清空该表。工程原有端口不会随规则表自动新增或重命名。

| 输入表 | 主要字段 | 如何核对 |
| --- | --- | --- |
| [电源与地](examples/rails.csv) | `net,kind,voltage,ports,load,limit,minPins,sides,slots` | `kind` 取 power 或 ground。端口列表和允许的备用脚列表分别用竖线分隔。每个端口和备用脚只能列入一个网络。`sides` 如 WS 表示西、南各至少一根。 |
| [数模分区](examples/zones.csv) | `side,kind,from,to` | 沿裸片边的闭区间，单位 µm。南北侧取 X，东西侧取 Y。W、S、E、N 分别代表西南东北。类型取 digital、analog 或 mixed。两端可留空，表示该方向不限。 |
| [ESD 声明](examples/paths.csv) | `port,clamp,supply,ground` | 信号端口、保护单元实例名、显式电源网和地网。每个网络名应在电源与地表中定义。允许同一端口多条声明。 |

**数量与分布**　逐网取三个下限中的最大值，即总电流预算 `load` 除以每脚降额限值 `limit` 向上取整、`minPins` 和指定侧边数。两项电流均为 mA，可保留六位小数。缺一项电流会标为待定。可同时留空，仅检查明确的数量或分边要求。预算按静态均分估算，无法验证实际分流、峰值电流、压降或电迁移。地网回流预算需要单独填写。

只有具备唯一绑定、明确类型和电压、可识别的 PAD 与单元、完整端点资料的接点才参与核实。数量和分边单独统计，缺口不能直接相加。补脚只在该网列出的 `slots` 内尝试，优先补缺边，再补数量。已有绑定、锁定端口和锁定 PAD 不改动。各候选共同进行电气与二维投影复核，发现相关冲突或缺失端点会排除。未指定全局几何限值时仍需核对待定项。算法按表格顺序尝试，不能保证选出所有可用组合。

**分区**　区间可覆盖整侧或连续的一段。同侧区段含端点，不能重叠。数字区允许时钟和普通数字信号，模拟区允许模拟信号，电源地不受此项约束。点“建议分区”会按当前信号 PAD 中心排序，遇到相邻异类信号，在两者之间保留中间 10% 的空白。这个空白仅用于划分闭区间。应用建议时会替换有建议的整侧规则，未生成建议的边保留原规则。此功能不会搬动 PAD，也不能代替物理隔离校核。已有专用区若存在冲突，应先判断是否允许改变规则。

**ESD 声明**　有至少一条声明时，工具检查信号覆盖、端口与供电引用、共用保护实例的电源地组合和声明电压。共用供电问题按上游原因归并，报告保留受影响行号。删除最后一条会停用该项检查。结果只表示声明表内部的一致性，未读取器件网表或真实放电路径，无法给出 ESD 等级、钳位电压或芯片安全结论。

各规则表使用示例中的英文字段名，支持 CSV 和制表符，最多 4096 行。备用脚应为封装表中预留给该网的明确电源或地管脚，请勿填入普通信号脚。导出 `budget.csv` 可查看各网数量、缺口及有效管脚号。`report.json` 还记录分区建议、逐条 ESD 声明状态和全部检查问题。供电图中的 PAD 符号大小仅用于显示，位置按实际中心坐标沿所在边投影。

## 试一次 ASIC 键合重排

1. 点击左上角工程名，切换到 [Bridge_ASIC32](examples/asic32.json)。示例有 26 条键合线，2、3 号脚的平面投影相交。点下方“定位”可筛出 `test_en` 和 `irq`。点线段、PAD 或表格行可双向定位。
2. 打开“规划 PAD 环”，勾选“重排未锁定的已有 PAD”。并排查看当前图和候选图，检查位置变化、交叉数、最长投影和最大偏角。取消不会修改工程。
3. 点击“应用候选”。示例只对调 `PAD_2` 和 `PAD_3` 的中心位置，投影交叉从 1 处降为 0。端口、管脚、IO 单元和内引线落点保持原样。可用 Ctrl+Z 撤销，Ctrl+Y 重做。
4. 导出 `project.json` 保存可复开的工程。导出 `bonding.svg` 和 `bonding.csv` 把图和逐线明细交给封装工程师。关闭网页前请确认已下载，页面不会自动持久化。

## 给已有管脚工程添加 ASIC 资料

可直接恢复 0.1.0 的工程 JSON，或按下文导入端口及封装表。先在“管脚约束”指定端口与管脚，再切到“ASIC 键合”，打开“资料与规则”。设置裸片、封装宽高和规划内缩量，按实际封装规范填写限值。旧工程不自带尺寸或规则，空值会保留为未知。

| 资料 | 对应关系 | 核对要点 |
| --- | --- | --- |
| [IO 单元库](examples/cells.csv) | `cell` 是单元标识 | 类型、方向、电压、允许标准、驱动上限、沿边宽度 `width` 和法向深度 `depth` |
| [裸片 PAD](examples/pads.csv) | `pad` 对应封装表的 PAD 名，`cell` 引用单元库 | 中心 X、Y，所在边 N/E/S/W，`locked` 位置锁和 `source` 来源 |
| [内引线落点](examples/leads.csv) | `pin` 对应封装管脚号 | 使用封装侧的键合点坐标。外部焊球坐标不能代替内引线落点 |
| [合成 LEF 示例](examples/io-demo.lef) | 按同名单元合并外围 PAD 宏尺寸 | 示例更新 3 个单元，跳过 1 个 SPACER。不会推断方向、电压、耐压或驱动能力 |

三张表可粘贴或选择本地 UTF-8 文件。CSV 会整表替换，包含原锁定行。核对预览后点“应用资料”生效。缺少原始坐标时可先导入单元库，再尝试规划，按需要手工指定单元。演示工程自带的电压、尺寸和规则仅用于复现测试，请勿沿用到实际工程。

**坐标和单位**　当前按裸片与封装同心、顶视、中心为 (0, 0) 处理，X 向右、Y 向上。所有几何长度为 µm，夹角为度。若实际封装存在偏移、旋转或底视，需先统一坐标并核实方向。PAD 外框中心用于占位。启用焊窗时，键合起点按焊窗中心换算。未启用时使用外框中心估算。`inset` 和 `leadInset` 分别从裸片或封装边界量到相应中心，只用于生成位置。

**LEF 支持范围**　在 IO 单元库中选择 `.lef` 文件，读取常见 `MACRO` 的 `CLASS PAD` 和 `SIZE w BY h`，支持 INPUT、OUTPUT、INOUT、POWER 子类。SPACER、AREAIO、其他未支持子类和缺尺寸项跳过并提示。假设未旋转宏 X 宽沿芯片边、Y 深沿法向。已有单元保留电气信息，新单元需另填。未解析的几何、PIN、OBS、真实开窗及焊盘偏心不用于计算。请核对实际宏朝向。单文件上限 4 Mi 字符，合并后每张表最多 4096 行。

**候选规划**　不勾选重排时保留已有位置。允许重排时，按引线落点选边、排序，优先保留原槽位，再按宽度、间距、隔离及投影约束安排位置。规划保留物理锁定行和逻辑锁定端口的既有位置。普通 IO 和时钟仅在唯一电气匹配时可自动补单元，模拟、电源和地待人工核实。只有显式勾选后才会为从 1 起连续编号、四边均分的封装生成缺少的内引线，假定顶视左上起、逆时针编号。规划不会从 BGA 球位推断落点。角部、跨边和无法兼顾的约束会在候选检查里保留问题。请在应用前比较结果。

| 检查限值 | 计算依据 |
| --- | --- |
| `minPitch`、`minGap` | 两 PAD 中心的直线距离，两个单元占位矩形边界的最短净距 |
| `isolation` | 模拟 PAD 到数字 IO 或时钟 PAD 的最小中心距，仅为几何限制 |
| `maxLength`、`maxAngle` | 两个键合端点的平面直线距离，以及连线相对 PAD 所在边外法线的偏角 |

另检查单元外框越界或重叠、内引线落点越界、未朝外的连线、平面交叉、接触及共线重合。每个被使用的封装管脚只建立一条投影线，一脚多端口仍会报错。逐类保留前 96 条、合计最多 640 条几何明细，超出部分按原始代码和等级汇总，交叉数继续计算。`source` 区分 `demo` 示例、`candidate` 自动候选、`manual` 手填和 `imported` 导入。导入和手填都不代表第三方已验证。

## 管脚约束示例

1. 点击工程名并选择 `SensorHub_IO`。33 个端口中，32 个已有表内管脚号。底部提示 `uart_tx` 与 `spi_cs_n` 占用同一脚 F5，另有 `spi_miso` 尚未分配。点击“定位”只看相关记录。
2. 点 `spi_cs_n` 行里的 F5，搜索并选择 G5。也可以点该行的端口名，再点封装图的 G5 空脚，核对预览后确认。原来的 `uart_tx` 留在 F5。
3. 点“自动分配”，可看到 `spi_miso → E1`。应用后，33 个端口都有绑定，当前检查为 0 冲突、0 待定。可用 Ctrl+Z 撤销、Ctrl+Y 重做。
4. 点“导出”，下载 `project.json` 以保存。重新打开时，选“导入 → 恢复工程 JSON”。网页只在当前页内存中保存编辑状态，关闭前请确认文件已下载。
5. 点工程名切换 `Bridge_QFN32`，查看四边编号示例，也可新建空白工程。图中的编号按标签或表序推排。四边图假设顶视、左上起、逆时针编号。BGA 只显示表中出现的行列。封装图用于定位，不表示实际尺寸、缺球位置或键合几何。

## 导入自己的资料

选择“导入 → 从端口与封装表新建工程”。先选 [端口表](examples/ports.csv) 或 [RTL 顶层](examples/top.sv)，再选 [封装表](examples/pins.csv)。可直接粘贴 CSV、制表符分隔文本或 RTL。文件采用 UTF-8。先检查预览，确认后才应用。替换单张表会替换该表的全部行，包含锁定项。应用后可撤销。

| 资料 | 必填标识 | 其余字段 |
| --- | --- | --- |
| 端口 | `name`，例如 `data[3]` | `direction,kind,voltage,standard,drive,slew,pull,pair,polarity,pin,locked` |
| 封装 | `pin`，例如 `A1` 或 `12` | `pad,bank,voltage,kind,direction,standards,pair,polarity,maxDrive` |

- 每张表上限 4096 行，单份 CSV 或 RTL 限 4 Mi 字符。可用“端口名、方向、管脚号、类型、电压、IO 标准、允许标准、差分组、极性、锁定”等中文列名。端口名区分大小写，管脚号统一大写。同一标识不能同时表示标量和总线。空 `kind` 按 `io` 处理，其他电气信息留空会按相应规则判断。
- `direction` 为 `input / output / inout`，相对芯片定义。`kind` 为 `io / clock / analog / power / ground`，封装表还允许 `reserved`。时钟在本工具中按专用脚检查。`bank` 为同一 IO 供电组标识。芯片侧 `pad` 可选，填写后核对唯一性。
- `voltage` 单位为 V，数字电压要求为正，地须显式写 0，模拟与电源允许非零负压。`drive` 和 `maxDrive` 的单位为 mA。端口标准 `standard` 为单值，封装能力 `standards` 可写 `LVCMOS18|SSTL18_I`。允许 `slew` 为 `SLOW / FAST`，`pull` 为 `UP / DOWN / NONE`。不需要的属性可留空。
- 差分两端在各自表中使用同一 `pair` 组名和互补的 `polarity` 值 `P / N`。两张表的组名可以不同。明确标为 `DIFF_*`、`LVDS` 等常见差分标准但未配对时会提示待定。自定义标准应显式填组名和极性。
- RTL 支持常见 ANSI 和传统非 ANSI 端口声明，可按整数范围展开一维总线。多模块文件需指定顶层名。宏、接口、参数化位宽和复杂类型请先展开或改用逐位 CSV。导入 RTL 只读取名称和方向，电压、差分、专用类型和标准需按规格补充。可先搜索总线名，再用“批量设置”更新所有筛选命中的未锁定端口。
- 已有约束表时，点击“核对 RTL”可对照独立的数字顶层，逐位报告仅在一侧出现的端口及方向差异。表侧只取数字 IO 和时钟，RTL 侧取全部顶层端口。此次核对独立导出为 `rtl-audit.json`，不修改工程或自动并入管脚检查。RTL 或约束变化后需重核。

## 如何读结果

**冲突**表示表中有明确矛盾，例如一脚多用、PAD 重复、使用保留脚、同 Bank 电压不一致、方向或 IO 标准不相容、差分极性相反、驱动超限。**待定**表示缺少必需信息，例如端口未绑定、已用数字脚未声明 Bank、缺少方向或电压、要求驱动但未提供上限。已分配数仅统计引用表内管脚的端口，重复占用也会计入。

自动分配按表序优先匹配差分对，再处理其他数字 IO 和时钟。它只填空位，保留锁定和现有绑定。模拟、电源、地和资料不足的端口留待人工核对。结果是可复查的候选，不保证全局最优。

| 导出文件 | 交接用途 |
| --- | --- |
| `project.json` | 完整工程，可恢复编辑 |
| `pinout.csv` | 端口、PAD、封装管脚及状态，保留空闲、保留、未绑定和冲突行 |
| `ports.csv`、`pins.csv` | 分别用于维护端口约束与封装能力，可直接重新导入 |
| `report.json` | 统计、问题代码、原因、关联端口与管脚、XDC 导出状态 |
| `draft.xdc` | 不含 ASIC 资料的管脚工程在无冲突及待定、存在数字端口且取值符合导出范围时生成 Vivado 约束草案 |
| `bonding.svg`、`bonding.csv` | ASIC 键合图、逐线端点、长度、偏角、单元、来源及问题代码 |
| `cells.csv`、`pads.csv`、`leads.csv` | ASIC 三张输入表，可在“资料与规则”中重新导入 |

导出 XDC 时，模拟、电源、地排除在外，数量记录在文件头。数字管脚、名称和属性使用受限字符集，驱动仅导出正整数。参考 AMD [PACKAGE_PIN](https://docs.amd.com/r/2023.2-English/ug912-vivado-properties/PACKAGE_PIN)、[IOSTANDARD](https://docs.amd.com/r/2024.2-English/ug912-vivado-properties/IOSTANDARD)、[DRIVE](https://docs.amd.com/r/2024.2-English/ug912-vivado-properties/DRIVE)、[SLEW](https://docs.amd.com/r/2025.1-English/ug912-vivado-properties/SLEW) 和 [PULLTYPE](https://docs.amd.com/r/2024.2-English/ug912-vivado-properties/PULLTYPE) 的属性语法。

**适用范围**　当前可核对输入表与已保存的 OA 快照，规划外围单排 PAD，并检查二维投影。随包只提供合成示例。已在本机验证 Virtuoso 读取和三份 N65 IO 库的 LEF 外框解析，实际芯片仍需根据对应版本的单元库和封装规范单独签核。投影交叉需要复查，不能直接判定三维短路。投影不交叉也不能证明线弧、线间净空、封装可制造性或电气安全。未验证电源完整性、耐压、ESD、噪声、实际打线长度、工艺 DRC/LVS 和时序。未写入实际版图。XDC 不含时序约束。

## 本地批处理

完整包内提供零第三方依赖的 Node.js 入口，在解压目录运行。已用 Node.js 24 验证。

```powershell
node cli.mjs --project examples/oa32.json
node cli.mjs --project examples/window32.json --use-oa-pads --out result-window
node cli.mjs --project examples/asic32.json --oa examples/bridge-window.tsv --masters examples/masters.csv --bindings examples/bindings.csv --windows examples/windows.csv --origin-x 1000 --origin-y 1000 --tolerance 1 --use-oa-pads --out result-mapped
node cli.mjs --project examples/oa32.json --use-oa-pads --out result-oa
node cli.mjs --project examples/asic32.json --oa examples/bridge-oa.tsv --masters examples/masters.csv --bindings examples/bindings.csv --origin-x 1000 --origin-y 1000 --tolerance 1 --use-oa-pads --out result-bridge
node cli.mjs --project examples/power32.json
node cli.mjs --project examples/power32.json --plan-supplies --out result-power
node cli.mjs --project examples/power32.json --rails examples/rails.csv --zones examples/zones.csv --paths examples/paths.csv --plan-supplies
node cli.mjs --project examples/asic32.json
node cli.mjs --project examples/asic32.json --plan-ring --reorder --out result-asic
node cli.mjs --project examples/asic32.json --cells examples/cells.csv --lef examples/io-demo.lef --plan-ring --reorder
node cli.mjs --project examples/sensor-hub.json
node cli.mjs --project examples/qfn32.json --out result-qfn
node cli.mjs --ports examples/ports.csv --pins examples/pins.csv --suggest
node cli.mjs --ports examples/top.sv --top sensor_if --pins examples/pins.csv
```

默认仅读取文件并显示检查结果。`--suggest` 先尝试补空位，`--out` 仅写入全新目录，父目录需存在。退出码 0 表示未发现表内问题，1 表示命令或输入错误，2 表示存在冲突，3 表示仅有待定项。默认 BGA 示例故意返回 2。单独提供 RTL 时缺少电气属性，结果应为待定。

`--cells`、`--pads`、`--leads` 用 CSV 替换各表，`--lef` 在替换后合并同名宏尺寸。`--plan-ring` 生成 PAD 候选，可再添加 `--reorder` 或 `--generate-leads`。默认 ASIC 示例因投影交叉返回 2，第二条命令重排后返回 0。

`--rails`、`--zones`、`--paths` 可分别替换对应表。`--plan-supplies` 在可选的数字分配和 PAD 规划之后执行，写入新目录前会列出拟新增的绑定。默认供电示例因存在缺口返回 2，补脚后返回 0。

`--oa` 读取原生导出 TSV，`--windows` 载入主单元焊窗表并启用焊窗检查，`--masters` 和 `--bindings` 替换对应映射表，负原点可写成 `--origin-x=-1000`。`--use-oa-pads` 先生成本地坐标候选，再执行可选的 PAD 环重排和补脚。默认 OA 示例因两处位置偏差及一处交叉返回 2，采用候选后返回 0。

开发者可运行 `node build.mjs` 从本地源码、交付的合成 OA 快照和只读脚本重新生成单页及内置示例。请把自己的工程存放在其他位置。
