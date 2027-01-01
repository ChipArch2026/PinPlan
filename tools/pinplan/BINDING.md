# PinPlan 2.5.0　封装脚约束与原板兼容性

[封装脚约束](PinPlan.html#binding)　[查封装脚](PinPlan.html#package)　[原板与换位](PinPlan.html#board)　[复位位 3](PinPlan.html#reset-chain)

## 在自己的工程限定脚号

在「规划输入」导入完整工程或分别提供顶层网表、端口、IO 库、模块、封装及关联表。在「封装脚约束」选一个端口，填写可用脚号和资料版次，设置可选的模块中心至 PAD 中心的最大曼哈顿距离。先试算，再保存规则。保存会刷新候选，原绑定保留到明确应用。可以撤销和重做。导出 `planning.json` 可保存完整输入，`candidate.json` 仅含候选工程。

整表可在「规划输入 → 封装脚约束」用 JSON 导入或编辑。首条手填规则默认只限定已列端口。整表模式需要覆盖电源、地及所有其他端口。用 `null` 明确移除整个可选约束表。不提供该表的旧工程保留原流程。

```json
{
  "schema": "pinplan-binding/1",
  "project": "Bridge_Binding32",
  "source": "PP_DEMO 合成转接板 · B 版",
  "scope": "listed",
  "rows": [
    {"port": "dout[2]", "pins": ["22", "23", "24", "25"], "maxDistanceUm": 490}
  ]
}
```

- `project` 必须与工程名吻合。`source` 请填写可追溯的图纸或引脚表版本。用户声明的来源不自动构成工艺证据。
- `scope` 取 `all` 或 `listed`。同一端口只能出现一次。`pins` 是当前封装表中的脚号字符串，保留前导零和大小写。单个脚号固定外部功能，多个脚号提供可交换范围。约束表至多 4096 行和 65536 个选项。未知脚号、重复项及空列表均不能通过。
- `maxDistanceUm` 可省略。填写时以 µm 为单位，最多三位小数，零表示不允许任何中心距离。该限值约束绝对距离。MPW7 换位页另有相对于原方案的增量限制，二者独立。
- 首先对允许列表做一对一匹配。列表容量不足时，给出一组争用端口和可用脚，保留原方案。匹配可行后还要满足差分、锁定、电气、区域和几何条件。规划时筛选暂定位置，排环和沿边优化后再核对实际中心。没有找到可交付候选不代表不存在其他可行排布。
- 违反约束或关键资料缺失会阻止应用、DEF、Tcl、放置表和原生建图脚本。检查表和预览仍可下载。`binding-audit.csv` 逐项包含原脚、候选脚、允许列表、距离、余量和原因，整表问题见 `plan-report.json`。请按文本导入脚号列。

## 复算合成工程

[完整算例](examples/binding.json) 中 29 个端口受限，8 个允许在输出组内重排。`dout[2]` 限 490 µm，候选为 22 脚，474 µm，余量 16 µm。输入 473.999 会阻止放行。另有[三口争两脚](PinPlan.html#binding-shortage)和[全表缺时钟](PinPlan.html#binding-missing)两个反例。以上只用于验证软件。

```text
node io-cli.mjs --input examples/binding.json --binding examples/binding-rules.json --out run-binding
node io-cli.mjs --input examples/binding-shortage.json --out run-shortage
node io-cli.mjs --input examples/binding-missing.json --out run-missing
node io-cli.mjs --board examples/exchange.json --out run-board
```

需使用全新输出目录。成功、输入错误、冲突、待核分别返回 0、1、2、3。`--board` 是对固定公开资料的只读复算，即使原板网络相符，GPIO29 仍有复位差异，预期返回 2，不生成后端脚本。

## 核实真实换位的代价

1. 在[线长试算](PinPlan.html#exchange)按同一信号设 79.110 µm。端点估算会选择 22 与 24 换位。切换为实线副本，此限值会保留原方案。调到 245.830 µm 才满足实线限制。按固定脚跟踪时的门槛是 28.980 µm。已布线对照只含归档原走线和一个独立局部副本。
2. 点「核对当前换位与原板功能」，或将保存的 `mpw7-exchange-parameters.json` 在原板对照页重新载入。固定资料取自 [MPW7 档案](https://foss-eda-tools.googlesource.com/third_party/shuttle/sky130/mpw-007/slot-001/+/1615059b1471bb101675f97c4811a0eec71e1aa5/)、[QFN 键合图](https://github.com/efabless/caravel_board/blob/2812cfd3896e2b1004b5f4559e0601c90cd18f55/docs/caravel_qfn_bond.pdf)、[载板](https://github.com/TinyTapeout/caravel-breakout-pcb/tree/5ab5dc4b9c6ddeee8db3d5dbac90968afc86f19b)和[演示板](https://github.com/TinyTapeout/tt123-demo-pcb/blob/3d721a6b23f42c0d14f2ca83d343fb73494438dd/mpw-mb1.kicad_pcb)。
3. 按 QFN 2.2 或 WLCSP A2 的 CON1.n、CON2.n 分别与演示板 2.2.6 的 J7.An、J7.Bn 同号配对。原方案 30 个工程信号均有对应，换位会把 `inputs[1]` 与 `inputs[3]` 对调。要求维持板级功能时应保留原分配。QFN 3.2 的载板触点已重排，不沿用这套匹配。
4. GPIO29 的 380 号复位线经同版控制器门和触发器直达 INP_DIS。参考逻辑假设下，稳定复位时分别推得 1 和 0。该差异不直接控制 OE_N。没有证据确认串行重写、动态波形或具体批次实装。实板对照不会向当前工程写入任何候选。

原始映射和版本摘要见 [QFN](examples/caravel-qfn64.json)、[载板](examples/tt-carriers.json)、[演示板](examples/tt-demo.json)和[同版路径](examples/mpw7-reset-chain.json)。资料只支持逻辑映射和限定范围内的连通性核对。实际键合、封装负载、固件兼容与工艺签核仍须独立验证。
