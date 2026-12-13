# 千星奇域 `.gil` 存档读写工具包

一个 DSH skill + 工具集，用于**读取、检查和安全修改千星奇域（Miliastra Wonderland）的 `.gil` 关卡存档**。

`.gil` 是带 20 字节自定义头的 Protobuf 容器，没有官方文档；本项目的所有格式结论都来自逐字节逆向实测。

本项目合并了两套互补能力：

| 能力 | 实现 | 依赖 |
|---|---|---|
| 存档解析、内嵌 Lua 脚本导出/替换、节点坐标导出、字段级字节校验 | `scripts/gil.py` + `scripts/verify_gil.py` | 纯 Python 标准库，零依赖 |
| TypeScript 服务端节点图 → `.gia` 编译、按图索引整图替换、结构校验 | `scripts/gil-graph.mjs` + 工作流文档 | Node.js 22+ 与 `genshin-ts@0.3.0` |

## 安装到 DSH

把整个目录拷到 `~/.dsh/skills/qianxing-gil-io/`：

```
~/.dsh/skills/qianxing-gil-io/
├── SKILL.md
├── README.md
├── LICENSE
├── assets/
│   └── server-entity.ts
├── references/
│   └── node-graph-workflow.md
└── scripts/
    ├── gil.py
    ├── verify_gil.py
    └── gil-graph.mjs
```

DSH 只扫描 `skills/` 下的第一层目录，所以目录名必须是 `qianxing-gil-io`。Windows 上请用 `python`（`python3` 在部分环境是 WindowsApps 桩程序）。

## 用法

### A. 存档读取 / 脚本替换（Python，零依赖）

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

### B. TypeScript 节点图 → `.gia` → 整图替换（Node）

需在有写权限的构建目录安装 `genshin-ts@0.3.0`。完整步骤见 [`references/node-graph-workflow.md`](references/node-graph-workflow.md)。

```powershell
node scripts/gil-graph.mjs inspect --base '.\latest.gil'
node scripts/gil-graph.mjs replace --base '.\latest.gil' --gia '.\graph.gia' --id <图索引> --out '.\graph-test.gil'
node scripts/gil-graph.mjs verify --base '.\latest.gil' --candidate '.\graph-test.gil' --id <图索引>
```

`verify` 报告应有 `unchangedOutsideTarget:true`，实际替换时还应有 `graphChanged:true`。图含自定义信号时，先在信号管理器确认参数顺序与类型再导出底稿。

## 铁律

1. **先备份**。二进制改动不可逆。
2. **只改目标字段**。其余字节必须与 BASE 完全一致。
3. **改完必校验**。没通过校验的 `.gil` 不算改完。
4. **绝对偏移纪律**。回写嵌套 fixed32 坐标时用字段的 `absContentStart`，绝不用 `contentStart + start`（会把字节写到别的字段上）。`gil-graph.mjs` 走官方 injector 做整图替换，不做裸坐标回写，无此风险。
5. **BASE 必须是这份文件改前的副本**，不能拿别的工程快照。

## 与编辑器 / 模拟器的分工

- 脚本替换、坐标整理、字段级审计 → 用 Python 工具，快且可验证。
- TypeScript 编译 + 整图替换 → 用 `gil-graph.mjs`。
- 节点连线、引脚、信号参数等可视化配置 → 可直接在编辑器操作。
- 模拟器里验证脚本改动需要 **stop → load → start**（`load` 只更新工程快照，不重建运行中的 Worker）。
- 离线校验只证明修改范围；导入/试玩/信号触发必须在编辑器里实测。

## 致谢

节点图整图替换能力合并自 [@fwxzql-76/miliastra-node-graph](https://github.com/fwxzql-76/miliastra-node-graph)，原 `gil-graph.mjs` 与工作流文档在本仓库做了路径与注释适配。

## 许可

MIT —— 见 [LICENSE](LICENSE)。
