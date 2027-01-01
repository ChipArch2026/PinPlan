# PinPlan 2.6.0　PCB 联合规划与板端反查

[两板联合规划](PinPlan.html#pcb)　[导入板图](PinPlan.html#pcb-upload)　[独立信号核对](PinPlan.html#pcb-check)　[OrangeCrab](PinPlan.html#pcb-orange)　[载板对照](PinPlan.html#pcb-tt)　[铜线图](PinPlan.html#pcb-copper)

## 什么时候用哪个入口

| 已有资料 | 操作 | 可以得到的结果 |
| --- | --- | --- |
| 只有 KiCad 板图或网表 | 独立核对 → 暂存板图 → 选择位号 → 查同网端子 | 当前板上每个脚的网名、同器件共网数、其他器件与脚号 |
| 板图和明确的外部信号目标 | 独立核对 → 填写目标，信号绑定只留表头 | 从目标反查芯片脚号。每个信号唯一可达且整表通过才给出候选信号表 |
| 增加原有信号绑定 | 填入 port,pin 两列 | 逐条验证，列出错网和循环错位，比较反查脚号 |
| 已有 IO 规划工程 | 在自己的规划界面点「PCB 联合规划」 | 同时应用封装、电气、锁定、分区、模块距离、板图和接口要求 |
| 新版板图 | 在原工程编辑对应板，填写新版本和资料来源，暂存并试算 | 对比触点变化，固定原候选复查失配，再查看重规划后的结果 |

桌面版通过离线 HTML 在本机完成。示例入口会打开一份演练工程。处理自己的工程时，先从[规划](PinPlan.html#planner)导入完整 `planning.json` 或顶层端口、IO 库、模块、封装等分表，再在该工程内打开「PCB 联合规划」。关闭页面前导出数据。载入与预览不会写入板图、Virtuoso 库或后端工程。

## 从一张板开始

1. 按[独立信号核对](PinPlan.html#pcb-check)，填写核对名称、芯片所在板号（如 MAIN）、芯片位号（如 U1）和接口依据。只核对信号时请勿把供电、地或混合用途表当成普通信号表。
2. 选板图、KiCad D/E 的 S 表达式导出网表，或粘贴以下 CSV。填好版本和来源，再点「读取并暂存板图」。位号筛选留空时读取整板。筛选后，未载入的端子不参与核对。
3. 点「端口目标 → 逐行编辑」。根据独立的接口要求填写端口、目标板、位号、脚号。网名可以留空。只知道网名时，明确填写板号和网名，清空位号与脚号。实读网名只作提示，程序不会自动把它写成要求。将本行写入草稿。也可直接粘贴整表。
4. 保留「信号绑定」原始表头，点「反查或核对信号」。下例中 RX 对应 U1.01，TX 对应 U1.02。也可手工填入相反的两个脚号，工具会指出循环错位。
5. 有第二张板时，在板卡列表选「添加一张板」，明确每对跨板触点。不要按相同网名直接把两张板连成一张。USB-C 正反插等并接端子填在 `also` 中。串联电阻需要在 `series` 中逐个写明位号、从芯片到外侧的端子顺序、标称阻值与原理图或 BOM 依据。

板图触点表

```csv
ref,pin,net
U1,01,UART_RX
U1,02,UART_TX
J1,3,UART_RX
J1,4,UART_TX
```

端口目标表

```csv
port,board,ref,pin,net
RX,MAIN,J1,3,UART_RX
TX,MAIN,J1,4,UART_TX
```

脚号始终按文本比较，前导零、大小写和原始符号均有意义。触点 CSV 的空网表示已知无网。缺少整条触点记录表示资料不全。导出的可回读表遇到 `+3V3`、等号或单引号开头的值，会添加 `#pinplan-pcb-csv/1` 首行及转义。请保留首行，电子表格软件中将标识列设为文本后再导入。未经该标记的第三方表不自动移除单引号。

## 联合规划与版本比较

在[合成工程](PinPlan.html#pcb)中选 `dout[1]`。原脚 19 改为 23，路径经过 MOD 的 U1.23、J2.13、BASE 的 P1.13，再经过 R2 的 1、2 脚到 J7.13。两侧网名分别为 IO_13_IN 和 IO_13，33 Ω 串联电阻没有被合并成一段铜线。

- 合成 B 版的 29 个端口中，原绑定满足 21 个。8 个输出重排后 29 个都满足。模块中心到 PAD 中心的曼哈顿总距离从 33704 降至 29060 µm，下降约 13.78%。该值没有包含 PCB 线路或芯片实际布线长度。
- 在板卡列表选 BASE，导入 [C 版触点](examples/pcb-rev-c.csv)，填写 C 后暂存。保持旧候选复核时，`dout[0]` 与 `dout[2]` 分别在 24、22 脚失配，满足数由 29 降到 27。新板下再从工程原始脚表规划时，两处目标与板网矛盾，原始 8 个错位无法一并消除。两组数字采用不同起点。
- [换版样例](PinPlan.html#pcb-revision)已把 B 版候选设为原绑定，便于单独观察两个失配。[缺配对](PinPlan.html#pcb-missing)、[同网多脚](PinPlan.html#pcb-short)与[锁定冲突](PinPlan.html#pcb-locked)可分别复现拦截条件。
- 试算中只会修改临时草稿。通过后可选择「仅保存规则并重新规划」。在主界面另行确认「应用候选」，支持撤销、重做。导出整份 `planning.json` 可重复演算。需要保留版本变化明细时，请在试算窗口先下载差异文件。
- 根据板图可达性与[封装允许列表](BINDING.md)取交集，锁定脚不移动。`scope: "all"` 要求所有端口均有独立目标，`"listed"` 只检查所列端口，其他端口保持原绑定。只有明确属于同一电源或地轨且用途、电压一致才允许共网。同一物理脚仍不可被两个端口占用。
- 求解保留既有方向、差分、电压、数模、距离、键合与工艺规则。没有找到通过的方案不构成布局无解的证明。板级缺项或冲突会阻止应用和导出放置表、DEF、Tcl、建图脚本。只读案例、独立核对和反查均不产生实施脚本。

## 格式和可追溯性

[完整规划工程](examples/pcb.json) 的 `pcb` 字段可以单独提供为[板级规则](examples/pcb-rules.json)。在「规划输入」中明确填 `null` 可移除该可选字段。已有工程未提供该字段时沿用原流程。下面给出带串阻和两个并接触点的单行目标格式，来源为 OrangeCrab r0.2.1 公开资料。

```json
{
  "port": "usb_d_p",
  "target": {"board":"OC","ref":"J3","pin":"A6","net":"/IO/_USB_D_P"},
  "also": [{"board":"OC","ref":"J3","pin":"B6","net":"/IO/_USB_D_P"}],
  "series": [{"board":"OC","ref":"R21","from":"2","to":"1","ohm":20,"source":"OrangeCrab r0.2.1 IO.sch"}]
}
```

- 板级 JSON 使用 `pinplan-pcb/1`，含 `project`、`source`、`scope`、`device`、`boards`、`links` 和 `rows`。上限为 16 张板、合计 65536 个触点、8192 组插接与 4096 个端口。每个目标最多 16 个串阻与 32 个附加目标。网页单文件最多 32 MiB，表格最多 16 Mi 字符，UTF-8。封装、电气与排环计算还受各自上限约束。
- [目标表](examples/pcb-targets.csv)的 `series`、`also` 为 CSV 内的 JSON 数组。[跨板配对](examples/pcb-links.csv)每行列出两张板的板号、位号和脚号。连接器每个触点只能配一次。不从相同网名推断跨板关系，不自动跨过开关、电阻、跳线或器件内部。
- 报告中的 `matched` 表示当前芯片脚落在目标路径的芯片侧网络中。`passed` 要求该行所有已启用的板级检查均通过。全局资料问题或其他规划规则可单独阻止实施。`physicalVerified` 与独立核对的 `approved` 均保持为假。
- 一块板内部按声明网络分组，跨板用显式配对找路径。存在多条等长电源路径时，只显示一条可达路径。机械插针由配对表独立核对，不能用共地代替逐针对照。网名变化也计入换网，需要结合图纸确认真实意图。
- 导出的 `pcb-connectivity.csv`、`pcb-steps.csv`、`pcb-issues.csv` 分别记录逐端口结果、配对与串阻步骤、问题。`pcb-audit.json` 包含原始绑定和候选。换版时 `pcb-changes.csv` 列出触点，`pcb-impacts.csv` 列出保持脚号时的端口影响，`pcb-revision.json` 保存版本和详情。独立信号模式的 `pcb-resolution.json` 与 `pcb-derived-signals.csv` 用于复核推导，不能直接当作工艺批准的引脚表。

## 复算命令

解压源码包后在 `tools/pinplan` 下执行。每次使用不存在的新输出目录。成功、输入或写入失败、冲突、待核分别返回 0、1、2、3。以下 C 版换板示例预期返回 2。

```sh
node io-cli.mjs --input examples/pcb.json --out run-b
node io-cli.mjs --input examples/pcb.json --pcb-netlist examples/pcb-rev-c.csv --pcb-id BASE --pcb-rev C --pcb-source pcb-rev-c.csv --out run-c
node io-cli.mjs --pcb-case oc21 --out orange
node io-cli.mjs --pcb-resolve orange/pcb.json --out derived
node io-cli.mjs --pcb orange/pcb.json --pcb-check orange/pcb-assignments.csv --out verify
node io-cli.mjs --pcb-case copper --out geometry
```

自有资料可用 `--pcb-extract board.kicad_pcb --pcb-chip U1 --out extracted`。可选 `--pcb-refs U1,J1,R1` 只保留指定器件。`--pcb-targets`、`--pcb-links` 可替换对应表。`--pcb-case` 另有 `oc20`、`ocReplace`、`ocOpen`、`qfn22`、`wlcspA2`、`qfn32` 和 `swap`。旧的 `--board` 仍用于 MPW7 受限换位、复位配置及原板兼容性联合复核。

## 公开板卡的证据边界

[OrangeCrab 两版事实与来源](examples/orangecrab.json)包含 170 条 LOCATE 及 700 个选取触点。按公开原理图与板图提取目标，反查时不读原脚号，再与原记录对照。新版选取 19 个 GPIO 和 2 条 USB 数据线，旧版为 13 个 GPIO 和 2 条 USB 数据线。此对照是资料内部一致性检查，目标的选择使用过同一批原始资料。其余 DDR、时钟、地等记录没有计入上述通过率。新版原理图的 J1、J2、J6 标注 DNP，GPIO 只核对到焊盘。旧版 PCB 封装文字和图纸不一致，RN10 标称值和订货号需另核。原始硬件按 CERN OHL v1.2，示例按 MIT，来源、作者、许可证路径见事实文件和完整交付中的验证目录。

[载板映射](examples/tt-carriers.json)与[底板资料](examples/tt-demo.json)分别覆盖 38 个 GPIO 和 30 个工程用户信号。按约定插接时 QFN 2.2、WLCSP A2 各有 30 条相符。QFN 3.2 的 38 个接点均有变化，不能直接复用旧接法。GPIO 22 与 24 的换位是故障试验。GPIO29 复位位的已知差异仍需查[复位链](PinPlan.html#reset-chain)。

[铜线图](PinPlan.html#pcb-copper)限于四份固定板图的几何重建。每个 GPIO 展示一条主路径，共 152 条。受测同网端子对共 221 对。两边独立缩放，KiCad 坐标从左到右、从上到下增加。中心线长度不含垂直孔高、焊盘内转移和连接器。外部导入只读取触点和网络声明。所有结果均不证明实装状态、信号完整性、回流、电气余量、ESD、DRC/LVS 或工艺签核。真实项目的人工方案与自动方案完整比较，仍需要同版顶层、IO 库电气证据、内部模块位置、封装、独立接口要求及后端回读。
