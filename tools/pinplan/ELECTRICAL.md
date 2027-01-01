# PinPlan 2.4.0 · 电气预检和 PAD 选型

## 先试一个改选方案

打开离线网页，点工程名，选择「PAD 改选 · 32 脚」。进入「电气预检 → PAD 选型」，按「消除冲突」筛选。在当前端口明细里选「试算对端和负载」，修改接收电容、门限或互连电容，再点「重新规划」。也可以从完整交付目录的「开始使用」直接打开这个例子。

[改选工程](examples/electrical-selection.json) 是可复算的合成用例。它有 29 个已绑定端口，其中数字及时钟端口 20 个。采用两个工况检查 40 行。原方案的八个 dout 同属 3.3 V 输出。前四个在 S85 工况负载更重、所需 VIH 更高，候选只将这四个单元换成 DIO33_PLUS，保持脚号和位置。后四个仍用 DIO33。

| 前四个输出在 S85 的检查项 | DIO33 | DIO33_PLUS |
| --- | ---: | ---: |
| VOH 下限 | 2690 mV | 2790 mV |
| 对端 VIH 下限 | 2550 mV | 2550 mV |
| 高电平扰动及保留量 | 100 + 90 mV | 100 + 90 mV |
| 扣除扰动和保留量后的余量 | −50 mV | +50 mV |
| 接收电容及互连电容 | 9500 + 2200 fF | 9500 + 2200 fF |
| 最大总负载 | 11500 fF | 13000 fF |
| 负载余量 | −200 fF | +1300 fF |

试算只拆出指定端口、方向和工况，其他接收端使用原资料。修改数值后必须给出新的资料来源才能按有依据的值处理。可保存试算规则或核对报告。对当前工程还可载入试算条件并撤销。独立演练只供查看和另存。超出多种单元能力时不会自动降低要求，同级冲突可能保留原单元。

## 在自己的工程中使用

1. 在「规划输入」导入 [planning.json](examples/planning.json) 对应结构，或从空白工程分批导入顶层 Verilog 或端口表、封装脚、IO 单元表、LEF、OA 快照、模块中心、端口关联及封装尺寸。已有工程先另存。坐标采用裸片中心原点，长度单位 µm。
2. 核对单元用途、方向、尺寸、电压、标准、驱动档位、原生主单元和旋转映射。LEF 与 OA 外框不足以证明 PAD 额定值。结合工艺库规格准备与单元同名的能力资料。各表格式见 [完整手册](README.md)。
3. 在「电平、回流与 ESD · JSON」载入自己的 `electrical` 分表。可从 [电气模板](examples/electrical-rules.json) 复制结构。示例中的名称、数值、端子及连接分量仅用于演练，必须按工程替换。先试算，再载入并预览。
4. 「电气预检」按接口、改选、供电、ESD 分组列出冲突或待核。选择行名查看公式、限值来源和支路。选择「调整约束」可指定单元、限定边或锁定原脚位。若改动使旧提取失效，必须重新提取并复核。
5. 「导出」里的 `planning.json` 保留本次完整输入，`candidate.json` 仅保存候选工程。交换检查结果请附上 `plan-report.json` 和 `electrical-audit.json`。缺项或冲突时诊断仍可下载，已启用电气预检的工程不会生成原生放置或后端脚本。
6. 旧工程没有 `electrical` 字段时沿用原有规划和独立测试单元流程。分表明确写入 JSON 的 `null` 会移除整项检查。未启用不代表已经通过。已有布局和连接证据必须来自同一个工程版本。不得用不同版本的提取结果拼接放行。

运行有缺项的规则检查时，可先在单独的测试工程里建立放置、布线并提取连接，再对完整证据执行预检。脚本的实际执行环境、测试库和工艺键必须另行核对。不要把演练库名映射到生产单元。

## 三类输入

外层 `schema` 固定为 `pinplan-electrical/1`。三个子表可逐步提供，缺失子表会列入待核。启用时使用全工程验证，工程的原有几何、隔离、回流及绑定检查仍然有效。

### levels · 数字接口

