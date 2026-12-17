# Obsidian 插件指南

Dense Explain 提供两种使用方式：命令行/npm 包 `dense-explain` 负责把 MDX/Markdown 文件编译成 HTML；**Obsidian 插件**把同一条转换与预构建渲染管线放进 vault，让你从正在浏览或编辑的笔记一键生成页面并在 Chrome 打开，方便浏览器侧栏（例如 Gemini）读取当前上下文。

插件源码位于仓库 [`packages/obsidian/`](../packages/obsidian/README.md)，是项目正式组成部分，随仓库一起开发、测试与构建，不作为独立 npm 包发布。更细的运行时体积、缓存规则和完整双链表见 [`packages/obsidian/README.md`](../packages/obsidian/README.md)。

## 快速开始

在仓库根目录执行：

```bash
npm install
npm run build:plugin                              # 预构建 runtime + 打包插件
node scripts/install-plugin.mjs <vaultDir>        # 安装到 <vault>/.obsidian/plugins/dense-explain
```

只改插件源码、runtime 已构建过时可用 `npm run build:obsidian`。安装后重启或重载 Obsidian，在第三方插件里启用 **Dense Explain**。重装不会覆盖已有的 `data.json` 设置。

需要桌面版 Obsidian（插件通过 `child_process` 拉起外部浏览器）。构建依赖仓库的 Node 工具链；插件运行在 Obsidian 内，不需要用户另装 CLI。

## 怎么用

入口：

- 笔记右上角的 `file-code` 按钮（与阅读/编辑切换按钮并列；`.mdx` 自定义视图同样带该按钮，并另有一个「阅读 / 源码」切换按钮）。
- 左侧 ribbon、命令面板（`Dense Explain:` 开头的命令）。
- 文件列表 / 标签页右键（`Dense Explain：在浏览器打开`）与编辑器右键。

默认行为：

- 读取当前 `.md` 或 `.mdx` 笔记，按设置深度跟随双链（0–3，默认 1）。
- 生成扁平、自包含的页面到 `<vault>/.dense-explain/`（可在设置改为相对仓库路径、`~/...` 或绝对路径），并维护 `index.html` 目录页。
- 在 `127.0.0.1` 启动只读静态服务，把页面 URL 交给浏览器打开；默认自动查找 **Chrome**，可在设置「打开 HTML 的浏览器」改为系统默认浏览器或自定义可执行文件。
- Chrome 内的 AI 侧栏（Gemini）可以把页面当普通网页读取；Obsidian 自身不内嵌生成页，避免占用标签页。关闭设置「通过本地服务打开」可改回 `file://`。
- 其他命令：运行环境自检、强制重建当前笔记（忽略缓存）、对齐输出目录链接、清理孤儿页面、打开输出目录；设置里还支持生成后自动打开、跳过未变更页面、导出单文件 HTML 与打包导出（zip）。

## `.md` 与 `.mdx`

### `.md` 笔记

`.md` 走 Obsidian 方言改写与 Markdown 结构直转：双链/附件、引用定义、表格内转义竖线、标题与块引用、`%%注释%%`、callout、`$…$` 与 `$$…$$` 公式都会处理。原始 HTML 与 MDX 组件在 `.md` 中会被当作 HTML 剥除；需要 `<Cite>` / `<References>` 这类文献组件时使用 `.mdx`（Chrome 页面）或 CLI。

### `.mdx` 笔记

`.mdx` 由插件自己的自定义视图 `dense-explain-mdx` 打开（不是 Obsidian 原生 Markdown 视图），编辑器右上角头部有一个切换按钮（类似 Obsidian 原生笔记的阅读/编辑按钮）：阅读模式下显示 `code` 图标（悬停提示「源码」），点击进入源码；源码模式下显示 `book-open` 图标（提示「阅读」），点击回到阅读：

