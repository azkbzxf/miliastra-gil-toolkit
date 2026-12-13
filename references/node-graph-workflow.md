# 从 TypeScript 到千星奇域节点图

流程为 `.ts` → `.gs.ts` → 节点图 IR `.json` → `.gia`。Genshin-TS 将支持的 TypeScript 写法编译成编辑器节点与连线。`.gia` 是图资产，`.gil` 是关卡存档。此前在坦克项目中，服务端逻辑以 `.ts` 维护，编译出 `.gia` 后，调用 Genshin-TS 的 `createInjector().injectManyBytes()` 在存档副本中替换已有图。 [Genshin-TS 编译产物说明](https://gsts.moe/zh/doc/pipeline/artifacts)

## 1. 在编辑器准备目标

1. 在千星沙箱的服务器节点图资源管理器确认目标图的分类，例如超限模式的服务器实体图。首次替换时，可在对应分类建一张空图并起容易辨认的名字，例如 `_GSTS_GraphSmoke`。
2. 在关卡实体或实际使用的物件上挂载该图，保存关卡。记下节点图卡片上的**索引**。同时记下它挂在哪个实体上，方便导入后核对。
3. 图含自定义信号时，在信号管理器确认名称、参数顺序和类型，再保存。二进制替换使用存档中已有的信号定义来解析编译产物中的信号引用。
4. 从「存档」页面导出本轮已保存的 `.gil`。把导出文件作为只读底稿。重复迭代时，先核对开发者是否又在编辑器里改了关卡、信号或挂载。

来源见 [官方千星沙箱指南](https://act.mihoyo.com/ys/ugc/tutorial/detail/mho777i0ga90)、[官方存档导入与导出](https://act.mihoyo.com/ys/ugc/tutorial/course/detail/mhjuwpiubrh0) 与 [Genshin-TS 信号文档](https://gsts.moe/zh/doc/events/signals)。

## 2. 编译 TypeScript

在有写权限的空构建目录执行下面的 PowerShell 命令。把示例中的 Skill 路径改成实际解压位置。若项目已有配置和依赖，优先使用项目自己的构建目录和命令。这里以通过离线验证的 `genshin-ts@0.3.0` 和 Node.js 22 为例。

```powershell
$graphSkill = 'C:\dev\skills\qianxing-gil-io'
$graphTool = Join-Path $graphSkill 'scripts\gil-graph.mjs'
npm.cmd init -y
npm.cmd install --save-dev --save-exact genshin-ts@0.3.0
Copy-Item -LiteralPath (Join-Path $graphSkill 'assets\server-entity.ts') -Destination '.\graph.ts'
```

若已有 `.gil`，可用脚本只读列出索引和数字类型。后续命令中的 `1073741825` 只作示例。

```powershell
node $graphTool inspect --base '.\latest.gil'
```

编辑 `graph.ts`，将 `g.server({ id, mode, type })` 改成目标图的值，并保持要替换的图所依赖的公开变量和信号契约。已有手工节点图时，可依据编辑器中的节点、连线和变量编写对应的 `.ts`。替换粒度是一张完整图，变量声明和节点逻辑都来自新图。使用 Genshin-TS 支持的运行时和类型，例如节点图整数可写成 `10n`。同步、异步和常规 JS 库的可用性以编译器子集为准。

```powershell
npm.cmd exec -- gsts --lang en-US --noinject .\graph.ts
```

等待命令成功，从本轮日志取得 `.gia` 路径。裸单文件命令通常在源文件旁生成 `.gia`，配置项目可能输出到 `dist`。`.gs.ts` 可查看实际生成的节点调用，`.json` 可核对图索引、节点和连接。`tsc` 可用于类型检查，节点图资产由 `gsts` 生成。编译失败时查本轮错误并核对产物时间，避免误用上次生成的文件。 [Genshin-TS 安装说明](https://gsts.moe/zh/doc/quick-start/install) · [g.server 参数](https://gsts.moe/zh/doc/events/gserver) · [编译产物](https://gsts.moe/zh/doc/pipeline/artifacts)

在 macOS/Linux 可用 `npm` 和对应的路径语法编译、检查或打包。实际导入与试玩在能运行编辑器的环境中进行。

## 3A. 通过编辑器导入 `.gia`

在千星沙箱的对应节点图资源管理器导入外部节点图资产。导入后查看图的类别、索引和事件入口。在要使用的实体上添加或换成导入的图，并保存。界面若没有原位替换入口，挂载新图并从该实体移除旧图的挂载，避免两个图同时处理一个事件。

对于引用自定义信号的数据，核对编辑器里的实际信号和引脚。无注入的 Genshin-TS 产物可能仍含有待绑定的信号节点标记，按编辑器可用功能重新选择已注册的信号，或使用下一节的定点替换，把引用解析到该底稿的实际信号 ID。 [官方节点图资源管理器](https://act.mihoyo.com/ys/ugc/tutorial/detail/mho777i0ga90) · [Genshin-TS 信号文档](https://gsts.moe/zh/doc/events/signals)

## 3B. 在 `.gil` 副本中替换已有图

从安装依赖的构建目录执行。底稿、`.gia` 与输出路径都可写绝对路径。检查 `inspect` 的名称与索引后，将命令中的 ID 换成目标图的实际索引。

```powershell
node $graphTool replace --base '.\latest.gil' --gia '.\graph.gia' --id 1073741825 --out '.\graph-test.gil'
node $graphTool verify --base '.\latest.gil' --candidate '.\graph-test.gil' --id 1073741825
```

通常从空图或 `_GSTS` 前缀的图开始。明确要替换已写好逻辑的普通图时，给 `replace` 加 `--allow-nonempty`，它对应 Genshin-TS 的 `skipNonEmptyCheck`，仅用于上述索引的副本操作。`replace` 向 `injectManyBytes` 传入原文件字节和一个 `{ giaBytes, targetId }`，核验结果后以新文件名独占写入。已有同名输出时换一个名字。若目标图已经与生成结果完全相同，报告 `graphChanged: false`，跳过写入。

`verify` 独立解析两个文件。对已验证的 GIL 结构，节点图记录在 Protobuf 路径 `10 → 1 → 1`，记录中含图类型和索引。脚本定位新旧文件里的同一条图记录，允许变化的是该记录正文及包裹它的长度。每一级的相邻字段、容器标记、图的索引和类型都会核对。报告应有 `unchangedOutsideTarget: true`，实际替换时还应有 `graphChanged: true`。原有场景、控件、Lua、信号定义、挂载及其他节点图均在逐字节核对范围内。超限和经典的服务器实体图可能共享数字类型 `20000`，要把编译 IR 的 `graph.mode` 与编辑器关卡模式对照。当前脚本支持已验证的容器版本 1，遇到未来布局或无明确图类型的存档，可改用编辑器资产导入。

## 4. 验收和排错

按官方方式把新增 `.gil` 导入为一份独立存档。确认目标图内容、原挂载和信号引脚，再运行最小触发用例。使用示例时，挂载实体创建后应能在服务器节点图日志看到 `[GSTS] server entity graph started`。事件或变量有实际玩法用途时，还应验证正常触发、重开、多人接收等对应路径。离线检查只确认产物和修改范围。

| 现象 | 怎么查 |
|---|---|
| 找不到索引或找到两条同索引 | 对照编辑器图卡片，排除把关卡实体 GUID 当索引。重新保存并导出当前测试存档。 |
| 图类型不符 | 核对 `g.server` 的 `mode`、`type` 及目标图分类。按实际类型重新编译。 |
| 信号解析失败 | 核对中文参数名、顺序和类型。在信号管理器保存后重新导出。服务器给 Lua 发消息时，确认目标是玩家实体及发送节点对应客户端脚本。 |
| Windows 生成 `.gia` 时出现 `Cannot read directory` 或 `Could not resolve ...gs.ts` | 如果构建目录在系统临时文件夹，将完整构建目录放到当前工作区再试。本次验证中，原版 Genshin-TS 在工作区内成功编译。仅更新检查报权限提示时，查看实际编译退出状态和本轮 `.gia`。 |
| 校验发现图外字段不同 | 保留原底稿，核对所用 SDK 和文件选项。若任务需要新增场景实体、信号、挂载或脚本，先在编辑器做这些变动并重导出，再替换图，或交付 `.gia`。 |

资料见 [官方存档导入教程](https://act.mihoyo.com/ys/ugc/tutorial/course/detail/mhjuwpiubrh0) 与 [官方服务器节点图日志入口](https://act.mihoyo.com/ys/ugc/tutorial/detail/mhlh4n9m4i56)。
