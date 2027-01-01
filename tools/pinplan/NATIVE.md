# PinPlan 2.7.0　PAD 环建图与独立回读

[合成演练](PinPlan.html#native)　[定位差异](PinPlan.html#native-mismatch)　[导入回读](PinPlan.html#native-upload)　[Caravel 真实版图](PinPlan.html#caravel-ring)

## 先试运行

解压源码包，在 `tools/pinplan` 下执行。每次使用不存在的新输出目录。

```sh
node io-cli.mjs --input examples/ring32.json --readback examples/native-placement.tsv --saved examples/native-saved.tsv --stream examples/native-stream.json --out demo-check
```

随包[合成工程](examples/ring32.json)含 29 个 PAD、4 个角单元和 118 个填充单元。用[放置记录](examples/native-placement.tsv)、[独立复开记录](examples/native-saved.tsv)和[流文件记录](examples/native-stream.json)复算，预期 151 个实例均匹配。流文件中 151 个实例只按唯一几何对应，未保留实例名。该演练验证比对程序，不能当作真实 Virtuoso 建图记录。

## 在授权的 Virtuoso 环境中操作

1. **生成当前工程脚本。** 将自己的规划输入保存为 `planning.json`，确认实际 IO 主单元、布局视图、朝向和附着工艺。执行 `node io-cli.mjs --input planning.json --out run-a`。检查 `run-a/plan-report.json` 的 `nativeReady` 与问题列表。只有通过相应门槛才会输出 `create-ring.il` 和 `verify-saved.il`。缺少文件时先排查输入，勿沿用其他工程的脚本。

2. **在独立测试库新建。** 预先建立并映射独立的 `PP_TEST_final`，物理目录与库同名，附着和主单元相同的工艺。确认 `PP_RING_final` 单元不存在。报告目录须可写，位于测试库和所有主单元库之外。下列 SKILL 例子中，先在每个进程将 `ppRunDir` 设为该报告目录的绝对路径字符串，不带末尾斜杠。将两份脚本放入该目录。脚本加载只定义函数，须显式调用。

```lisp
load(strcat(ppRunDir "/create-ring.il"))
ppRingCreateTest("PP_TEST_final" "PP_RING_final" strcat(ppRunDir "/placement.tsv"))
```

脚本先只读检查主单元，按实际外框与朝向计算插入点，再创建实例、保存并关闭，随后在同一进程只读复开并写出 `placement.tsv`。该表的 X、Y 是实例外框中心，不能直接用作 OA 插入原点。若保存后报告失败，已保存单元会保留。先检查现有单元，重新建图须换用未占用的新单元名和新文件名，切勿删除、覆盖或重写既有设计。

3. **用第二个进程只读复开。** 确认建图已经结束，另开有相同库映射的独立 Virtuoso 进程。该进程此前不得打开目标视图。重新设定 `ppRunDir`，只加载复核脚本，不再执行建图函数。

```lisp
load(strcat(ppRunDir "/verify-saved.il"))
ppRingVerifySaved("PP_TEST_final" "PP_RING_final" strcat(ppRunDir "/saved.tsv"))
```

`saved.tsv` 保存库、单元、视图、数据库单位、制造网格及每个实例的原点、局部主单元框与顶层实际框。此流程限于纯实例放置，带布线、图形、过孔、端子、网络或阵列的版图需另行核对。两份 TSV 均须保持原样，包含表头和结尾计数。

4. **可选的 GDS/OASIS 对照。** 从同一已保存视图导出保留层级与单实例引用的流文件，确认顶层名。把工程、两份 TSV 和流文件放在下列命令可读取的位置。Python 需可导入 `klayout.db`。使用 OASIS 时把 `ring.gds` 换为实际文件名。

```sh
python -B stream/read_stream.py ring.gds --top PP_RING_final --out stream.json
node io-cli.mjs --input planning.json --readback placement.tsv --saved saved.tsv --stream stream.json --out checked-a
```

仅在确认导出工具用属性 61 保存实例名时，才在第一条命令中追加 `--name-property 61`。其他属性或无名引用见[流文件读取说明](stream/README.md)。没有流文件时省去 `--stream stream.json`。`--saved` 必须与 `--readback` 同时使用，`--stream` 必须同时提供前两项。也可在[导入回读](PinPlan.html#native-upload)中核对相同资料。

## 怎样判断结果

先看 `readback-report.json` 和 `saved-audit.json`，再用 `saved-instances.csv` 定位主单元、朝向、网格、原点或外框差异。复开及所提供的流文件核对通过后才生成 `native-plan.json`。回读不符会拦截实施脚本。规划命令退出码 0 表示当前预检通过，1 表示输入或写入失败，2 表示冲突或回读差异，3 表示资料待核。核对通过不代表已经验证布线、ESD、DRC、LVS 或工艺签核。

[Caravel 实例对照](PinPlan.html#caravel-ring)读取公开 `chip_io` 的固定版本资料，818 个 DEF 实例的主单元、朝向与插入原点均能对上 GDS。其中 811 个按属性 61 同名对应，7 个无名常量单元按唯一变换定位。GDS 另有 38 条连接图形引用。63 个实例的 GDS 实际框与 LEF 标称框不同，不能把标称框左下当成插入点。配置独有 3 条 `disconnect_vccd`，VSSA 钳位主单元的 LEF 重复声明 `VSSIO`。这些资料差异均需保留，公开版图对照不能替代本工程的原生回读。
