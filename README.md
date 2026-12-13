# 千星奇域 `.gil` 存档读写工具包

一个 DSH skill + 零依赖 Python 工具集，用于**读取、检查和安全修改千星奇域（Miliastra Wonderland）的 `.gil` 关卡存档**。

`.gil` 是带 20 字节自定义头的 Protobuf 容器，没有官方文档；本项目的所有格式结论都来自逐字节逆向实测。它能做到：

- **查看存档**：容器头、顶层字段、内嵌 Lua 脚本、节点图。
- **提取 / 替换内嵌脚本** —— **逐字节安全**（脚本之外的一切原样照抄）。
- **导出节点图坐标**。
- **硬校验任意二进制改动**：容器合法性、字段序列、是否只有目标字段发生变化。

## 安装到 DSH

把整个目录拷到 `~/.dsh/skills/qianxing-gil-io/`：

```
~/.dsh/skills/qianxing-gil-io/
├── SKILL.md
├── README.md
├── LICENSE
└── scripts/
    ├── gil.py
    └── verify_gil.py
```

DSH 只扫描 `skills/` 下的第一层目录，所以目录名必须是 `qianxing-gil-io`。不需要锁文件或符号链接。Windows 上请用 `python`（`python3` 在部分环境是 WindowsApps 桩程序）。

## 用法

```powershell
# 查看
python scripts/gil.py info LEVEL.gil
python scripts/gil.py graphs LEVEL.gil --out reports
python scripts/gil.py script LEVEL.gil --out embedded.lua

# 替换内嵌脚本（安全）
Copy-Item LEVEL.gil BASE.gil
python scripts/gil.py setscript BASE.gil new.lua -o LEVEL.gil
python scripts/verify_gil.py BASE.gil LEVEL.gil
python scripts/gil.py script LEVEL.gil --out _check.lua   # hash 应与 new.lua 相同
```

`verify_gil.py` 默认放行 field 50（脚本）；其他字段用 `--allow <编号> ...`，例如节点图用 `--allow 10`。

## 铁律

1. **先备份**。二进制改动不可逆。
2. **只改目标字段**。其余字节必须与 BASE 完全一致。
3. **改完必校验**。没通过校验的 `.gil` 不算改完。
4. **绝对偏移纪律**。回写嵌套 fixed32 坐标时用字段的 `absContentStart`，绝不用 `contentStart + start`。
5. **BASE 必须是这份文件改前的副本**，不能拿别的工程快照。

## 与编辑器 / 模拟器的分工

- 脚本替换、坐标整理、字段级审计 → 用本工具包，快且可验证。
- 节点连线、引脚、信号参数等可视化配置 → 用编辑器，避免手改二进制出错。
- 模拟器里验证脚本改动需要 **stop → load → start**（`load` 只更新工程快照，不重建运行中的 Worker）。

## 许可

MIT —— 见 [LICENSE](LICENSE)。
