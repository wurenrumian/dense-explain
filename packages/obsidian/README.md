# Dense Explain for Obsidian

把 vault 里的一篇 Markdown 或 MDX 转成 Dense Explain 的 scroll 页面，并用 Chrome 打开——于是浏览器的 AI 侧栏（Gemini）能读到你正在看的那一页。

本文件是插件的完整参考；面向使用者的简要指南见 [`docs/OBSIDIAN.md`](../../docs/OBSIDIAN.md)。

## 入口

- **笔记头部图标**：阅读/编辑视图右上角那个书本按钮旁边，点一下就出页面（位置随标签页走，新开的标签页也会出现）。
- **左侧 ribbon**、**命令面板**（`Dense Explain:` 开头的命令）、**文件列表 / 标签页右键**、**编辑器右键**。

## MDX 文件

vault 里的 `.mdx` 由插件自己的视图打开，**默认进入阅读**；编辑器右上角头部有一个切换按钮（类似 Obsidian 原生笔记的阅读/编辑按钮），图标与悬停提示指向将切换到的模式（阅读时显示 `code` /「源码」，源码时显示 `book-open` /「阅读」）。Dense Explain 的头部按钮、命令、右键菜单、双链、深度跟随、导出与清理也把 `.mdx` 当笔记处理。

- **阅读模式**：用 Obsidian 自己的阅读渲染器显示一份去掉组件标签的 Markdown，组件形状会尽量变成对应元素：
  - `ScrollHeader` / `ScrollSection` → `#` / `##` 标题；`ScrollDocument`、`ScrollProse` 和布局容器只保留内容。
  - `Callout` / `Insight` / `Details` → Obsidian callout（可折叠），`Quote` → 引用块。
  - `Math` / `MathBlock` → `$…$` / `$$…$$`；`Mermaid` → `mermaid` 代码块；`CodeBlock`、`Implementation`、`CodeTabs`、`AnnotatedCode`、`CodeDiff` → 代码围栏。
  - `Figure` → Markdown 图片；`DataTable`、`DecisionMatrix`、`Compare`、`Chart` → Markdown 表格；`Checklist` → 任务列表；`Flow`、`Timeline`、`KeyTakeaways` 等 → 有序/无序列表。
  - 未知或复杂组件去掉标签，保留 `title` 和文本内容；不执行任何 JSX/JS/ESM。
- **源码模式**：显示并可直接编辑原始 `.mdx` 文件，保存行为同普通文本文件。
- **Chrome 页面**：点右上角 Dense Explain 按钮（或命令）时，普通 `.mdx` 会按真实 MDX 直接编译，保留完整 Dense Explain 组件；只有含顶层 `import` / `export` 的 `.mdx` 才回退为普通 Markdown 直转。Obsidian 内的阅读模式只是简化阅读视图，完整组件效果以 Chrome 页面为准。

## 它怎么工作

```
笔记.md / 笔记.mdx ──► Obsidian 方言改写 ──► scroll MDX ──► MDX function body ──► HTML
                      双链/嵌入/附件         src/model/    @mdx-js/mdx           复用预构建 runtime
```

和 CLI 的区别只有一处：CLI 为每篇文档跑一次 Vite（1.4–4.2s，把 React 运行时重新打一遍），插件只编译文档本身（约 20–50ms），运行时来自 `packages/runtime` 的预构建产物：