`schema` 为 `pinplan-levels/1`。只检查数字和时钟口。方向从芯片侧定义，双向分为 input 和 output 两行。电压、电流绝对值及电容分别用整数 mV、µA 和 fF，工况温度用整数 °C。工程端口的 V 和 mA 只在能精确转换时匹配。

| 表 | 必要内容 |
| --- | --- |
| `corners` | `id`、`process`、`temperatureC`。同一工况标识必须同时对应 PAD 与对端声明的使用条件 |
| `ratings` | 每种单元按 `cell`、`standard`、`nominalMv`、`supplyMv`、`corner` 和 `mode` 精确查找。输出另按 `driveUa` 匹配。`source` 写明原始规格及版本。只有 `scope=pad` 参与选型，`model` 和 `internal-pin` 只计入参考资料 |
| `links` | `ports` 是共享同一条件的端口名数组，另给 `mode`、`corner`、对应 PAD 的 `supplyMv`、`source`、`traceFf`、`noiseLowMv`、`noiseHighMv`、`reserveMv`。每端口每方向每工况只能有一条 |
| 驱动端 | `volMaxMv`、`vohMinMv`、`iolUa`、`iohUa`、`maxLoadFf` |
| 接收端 | `vilMaxMv`、`vihMinMv`、`iilUa`、`iihUa`、`inputFf` |

输出方向的驱动端来自 ratings，接收端来自 links。输入方向相反。对端若有多个接收器，须提供同一边界条件下保守合并的门限、电流和电容。不要将引脚电容与互连电容重复计入。

- 净低电平余量为 VIL(max) − VOL(max) − 低电平扰动 − 保留量。
- 净高电平余量为 VOH(min) − VIH(min) − 高电平扰动 − 保留量。
- 灌电流、拉电流分别为驱动端能力减接收端需求。负载余量为允许总负载减接收与互连电容。
- 零余量表示恰好达到输入要求。缺项保留为空。即使尚缺非负扣减项，若乐观上界已经小于零，仍报告已知冲突。界面用「≤」标记，CSV 另给 `lowUpperMv`、`highUpperMv` 和 `capUpperFf`。
- 每个端口及候选单元按最差状态分级。优先保持绑定覆盖，在有选择的物理位置间先减少已知超限，再减少待核，随后考虑加权曼哈顿距离。已合规的原单元优先保留。指定单元和锁定条件优先执行。面积排序导致排环不通过时，允许一次按沿边宽度的重试。没有穷举所有组合或保证全局最短。

### rails · 多工况供电和回流

`schema` 为 `pinplan-rail-budget/1`。`loads` 每项指定名称、供电网和回流网。`modes` 按名称列出 `currents`，单位 mA，最多六位小数。缺值保留待核，确实没有电流请填 0。`ratings` 每网给 `padMa`、`bondMa`、`packageMa` 和 `source`。`marginPct` 为 0 到 100 的需求裕量，`deratePct` 为 0.01 到 100 的额定保留比例，两者最多两位小数。

同一工况中的电流同时进入电源和回流预算。各网分别取峰值，再与原工程静态预算取较大值并加裕量。单脚能力受 PAD、键合及封装三者降额后的最弱项与已降额工程上限共同限制。取整上调到满足电流的脚数，同时检查原规则要求的最少数和所在边。`nMinusOne=true` 时还要保证失去任一脚后各项下限仍成立。总数足够也可能在某一边缺脚。试算只显示需要补的数量与位置，不会自动占用其他信号脚。

[正常演练](examples/electrical.json) 中，两根电源网各自峰值 78 和 60 mA，共用 VSS 的同工况峰值为 132 mA。共 7 根电源地脚，加 10% 裕量后仍够。切换[单脚失效演练](examples/electrical-reserve.json)，三网要求分别变成 4、4、4 脚，合计缺 5 脚。本模型假设同网通路理想均流。实际脚电流、压降、电感、回流阻抗和电迁移须另行提取或仿真。

### esd · 正负向支路

`schema` 为 `pinplan-esd-loops/1`。`design` 与 `source` 对齐本版 `connections` 和实例证据，合成记录必须标明 `synthetic=true`。`branches` 的每行包含唯一 `id`、`instance`、`kind`、`from`、`to`、`fromPin`、`toPin` 与 `connected`。前两个方向字段指提取分量，后两个指实际端子。

