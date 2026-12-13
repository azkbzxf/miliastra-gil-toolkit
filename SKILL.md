---
name: qianxing-gil-io
description: Read, inspect, and safely modify Miliastra Wonderland (千星奇域) .gil level save files — parse the 20-byte header + protobuf container, extract or replace the embedded Lua script, dump node graphs, and verify that a binary edit changed only the intended fields. Use when a task involves .gil save files, embedded level scripts, node-graph coordinates, or "did my binary edit touch anything else".
---

# .gil 存档读写工作流

## Overview

`.gil` 是千星奇域（Miliastra Wonderland）UGC 编辑器的关卡存档。它是**带自定义头的 Protobuf 容器**，没有官方文档；本 skill 的所有格式结论都来自逐字节逆向实测。

核心原则（任何改动都必须遵守）：

1. **先备份，再写入** —— 二进制改动不可逆，改前必须复制一份 `BASE.gil`。
2. **定点改、逐字节校验** —— 只允许目标字段变化，其余字节必须与 BASE 完全一致。
3. **改完必须 verify** —— 没有校验通过的 `.gil` 不算改完，不许跳过。

## 文件格式（逆向实测，无官方文档）

### 容器

```
偏移 0   [4B BE] total     = 文件大小 - 4
偏移 4   [4B BE] version   = 1
偏移 8   [4B BE] magic     = 0x326（与 .gia 同源）
偏移 12  [4B BE] 分片数    = 2
偏移 16  [4B BE] frag0len  = protobuf 正文长度
偏移 20  [frag0len B] protobuf 正文
末尾     [4B BE] 尾片长度声明（通常 4，空尾片，后面没有实际数据）
```

校验关系：`total == 20 + frag0len == 文件大小 - 4`。文件末尾「少 4 字节」是正常的。

### Protobuf 正文

顶层是一组 length-delimited 字段。按编号大致分工（**以你手上这份存档的实际解析为准，不要硬套**）：

| 字段 | 内容 |
|---|---|
| 1 / 2 | 关卡 id / 关卡名 |
| 4 / 31 | 自定义变量声明 / 局内存档结构体 |
| 9 | UI 控件模板表 |
| 10 | 节点图 + 信号管理器 |
| 43 | 编辑器版本 |
| 50 | 内嵌 Lua 脚本（明文 UTF-8） |

节点图路径：`10 → 1 → 1`（`NodeGraph`）；节点在 `→ 3`，节点坐标 `field 5 = x`、`field 6 = y`，都是 **fixed32 小端 float32**。

## 偏移基准铁律（最容易改坏文件的地方）

解析嵌套字段时，必须把**绝对文件偏移**一路传下去：payload 从 `20` 起（`buf.subarray(20, -4)` 的 base = 20）；坐标要写在字段的 `absContentStart`（内容起点），**不是** `start`（相对起点），也不是 `absStart`（tag 起点）。

> 曾因把 `contentStart + start` 双重叠加，把字节改到了 name 字段上，导致整个 protobuf 损坏（`Invalid protobuf field tag`）。**改完必须 verify，不许凭感觉。**

## 工具（随 skill 打包，纯标准库 / 零依赖）

全部用 `python scripts/<脚本>` 调用。Windows 上用 `python`（`python3` 在部分环境是 WindowsApps 桩程序，会退出码 49）。

| 脚本 | 用途 |
|---|---|
| `scripts/gil.py info` | 容器头 + 顶层字段 + 脚本 + 节点图概览 |
| `scripts/gil.py script --out` | 导出内嵌 Lua 脚本（明文源码） |
| `scripts/gil.py setscript -o` | 替换脚本，除脚本外逐字节不动 |
| `scripts/gil.py graphs` | 打印节点图节点坐标（可选 `--out` 写 JSON） |
| `scripts/gil.py diff` | 两份存档逐字段对比 |
| `scripts/verify_gil.py` | 硬校验：容器合法 + 字段序列一致 + 放行字段外逐字节相同 |