| 产物 | 体积 | 何时用 |
| --- | --- | --- |
| `runtime/lite` | 202 KB + 147 KB | 普通笔记 |
| `runtime/mermaid` | 872 KB + 147 KB | 有 ```mermaid 图 |
| `runtime/math` | 460 KB + 1.6 MB | 有公式（KaTeX，字体占大头） |
| `runtime/full` | 1.1 MB + 1.6 MB | 公式和图表都有 |

四份运行时按需复制，只有用到的 flavour 才会出现在输出目录里；笔记里没有公式时不会付 KaTeX 的代价。

## 输出目录

默认是仓库根目录下的隐藏文件夹 `.dense-explain/`（Obsidian 文件列表不显示，文件管理器和「打开输出目录」命令可直达），可在设置里指定其他目录：相对仓库的路径（如 `dense-explain-out`）、`~/...` 或绝对路径都支持。旧版本默认放在用户缓存目录或系统临时目录，升级后首次加载插件会自动把旧目录迁到仓库内的 `.dense-explain/`（自定义了输出目录的保持不变）。目录是扁平且自包含的：

```
<输出目录>/
├── index.html                    # 目录页：列出所有已生成页面
├── 我的笔记.html
├── 另一篇笔记.html
├── _assets/<hash>.png            # 内容寻址，多篇共用一张图只存一份
└── runtime/{lite,mermaid,math,full}/…
```

打开页面时插件默认在 `127.0.0.1` 启动一个只读静态服务（每个输出目录一个、端口随机、只监听回环地址、插件卸载即关闭），再把页面以 `http://127.0.0.1:<port>/...` 交给 Chrome：这样 Gemini 侧栏可以像普通网页一样读取页面上下文，跨页相对链接和附件也在同一服务下工作。设置里的「打开 HTML 的浏览器」可选 **Chrome（自动查找，默认）**、**系统默认浏览器**或**自定义可执行文件**；生成后的 HTML 不占用 Obsidian 标签页，直接用选定的浏览器打开。关闭设置里的「通过本地服务打开」即可改回 `file://`（整个输出目录自包含，挪走或用其他静态服务也能打开）。要往外发：**导出单文件 HTML**（入口页 + 内联运行时和图片，跨页链接不可用）或**打包导出**（zip：入口页 + 跟随页 + 附件 + 运行时，链接可用）。

## 外观与系统主题

- 页面固定使用 880px 阅读柱：Markdown 表格（`.md` 直转和 `.mdx` 里的 GFM 表格）都会升级为 `DataTable`，但不会把所在章节拉成宽屏；超宽表格在阅读柱内横向滚动。
- 默认跟随系统的浅色 / 深色（插件设置里的「外观模式」），切换系统主题时已打开的页面会实时跟着变。
- 页面右上角调色板菜单里有「明暗」三项：**跟随系统 / 浅色 / 深色**；工具栏的太阳/月亮按钮仍是快速切换浅色/深色。
- 插件页面使用独立的本地存储键，不和 CLI 产物或其他本地 HTML 页面互相覆盖。想把页面恢复成自动跟随，在菜单里选一次「跟随系统」即可。

## 双链规则

| 写法 | 结果 |
| --- | --- |
| `[[B]]` / `[[B\|别名]]` | 已生成为 `B.html`；在深度内会一起生成；超出深度且页面不存在则指向 `obsidian://open?...`；表格里的转义竖线同样支持 |
| `[[B#标题]]` | `B.html#标题`，锚点用与页面章节相同的 slug 规则 |
| `[[#标题]]` / `[[B#^块]]` | `[[#标题]]` 留在本页锚点；`[[B#^块]]` 落到包含该块的 H2 章节（没有 H2 则到页首）；`[[B#标题#^块]]` 按标题 |
| `![[B]]` | **不**展开正文，降级为带「（嵌入）」标记的链接 |
| `![[图片.png]]` / `![[图片.png\|300]]` | 复制到 `_assets/<hash>.png` 并变成 `![…](…)` |
| `<Figure src="./assets/图.png">` / `<img src=…>` / `![](./assets/图.png)` | 相对笔记目录解析，复制到 `_assets/<hash>.png` 并改写 `src`（`.mdx` 笔记与 Obsidian 阅读视图保持一致；远端、缺失文件、代码块内的示例不动） |
| `![[文档.pdf]]` | 复制并变成下载链接 |
| `[文字](B.md)` / `[文字](B.md#标题)` / `[文字](<带 空格.md>)` | 与双链同一套解析，指向页面或复制的附件 |
| `[文字][引用]` + `[引用]: B.md` / `[引用]: [[B]]` | 引用式定义同样走 vault 解析、深度跟随与附件复制 |
| `%%注释%%` | 删除；代码块和行内代码里的 `%%` 保留 |
| 代码块里的以上写法 | 原样保留 |
| `> [!note] 标题` 等 callout | 转成 `<Callout>`；`note/info` → `info`，`tip/success` → `success`，`warning/caution` → `warn`，`danger/error/failure` → `danger`；`> [!quote] 作者` → `<Quote author="作者">` |
| `$$…$$` | 转成 `<MathBlock>`，用 KaTeX 渲染；引用块 / callout 里的块级公式留在块内 |
| `$…$` | 转成 `<Math>`；`$5`、`$10.99` 这类金额和代码里的 `$x$` 不转；标题里的公式保留为纯文本 TeX，表格单元格里的公式仍会渲染 |
| `^块id` | 从页面正文隐藏（Obsidian 的块标识不进 HTML） |

