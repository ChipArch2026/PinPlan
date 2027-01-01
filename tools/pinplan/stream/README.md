# 离线核对 GDSII 和 OASIS 实例

在这个目录中执行。实测 Python 3.12.16 和 KLayout Python 0.30.14，运行环境需要能导入 `klayout.db`。输入为已有的、可信的本地流文件。脚本不访问 OA、Virtuoso 会话、PDK 或网络，只写一个新的 JSON 文件。

```sh
python -B read_stream.py ring.gds --top PP_RING_demo --out ring.json --name-property 61
python -B read_stream.py ring.oas --top PP_RING_demo --out ring-oas.json
python -B test_read_stream.py -v
```

- `--top` 必须准确指定流文件中的根单元。多个根中只读指定的一个。可直接读取 gzip 压缩的 GDSII 和 OASIS，`sourceSha256` 针对收到的原始文件字节，包括可能的 gzip 封装。
- 只有确认导出工具使用某个属性保存实例名时才填 `--name-property`。数字 61 是示例。OASIS 也可以指定字符串属性名。未指定或个别属性缺失时，`pad` 为 null。不要从数组顺序推断身份。重复、非字符串、不可见的名称会被拒绝。
- `dbuUm` 是每个文件数据库单位对应的微米数。所有点和框均为整数 DBU。`origin` 是实例变换平移量，`masterBox` 是引用单元在自身坐标中的外框，`box` 是顶层坐标中的实际外框，依次为左、下、右、上。`orient` 的镜像先做轴反射，再逆时针旋转。保留 GDS/OASIS 实际 master 名。主单元全层包围框可能包含标注或引出金属，不能当作 OA 工艺边界或 LEF 尺寸。
- 只列顶层直接引用。顶层图形数 `topShapes` 单独记录。拒绝无直接实例、空主单元、未解析引用、顶层阵列、非正交或非单位放大。OASIS 可能将规则重复的独立实例合并为阵列。此时应由源工具保留标量引用另行导出。输入文件及解压后上限各 512 MiB，顶层最多 65536 个实例，JSON 上限 32 MiB。
- 退出码 0 仅表示已生成几何观测。1 为读取或写入失败，2 为调用方式有误。报告不提供 OA 库名、视图、端子连接、实际工艺身份或 DRC/LVS 结论。`nativeVerified` 和 `approved` 始终为 false。

测试脚本在临时目录独立生成偏心矩形，使用手算坐标核对八种变换，另有缺失属性、压缩、重名、错顶层、阵列、缩放、旋转、空单元和不覆盖已有文件等测试。
