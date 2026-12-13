---
name: qianxing-gil-io
description: Read, inspect, and safely modify Miliastra Wonderland (千星奇域) .gil level save files — parse the 20-byte header + protobuf container, extract or replace the embedded Lua script, dump node graphs, compile TypeScript server graphs to .gia and replace a graph by index, and verify that a binary edit changed only the intended fields. Use when a task involves .gil save files, embedded level scripts, node graphs, or "did my binary edit touch anything else".
---

# 千星奇域 `.gil` 存档读写 + 节点图

## Overview

`.gil` 是千星奇域（Miliastra Wonderland）UGC 编辑器的关卡存档：**带自定义头的 Protobuf 容器**，无官方文档，本 skill 的格式结论来自逐字节逆向实测。

本 skill 把两类能力合并到一处（各自独立，可按需只用其一）：

| 能力 | 工具 | 定位 |
|---|---|---|
| 存档读取 / 脚本替换 / 字段级审计 | `scripts/gil.py` + `scripts/verify_gil.py`（纯 Python 标准库） | 轻量、零依赖 |
| TypeScript → `.gia` 编译 / 按图索引整图替换 | `scripts/gil-graph.mjs`（Node.js + `genshin-ts@0.3.0`） | 功能完整、依赖编译器 |

核心原则（任何改动都必须遵守）：

1. **先备份，再写入** —— 二进制改动不可逆，改前复制 `BASE.gil`。
2. **定点改、逐字节校验** —— 只允许目标字段变化，其余字节必须与 BASE 完全一致。
3. **改完必须 verify** —— 没有校验通过的 `.gil` 不算改完。

## 文件格式（逆向实测）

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

### Protobuf 正文（字段布局因存档而异，以当前文件解析为准）

| 字段 | 内容 |
|---|---|
| 1 / 2 | 关卡 id / 关卡名 |
| 4 / 31 | 自定义变量声明 / 局内存档结构体 |
| 9 | UI 控件模板表 |
| 10 | 节点图 + 信号管理器 |
| 43 | 编辑器版本 |
| 50 | 内嵌 Lua 脚本（明文 UTF-8） |

节点图路径：`10 → 1 → 1`（`NodeGraph`）；图记录在 `→ 1 → 5` 带索引和类型，节点在 `→ 3`，节点坐标 `field 5 = x`、`field 6 = y`，均为 **fixed32 小端 float32**。

## 偏移基准铁律（最容易改坏文件的地方）

解析嵌套字段时，把**绝对文件偏移**一路传下去：payload 从 `20` 起（`buf.subarray(20, -4)` 的 base = 20）；坐标要写在字段的 `absContentStart`（内容起点），**不是** `start`（相对起点），也不是 `absStart`（tag 起点）。

> 曾因把 `contentStart + start` 双重叠加，把字节改到了 name 字段上，导致 protobuf 全盘损坏（`Invalid protobuf field tag`）。`gil-graph.mjs` 的 `readFields` 存的是相对 `subarray`，只用于定位整图 blob、不做坐标回写，没有此风险；但任何自己写的定点坐标修改都必须遵守本铁律。

## 工具

全部脚本随本 skill 打包。Python 工具用 `python`（本机 `python3` 可能是 WindowsApps 桩程序，退出码 49）；Node 工具需 Node.js 22+ 并在**有写权限的构建目录**里装 `genshin-ts@0.3.0`。

| 脚本 | 用途 |
|---|---|
| `scripts/gil.py info` | 容器头 + 顶层字段 + 脚本 + 节点图概览 |
| `scripts/gil.py script --out` | 导出内嵌 Lua 脚本 |
| `scripts/gil.py setscript -o` | 替换脚本，除脚本外逐字节不动 |
| `scripts/gil.py graphs` | 打印节点图节点坐标（可 `--out` 写 JSON） |
| `scripts/gil.py diff` | 两份存档逐字段对比 |
| `scripts/verify_gil.py` | 硬校验：容器合法 + 字段序列一致 + 放行字段外逐字节相同 |
| `scripts/gil-graph.mjs inspect` | 只读列出存档里的图索引 / 类型 / 名称 |
| `scripts/gil-graph.mjs replace` | 用 `.gia` 按索引整图替换，生成存档副本 |
| `scripts/gil-graph.mjs verify` | 独立校验：只有目标图变化，其余字段逐字节相同 |
| `assets/server-entity.ts` | 最小服务器实体图示例，首次验证用 |
| `references/node-graph-workflow.md` | TypeScript → `.gia` → 替换 → 验收的完整工作流 |

## 工作流 A：脚本替换 / 坐标整理 / 字段审计（Python）