正向必须依次存在信号到本域电源的 upper 和电源到指定地的 clamp。负向必须存在指定地到信号的 lower。支路方向、分量、实例及端子均需对应。明确断开报冲突，记录缺失或状态未知报待核。共用钳位缺失按一处原因记录，涉及的每个端口都会显示未核完。示例的 22 个信号口含两个模拟口，范围比数字电平表多两个。

[故障演练](examples/electrical-faults.json) 可同时查看高电平不足、负载超限、N−1 缺脚和正向开路。[缺资料演练](examples/electrical-missing.json) 缺实际外部 PAD 工况、一个负载工况及一条共享钳位记录。以上只做静态规则核对，未判定二极管导通、电流路径容量、HBM 或 CDM 等级。

## 真实库和真实芯片

- 「真实库核对 → GPIO 时序查表」读取 [SKY130 模型](examples/gpio-corners.json)。19 份主表各含两条发送弧和一条接收弧。选择工况后按输入转换时间 ns、输出总负载 pF 查原表或插值。点表格数字可回到原始表坐标。相同物理条件逐表查找，最多四个非零权重点参与。表外不外推，查询点或参与点超过引脚限制时，该工况不进入最大值统计。不同电压组合的最大值仅供模型对照。
- 目录中的全部主模型带 `dont_use=true`。请勿据此证明封装负载、外部 PAD 电气保证值或实际项目 STA。模型表和 MPW7 证据都固定了版本摘要，更换已核对的文件会拒绝运行。自有工艺的外部规格通过上面的 ratings 接入。
- 「MPW7 控制路径」按 38 个 GPIO 对齐 494 条复位线和 532 条局部路径。GPIO29 复位字在 RTL 和门级为 `1808`，版图接点复算为 `1800`，差异为 bit 3。参考解码中该位控制 INP_DIS，三条时序弧的 when 均不直接读取它。流片使用的 open_pdks 与查表模型版本不同，同版控制器内部逻辑未齐。实际使能和真实时序全部保留待核。来源见 [资料说明](examples/gpio-NOTICE.md)。

## 命令行和输出

完整解压源码包，在包含 `io-cli.mjs` 的目录中使用支持 Web Crypto 的 Node.js 22 或更高版本。以下命令使用不同的全新输出目录。

```powershell
node io-cli.mjs --input examples/electrical-selection.json --out run-selection
node io-cli.mjs --input examples/domains32.json --electrical examples/electrical-rules.json --out run-checked
node io-cli.mjs --input examples/electrical-faults.json --out run-faults
node io-cli.mjs --input examples/electrical-missing.json --out run-pending
node io-cli.mjs --gpio-library examples/gpio-corners.json --query examples/gpio-query.json --out run-model
node io-cli.mjs --gpio-paths examples/gpio-paths.json --programmed examples/mpw7-programmed.json --gpio-library examples/gpio-corners.json --out run-paths
```

按顺序预期退出码为 0、0、2、3、0、2。1 表示输入或写入失败，2 表示冲突或证据差异，3 表示资料不足或指定查询受限。模型查询的 0 仅说明所选点在模型范围内。路径复核因已知 1 位差异返回 2，不会替芯片签核。

| 输出 | 用途 |
| --- | --- |
| `electrical.json`、`electrical-audit.json` | 可重新导入的分表、各项核对及证据范围 |
| `pad-choice.csv`、`interface-margins.csv` | 逐端口工况的原候选对照、全部余量及来源 |
| `rail-budget.csv`、`rail-modes.csv`、`esd-loops.csv` | 逐网数量、同工况电流及双向支路 |
| `gpio-query.json`、`gpio-delays.csv`、`gpio-report.json` | 模型查询、工况对照及插值权重 |
| `gpio-conditions.csv`、`gpio-net-paths.csv`、`gpio-path-report.json` | 三种码源的条件核对、局部路径与证据。码值和 DM 位串按文本导入，空的使能值表示未知 |

命令行仅在新目录写文件，网页由用户选择下载。原生脚本只适用于已映射且经复核的独立测试单元，不会自动连接设计数据库。交付结果不包含真实生产工程写入或实际工艺签核。