## 标准工作流

### A. 读取 / 审视一份存档

```powershell
python scripts/gil.py info  LEVEL.gil
python scripts/gil.py graphs LEVEL.gil --out reports
python scripts/gil.py script LEVEL.gil --out embedded.lua
```

先看 `info` 认清这份存档的版本、字段、脚本和节点图，再决定动哪里。**不同存档的字段布局可能不同，永远以当前文件的解析结果为准。**

### B. 替换内嵌脚本（低风险，唯一"零风险"改动）

```powershell
# 1) 备份
Copy-Item LEVEL.gil BASE.gil

# 2) 改脚本：只重编码脚本段，其余字段照抄原始字节
python scripts/gil.py setscript BASE.gil new.lua -o LEVEL.gil

# 3) 硬校验：字段 50 允许变化，其余逐字节相同
python scripts/verify_gil.py BASE.gil LEVEL.gil
# → 必须 exit 0，输出"校验通过"

# 4) 回读确认脚本一致
python scripts/gil.py script LEVEL.gil --out _check.lua
Get-FileHash _check.lua, new.lua -Algorithm SHA256   # 两个 hash 必须相同
```

`setscript` 的实现细节：只重编码外层两层长度前缀 + 脚本源码，其余字段（含非最短形式的 varint）一律照抄原始字节，写完自检容器头、字段序列、非脚本字段逐字节相同。

### C. 改节点图坐标（中风险）

坐标是 fixed32 小端 float32，写回时用字段的 `absContentStart`。**优先在编辑器里拖动**；确实需要脚本批处理时：

1. 先 `graphs` 认清图的 id / 节点索引 / 当前坐标。
2. 只改目标图的 `x/y`，其余字节不动。
3. `verify_gil.py BASE OUT --allow 10` —— 节点图字段（通常是 10）允许变化，其余字段逐字节相同。
4. 若只想证明结构没变，用 protobuf 解码后忽略 x/y 比对。

### D. 改节点连线 / 参数 / 信号定义（高风险）

引脚引用编号极易错，信号参数改动必须同步改客户端。**优先在编辑器里操作，或通过 `.gia` 导入替换**；手改二进制后必须做结构化拓扑比对（忽略坐标后节点/连线/参数完全一致）。

## 验证铁律（缺一不可）

1. **容器合法**：`total == size - 4`、magic 正确、分片长度自洽。
2. **字段序列一致**：顶层字段编号顺序不能多变少、不能换序。
3. **改动范围可控**：未被放行的字段逐字节相同（`verify_gil.py` 通过）。
4. **回读一致**：写进去的脚本读出来 hash 一致。

`verify_gil.py` 默认放行 `field 50`（脚本）；需要放行其他字段时用 `--allow <编号> ...`：

```powershell
python scripts/verify_gil.py BASE.gil OUT.gil --allow 10 50
```

## 常见坑

- **偏移基准叠加**：用 `absContentStart`，不要 `contentStart + start` 双重叠加。
- **用错 BASE**：BASE 必须是"这份存档改之前"的备份，不能是别的工程快照，否则校验无意义。
- **`python3` 桩程序**：本机用 `python`。
- **改了不重进关卡 / 不上传**：脚本改完要重新进关卡（OnStart 整体加载，热改不生效）并重新上传。
- **凭文档猜字段号**：字段布局因存档而异，先 `info` / `graphs` 解析当前文件。

## 与编辑器 / 模拟器的分工

`.gil` 是磁盘上的存档文件；编辑器负责节点图连线、信号等可视化配置。二者配合时的经验：

- 简单脚本替换、坐标整理、字段级审计 → 用本 skill 的脚本，快且可验证。
- 连线、引脚、信号参数等可视化配置 → 用编辑器，避免手改二进制出错。
- 改完脚本在模拟器里验证时，源码改动需要 **stop → load → start**（`load` 只更新工程快照，不重建运行中的 Worker）。