### 读取 / 审视

```powershell
python scripts/gil.py info  LEVEL.gil
python scripts/gil.py graphs LEVEL.gil --out reports
python scripts/gil.py script LEVEL.gil --out embedded.lua
```

### 替换内嵌脚本（低风险）

```powershell
Copy-Item LEVEL.gil BASE.gil
python scripts/gil.py setscript BASE.gil new.lua -o LEVEL.gil
python scripts/verify_gil.py BASE.gil LEVEL.gil          # 必须 exit 0
python scripts/gil.py script LEVEL.gil --out _check.lua   # hash 与 new.lua 相同
```

`setscript` 只重编码外层两层长度前缀 + 脚本源码，其余字段（含非最短形式 varint）照抄原始字节。

### 改节点坐标（中风险）

坐标是 fixed32 小端 float32，回写用 `absContentStart`。优先在编辑器里拖动；批处理时：先 `graphs` 认清图 id / 节点索引，只改目标图 x/y，再 `verify_gil.py BASE OUT --allow 10`。若只想证明结构没变，用 protobuf 解码后忽略 x/y 比对。

### 连线 / 参数 / 信号定义（高风险）

引脚引用编号极易错、信号参数改动要同步改客户端。**优先编辑器或 `.gia` 替换**；手改后必须做忽略坐标的结构化拓扑比对。

## 工作流 B：TypeScript 节点图 → `.gia` → 整图替换（Node）

先按 [完整工作流](references/node-graph-workflow.md) 准备工具、编译、替换和实机检查。摘要：

```powershell
# 在有写权限的构建目录
npm.cmd init -y
npm.cmd install --save-dev --save-exact genshin-ts@0.3.0
node <skill>\scripts\gil-graph.mjs inspect --base '.\latest.gil'
# 编辑 graph.ts（从 assets/server-entity.ts 起步），对齐 g.server({ id, mode, type })
npm.cmd exec -- gsts --lang en-US --noinject .\graph.ts

node <skill>\scripts\gil-graph.mjs replace --base '.\latest.gil' --gia '.\graph.gia' --id <索引> --out '.\graph-test.gil'
node <skill>\scripts\gil-graph.mjs verify --base '.\latest.gil' --candidate '.\graph-test.gil' --id <索引>
```

- 编译产物 `.gia` 是图资产，`.gil` 是关卡存档。替换粒度是**一张完整图**，图索引/类型必须与目标一致。
- `replace` 经 Genshin-TS 官方 injector 注入，报告需 `unchangedOutsideTarget:true` 且实际替换时 `graphChanged:true`。
- 图含自定义信号时，在信号管理器确认名称、参数顺序和类型再导出底稿；替换用存档已有信号定义解析引用。
- 首次验证从空图或 `_GSTS` 前缀图开始；替换已写好逻辑的普通图才加 `--allow-nonempty`。
- 两种交付方式任选：编辑器导入 `.gia`（适合协作/首次接入），或在 `.gil` 副本中定点替换（仅当任务允许改 GIL 节点图）。

## 验证铁律（缺一不可）

1. **容器合法**：`total == size - 4`、magic 正确、分片自洽。
2. **字段序列一致**：顶层字段编号顺序不能多/少/换序。
3. **改动范围可控**：未放行字段逐字节相同（`verify_gil.py` 通过；或 `gil-graph.mjs verify` 的 `unchangedOutsideTarget:true`）。
4. **回读一致**：写进去的脚本读出来 hash 一致。
5. **真机验收**：离线校验只证明修改范围；导入/试玩/信号触发必须在编辑器里实测。

`verify_gil.py` 默认放行 field 50；其他字段用 `--allow <编号> ...`，例如节点图 `--allow 10`。

## 常见坑

- **偏移叠加**：用 `absContentStart`，不要 `contentStart + start`。
- **用错 BASE**：BASE 必须是这份文件改前的备份，不能是别的工程快照。
- **图索引 vs 实体 GUID**：`inspect` 里的是图索引，不是关卡实体 GUID。
- **图类型不符**：`g.server` 的 `mode`/`type` 要与目标图一致（超限/经典服务器实体图可能共享数字类型，需对照关卡模式）。
- **`python3` 桩程序**：本机用 `python`。
- **改了不重进/不上传**：脚本改完要重新进关卡并上传；模拟器验证需 **stop → load → start**。

## 致谢

节点图整图替换部分合并自 [@fwxzql-76/miliastra-node-graph](https://github.com/fwxzql-76/miliastra-node-graph)，原脚本 `gil-graph.mjs` 与工作流文档在此基础上有路径/注释适配。