深度 0–3：0 只转当前笔记，1 连同它链接到的笔记一起转（默认）。**深度只决定预生成多少**：写链接时如果目标页面已经在输出目录里，就直接链过去，哪怕超出深度；不存在才回退 `obsidian://`，所以不会出现死链。

## 页面与输出目录的一致性

每个页面都带两条元信息：`<meta name="dense-explain-source">`（出自哪篇笔记）和 `<meta name="dense-explain-hash">`（输入指纹），于是输出目录可以自证：

- **重复打开不重写**（默认开）：指纹 = 预处理后的正文（含最终链接）+ 会影响输出的设置（plain / 配色 / 明暗 / 风格 / 深度）+ runtime 版本。一致就跳过编译和写盘，直接打开——文件、mtime 都不动。正文改一个字、链接从 `obsidian://` 升级成页面、配色换一套，都会让指纹失效并重建。
- **附件不重复复制**：目标文件大小相同且不比源文件旧就跳过。
- **runtime 只在插件升级后重写**：靠 `runtime/<flavour>/.version` 标记，不是每次打开都写 1 MB。
- **生成后自动对齐**：只重建「还指着 `obsidian://`、而目标现在已有页面」的页面，一次最多 25 个、最多扫 300 个页面。
- **强制重建**：命令「强制重建当前笔记（忽略缓存）」，或关掉设置里的「跳过未变更的页面」。
- **清理输出目录**：列出对应笔记已经不存在（删除/改名/移出 vault）的页面，确认后删除；没有来源标记的旧页面只提示、不删。

## 开发

```bash
npm run build:runtime     # 预构建四份 runtime（改 src/ 后要重跑）
npm run build:obsidian    # 打插件 main.js
npm run build:plugin      # 两者一起
node scripts/install-plugin.mjs <vaultDir>   # 装到 <vault>/.obsidian/plugins/dense-explain
```

测试（不需要 Obsidian，`obsidian` 由 test 里的 stub 顶替；**先跑一次 `npm run build:runtime`**，测试会从 `packages/runtime/dist` 复制 runtime）：

```bash
node --import ./test/register.mjs --test test/    # 在 packages/obsidian 下
```

## 已知限制

- 只有桌面端：要 `child_process` 拉起 Chrome。
- 默认通过 `127.0.0.1` 只读静态服务打开页面（兼容 Gemini 侧栏读取页面上下文）；仍可在设置里切回 `file://`。插件只在加载期间维持该服务，不会暴露到局域网。
- 笔记正文嵌入（transclusion）不做；章节结构会冲突。
- `==高亮==`、`#tag` 仍按原文保真输出，不做组件化；callout 的折叠标记 `[!tip]-`/`[!tip]+` 不保留，按展开的 `<Callout>` 渲染。
- 插件不执行 `.mdx` 的 `import` / `export` / JSX 表达式；含顶层 `import` / `export` 的 `.mdx` 在生成 Chrome 页面时回退为普通 Markdown 直转。Obsidian 阅读视图中的组件只做上述 Markdown 元素简化映射，不是完整 React 组件渲染；`.md` 内的原始 HTML 与 MDX 组件会被当作 HTML 剥除。需要完整自定义组件时用不含 ESM import 的 `.mdx` 的 Chrome 页面或 CLI；`.md` 内可用的替代是 GFM 脚注 `[^1]`（自检会对 `<Cite>` / `<References>` 给出提示）。

## 首次使用

第一次加载插件会弹一次自检：桌面环境、四份 runtime 是否就位、输出目录是否可写、Chrome 是否找到、当前笔记能不能编译（失败会指到具体行）。任何一项失败都带「怎么修」。之后可以在命令面板搜「Dense Explain: 运行环境自检」随时重跑。

## 和 Folder Bridge 一起用

笔记和附件放在 Folder Bridge 挂载的目录里没问题：

- 读取走 `vault.read` / `metadataCache`，挂载的笔记和普通笔记一样参与双链解析。
- 附件复制先试 `adapter.getFullPath()`（本地挂载会被映射回真实路径，直接 `fs.copyFile`）；拿不到或路径不存在时回退 `vault.readBinary`，所以 WebDAV / S3 / SFTP 这类没有本地路径的云挂载也能复制出来。
- 默认输出目录在 vault 根目录的 `.dense-explain/`；vault 挂载为只读或不想写进 vault 时，在设置里改成一个仓库外的可写目录即可；页面、附件、runtime 都在输出目录里，自包含。