- **阅读（默认）**：用 Obsidian 的 Markdown 渲染器显示去掉组件标签的简化内容，容易与 Markdown 互换的形状映射为对应元素：`ScrollHeader`/`ScrollSection` → 标题；`Callout`/`Insight`/`Details` → callout；`Quote` → 引用块；`Math`/`MathBlock` → LaTeX；`Mermaid` → mermaid 代码块；`CodeBlock`/`CodeTabs`/`CodeDiff` 等 → 代码围栏；`Figure` → 图片；`DataTable`/`Compare`/`Chart` 等 → 表格；`Checklist` → 任务列表。未知或复杂组件去标签但保留标题和文本内容；不执行 JSX/JS/ESM。
- **源码**：显示并可直接编辑原始 `.mdx` 文件，保存行为同普通文本文件。

Obsidian 阅读视图只是简化阅读，不是完整 React 组件渲染。点右上角 Dense Explain 按钮生成 Chrome 页面时：

- 普通 `.mdx` 会按真实 MDX 直接编译，**完整保留 Dense Explain 组件**（`ScrollDocument`、`Callout`、`Mermaid`、`DataTable` 等）。
- `.mdx` 里的 GFM Markdown 表格会自动包进 `<DataTable>`，与 `.md` 直转和手写的表格共用同一套外观，并把所在 `<ScrollSection>` 设为 `wide`（已有 `wide` 设置不覆盖）；单元格里的行内代码、粗体、链接等格式原样保留。已经是 `<DataTable>` / `<Compare>` / `<DecisionMatrix>` 的表格不会重复包装。
- `.mdx` 里的本地图片（`<Figure src="./assets/图.png">`、`<img src=…>`、`![](…/图.png)`）会像 Obsidian 阅读视图一样相对笔记所在目录解析，复制进共享的 `_assets/<hash>.png` 后改写 `src`；远端 URL、找不到的文件与代码块里的示例保持原样。
- 含顶层 `import` / `export` 的 `.mdx` 会回退为普通 Markdown 直转（不加载外部模块）。
- 页面模板版本变更（例如当前 `PAGE_TEMPLATE_VERSION = 5`）会让旧的 `.mdx` 缓存页面自动重建。

## 输出与缓存

```text
<输出目录>/
├── index.html                    # 目录页
├── 我的笔记.html
├── _assets/<hash>.png            # 内容寻址共享附件
└── runtime/{lite,mermaid,math,full}/
```

每个页面带 `dense-explain-source` 与指纹元信息：输入与设置未变时跳过编译/写盘；链接从 `obsidian://` 升级为页面、附件或配色改变时自动失效；runtime 按内容指纹增量更新。支持「导出单文件 HTML」（仅入口页内联 runtime/图片）与 zip 打包（入口页 + 跟随页 + 附件 + runtime）。

## 仓库开发与验证

```bash
npm run build:runtime     # 构建 packages/runtime/dist 四份 flavour（改根 src/ 后需重跑）
npm run build:obsidian    # 仅打包插件到 packages/obsidian/dist
npm run build:plugin      # 两者一起
node scripts/install-plugin.mjs <vaultDir>
```

插件测试不需要启动 Obsidian，使用 `packages/obsidian/test` 内的 Obsidian stub：

```bash
node --import ./packages/obsidian/test/register.mjs --test "packages/obsidian/test/*.test.mjs"
npx eslint packages/obsidian/src packages/obsidian/test
```

当前测试覆盖命令/菜单/头部按钮注册、Obsidian 方言与双链、公式/callout、输出目录迁移、本地只读服务、页面导出、自检、`.mdx` 阅读映射与自定义视图、Chrome 完整 MDX 编译、`.mdx` 图片附件与表格组件升级等（61 条）。

## 已知限制

- 仅桌面端；依赖外部浏览器打开页面，不提供 Obsidian 内嵌 HTML 页面视图。
- `.md` 内原始 HTML 与 MDX 组件会被剥除；`.mdx` 的 ESM `import` / `export` 不执行，含顶层模块语句时 Chrome 页面回退普通 Markdown 直转。
- `.mdx` 的 Obsidian 阅读模式只是 Markdown 级简化映射，不运行 React 组件；完整组件效果以 Chrome 页面或 CLI 为准。
- 笔记正文嵌入（transclusion）不做；`==高亮==`、`#tag` 保持原文，不组件化。
- 默认使用本地 `127.0.0.1` 只读静态服务；只读挂载的 vault 需在设置里指定仓库外可写输出目录。
