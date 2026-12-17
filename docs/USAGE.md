# Dense Explain CLI 与开发指南

Dense Explain 的 CLI 直接编译单个 MDX 或 Markdown 文件，不需要初始化项目、复制模板或维护 Vite 配置。内容编写规范见 [`FRAMEWORK.md`](./FRAMEWORK.md)。

## 1. 快速开始

```bash
# 生成起稿
npx dense-explain create article.mdx

# 校验后再编译
npx dense-explain validate article.mdx
npx dense-explain article.mdx
```

把现成的 Markdown 直接转成网页（结构化直转）：

```bash
npx dense-explain notes.md
npx dense-explain notes.md --plain                        # 只保真排版，不做结构升级
npx dense-explain notes.md --emit-mdx notes.generated.mdx  # 同时留一份生成的 MDX
npx dense-explain validate notes.md                        # 校验生成的页面结构
```

MDX 文件里的 GFM Markdown 表格在编译时会自动包进 `<DataTable>` 并把所在 `<ScrollSection>` 设为 `wide`，单元格保留行内代码、粗体、链接等格式；已经是 `<DataTable>` / `<Compare>` / `<DecisionMatrix>` 的表格不会重复包装，`--plain` 时保持原生表格。

直转在内存里把 `.md` 包成 `scroll` 页面并走同一条校验/编译管线（`--emit-mdx` 可把生成的 MDX 落盘留底，单输入限定）。映射是确定性的形状升级，不达判据就回落正文：frontmatter 的 `title`/`summary` 与首个 H1 变成页眉，H2 变章节（纯文本表格所在章节会 `wide` 突破阅读柱），单元格为纯文本的表格升级为 `DataTable`、有序短列表变 `Flow`、任务列表变 `Checklist`、平行短列表变双列 `Definition` 卡片、引用块变 `Quote`、`> [!type]` Callout 变 `Callout`/`Quote`、`$…$` / `$$…$$` 公式变 `Math`/`MathBlock`（金额如 `$5` 与代码里的 `$x$` 不转）、代码围栏变 `CodeBlock`、mermaid 围栏变 `<Mermaid>`、独立图片段变 `Figure`；其余块保真进入 `ScrollProse`。指向同目录 `.md` 的链接会改写为 `.html`。注意边界：原始 HTML 标签一律剥除只留文字（自动链接保留，`<img>` 标签与 `<key>` 这类占位符会被删除，`--plain` 也不例外）、HTML 注释删除、围栏外花括号转义、Setext 标题不识别、脚注由 GFM/正文排版呈现；`--plain` 关闭所有结构/公式/Callout 升级。

默认输出是输入文件同目录下的同名 `.html`。`create`、`guide` 和编译输出都会覆盖已有文件；需要保留旧文件时先换一个输出路径。`create`、`guide` 和 `.md` 直转生成的 MDX 首行带一条来源注释（`{/* 由 Dense Explain 生成 · https://github.com/wurenrumian/dense-explain */}`）；编译出的 HTML 会在正文末尾显示一行生成署名，`<head>` 同时带 `generator` 元数据。

连续阅读文档：

```bash
npx dense-explain create article.mdx
npx dense-explain article.mdx -o dist/article.html
```

`guide` 只用于生成一份可编译的组件示例。它会把示例资源复制到输出目录旁的 `assets/`，已有同名文件会被覆盖。skill 已经自带示例，不需要为了学习组件重复生成：

```bash
npx dense-explain guide -o scroll-guide.mdx
```

## 2. 命令与参数

| 命令 / 参数 | 作用 |
| --- | --- |
| `create <file.mdx>` | 生成起稿骨架 |
| `guide` | 输出可编译的组件示例 |
| `validate <file.mdx\|file.md>` | 校验结构，不生成 HTML；`.md` 校验的是直转生成的页面 |
| `<file.mdx\|file.md>...` | 校验并编译一个或多个文件；`.md` 只出 `scroll` |
| `--plain` | `.md` 直转只保真排版，不做表格/列表等结构升级；`.mdx` 保留原生 GFM 表格 |
| `--emit-mdx <file>` | 单输入时把生成的 MDX 写到指定路径（`.mdx` 输入即原样复制） |
| `-o <path>` | 输出文件；多输入时是输出目录 |
| `--strict` | 把警告升级为错误 |
| `--json` | 机器可读输出；批量模式返回数组 |
| `--no-validate` | 跳过校验，允许生成已知有问题的页面 |
| `--inline-assets` | 内联全部本地图片 |
| `--link-assets` | 显式使用默认外链；不能与 `--inline-assets` 同用 |
| `--concurrency <N>` | 批量构建并发，默认 2，上限 4 |
| `--skin <id>` | 烘焙默认配色 |
| `--default-mode dark\|light\|system` | 烘焙默认明暗模式；`system`（未指定时的默认）跟随操作系统并在页面内自动切换，手动选择后以手动为准 |
| `--style <id>` | 烘焙默认组件风格 |
| `--force` | 兼容性空操作；输出本来就会覆盖 |
| `--version` | 打印 CLI 版本 |

校验示例：

```bash
npx dense-explain validate article.mdx
npx dense-explain validate article.mdx --json
npx dense-explain validate article.mdx --strict
npx dense-explain validate notes.md
```

### 存量 atlas 文件迁移

`atlas` 外壳与渲染层已在 5.0 移除。存量 atlas 文件校验会报 `ATLAS_REMOVED` 错误，迁移方法：把 `ExplainPage` 改为 `ScrollDocument` + `ScrollHeader`（title/summary 照搬），每个 `ConceptNode` 按文档顺序平铺为一个 `ScrollSection`（title 照搬、summary 并入正文首段或 `Insight`），删除 `ConceptGraph` 与 `Children`/`ConceptRef`/`Relation` 行，内层共享组件（`Definition`、`Flow`、`DataTable` 等）原样保留即可。

### 批量编译

```bash
npx dense-explain papers/a.mdx papers/b.mdx papers/c.mdx -o dist
npx dense-explain papers/*.mdx -o dist --concurrency 3
```

批量模式会先校验全部文件，再开始构建。任意一个文件有错误时不会构建；`--no-validate` 可跳过。并发编译会同时占用多份内存，建议并发不超过 3。

### 按需裁剪渲染器

- 没有 `<Math>` / `<MathBlock>` 时，KaTeX 模块及其字体不会进入产物，页面也不会加载 `math.{js,css}`。
- 没有 `<Mermaid>` 时，Pele 不会进入产物，页面也不会加载 `pele.js`。
- 不要添加占位组件来“启用”渲染器；正常编写真正需要的内容即可。

## 3. 图表、图片与离线行为

### Mermaid / Pele

`<Mermaid>` 接受标准 Mermaid 语法，由 [Pele](https://pele.run) 在页面内渲染并内联为 SVG。图表本身不需要 CDN；Pele 的布局和视觉风格与 Mermaid.js 不同，`themeVariables` 不生效，颜色由页面的 `--pele-*` CSS 变量控制。

```mdx
<Mermaid
  title="请求处理流程"
  chart={`flowchart LR
    A[客户端] --> B[路由]
    B --> C[控制器]
    C --> D[响应]`}
/>
```

一张图只表达一个局部问题。复杂主题拆成多张图，避免图本身成为噪音。

### 图片：默认外链

相对路径图片默认保持外链，HTML 更小，但必须把 `assets/` 放在输出 HTML 能找到的位置。`-o` 指向其他目录时，CLI 会提示相对路径可能失效。

```bash
# 默认外链
npx dense-explain paper.mdx

# 全部内联，适合单文件分发
npx dense-explain paper.mdx --inline-assets
```

单图可以覆盖全局设置，优先级为 **组件 `inline` prop > 全局开关 > 默认外链**：

```mdx
<Figure src="./arch.svg" alt="架构" caption="默认跟随全局" />
<Figure src="./huge.png" alt="大截图" inline={false} />
<Figure src="./logo.svg" alt="图标" inline={true} />
```

- 远程 `http(s)`、`data:` 和绝对路径不参与内联；远程图需要网络并会产生 `ASSET_REMOTE`。
- 内联单图超过 512KB 会产生 `ASSET_LARGE`。
- 找不到本地图片会产生 warning 和占位符，不阻断构建。
- 字体默认可能从 Google Fonts 加载；离线时回退到系统字体栈。

因此“单文件 HTML”不等于“所有外部资源都已内联”：JS/CSS 和图表已内联，字体与图片要按上述规则单独处理。

## 4. 外观系统

每个页面都提供读者可见的外观菜单：

- 配色：`aurora`、`ember`、`verdant`、`sakura`、`noir`。
- 明暗：跟随系统 / 亮色 / 暗色（工具栏太阳/月亮按钮仍是快速切换）。
- 组件风格：`manuscript`、`classic`、`shadcn`、`elastic`。

默认是 **aurora × manuscript × 跟随系统**（未指定 `--default-mode` 时），选择保存在 localStorage，手动切换后以手动档为准；想恢复自动跟随，在外观菜单里选一次「跟随系统」。需要不同的编译期默认值时：

```bash
npx dense-explain paper.mdx \
  --skin ember --default-mode dark --style classic
```

仓库自身构建也可以使用环境变量：

```bash
CONCEPT_ATLAS_SKIN=ember \
CONCEPT_ATLAS_DEFAULT_MODE=dark \
CONCEPT_ATLAS_STYLE=classic \
npm run build
```

默认外观在首屏渲染前写入，避免闪烁。内容 MDX 不设置外观。

## 5. 仓库开发

```bash
npm install
npm run dev          # 启动本地开发服务
npm test             # 核心/CLI 单元测试、渲染冒烟、文档与打包检查
npm run test:obsidian # Obsidian 插件单元测试（stub，无需启动 Obsidian）
npm run validate     # 校验 content/*.mdx
npm run lint
npm run format:check
npm run audit:css
npm run check:sync   # 检查 npm 包共享库是否与 src/ 同步
npm run sync         # 重新同步 npm 包共享库与参考指南
npm run build        # 校验并构建演示入口（dist/index.html，仅 scroll）
npm run verify       # 全量校验：build:runtime 后并行跑 test+test:obsidian+lint+format:check+check:sync+build+build:obsidian（--quick 跳过构建）
```

定向验证（改动面较小时）：测试按文件并行执行，单文件可用 `node --test test/<name>.test.mjs` 直接跑（如校验器改动跑 `test/validate-content.test.mjs`、转换器跑 `test/convert-markdown.test.mjs`），全量 `npm test` 留给提交前；全套检查可用 `npm run verify` 并行执行。CLI 直接复用 `packages/runtime` 预构建的模块化运行时（`core` + 按需 `math`/`pele`）与 `@mdx-js/mdx` 编译，单页构建只需几十毫秒，无需每次跑 Vite。

### Obsidian 插件（packages/obsidian）

Obsidian 插件与 CLI/skill 同仓库维护，共享根 `src/core/`、`src/model/`、`src/components/` 与 `packages/runtime` 预构建渲染器；用户与贡献者指南见 [`OBSIDIAN.md`](./OBSIDIAN.md)，完整插件参考见 [`packages/obsidian/README.md`](../packages/obsidian/README.md)。常用命令：

```bash
npm run build:runtime                              # 改根 src/ 后重建模块化 runtime（core / math / pele）
npm run build:obsidian                             # 只打包插件（runtime 已有）
npm run build:plugin                               # build:runtime + build:obsidian
node scripts/install-plugin.mjs <vaultDir>         # 复制到 <vault>/.obsidian/plugins/dense-explain
npm run test:obsidian                              # 跑 61 条插件测试
```

插件测试用 `packages/obsidian/test` 内的 Obsidian stub，不需要启动 Obsidian，且已并入根 `npm run verify` 与 CI。

### 局部预览与截图

发布包里的命令，任意目录可用：

```bash
npx dense-explain preview part.mdx --png --json              # 整页截图，写到 part.png
npx dense-explain preview part.mdx --png-section "关键机制"   # 只截该章节
npx dense-explain preview part.mdx --png-selector "#preview"  # 只截匹配元素
npx dense-explain preview part.mdx --png-output shots/hero.png  # 指定图片路径
npx dense-explain preview part.mdx --skin ember --default-mode light   # 烘焙外观
npx dense-explain preview diagram.mmd --png --json            # .mmd/.mermaid 自动包成单图页面
```

仓库内 `scripts/render-fixture.mjs` 是同一实现的别名，默认把 HTML 和 PNG 写到 `tmp/preview/`：

```bash
node scripts/render-fixture.mjs path/to/fragment.mdx --png
```

`npm run fixture -- <file>` 是不带 flag 时的等价快捷方式；PowerShell 下带 flag 会被 npm 自己吞掉，请直接用上面的 `node` 形式。旧检出若还没有 `npx dense-explain preview`，可用 `node scripts/render-fixture.mjs` 或 `node packages/dense-explain/bin/cli.mjs preview` 调用本地实现。

不是整页的片段会自动包进 `ScrollDocument + ScrollHeader`（片段里已有 `ScrollSection` 时不再多包一层；否则包成 `<ScrollSection id="preview">`），因此预览看到的是真实阅读柱、主题和字体下的最终效果，而不是隔离的组件沙箱。完整文档原样构建；`.md` 走 Markdown 直转；`.mmd` / `.mermaid` 把 Mermaid 源码包成 `<Mermaid>` 单图页面（标题取文件名，图表源码原样保留），`preview` 与 `--live` 都支持，方便只迭代一张图。默认内联本地图片（输出不在输入旁时相对路径会失效），`--link-assets` 可改回外链；`--keep` 保留临时包装文件，`--open` 直接在浏览器打开。带验证错误的片段默认不构建，`--no-validate` 可强制。预览与发布共用同一套共享编译管线和预构建 runtime；改完 `src/` 后先 `npm run sync`（改到组件或 runtime 源码时还要 `npm run build:runtime`）再看预览。

`--png` 默认截整页，高度自动贴合内容（不会保留 100vh 的空白）；`--png-section "<标题>"` 和 `--png-selector "<css>"` 只截指定范围，适合只关心一个组件或章节的 agent。PNG 默认与 HTML 同名并放在旁边，`--png-output <file>` 可以指定路径（隐含 `--png`）。截图调用本机已安装的 Chrome/Edge，不引入浏览器依赖（找不到时设 `CHROME_PATH` 或传 `--browser <path>`），并等待 React 挂载与首帧完成，字体则尽量等到就绪（等待上限 2.5s），避免直接截屏常见的空白页。`--png-wait`（默认 5000ms）是页面等待上限，`--png-width` / `--png-height` 控制视口，`--png-pad` 给范围截图留白（默认 16px，避免底部边框或阴影贴边被裁，传 `0` 关闭）。截图跟随系统深浅色，需要浅色时加 `--default-mode light`。截图需要 Node 22+（全局 WebSocket），其余命令仍是 Node 18+。JSON 结果会多出 `png`、`pngBytes`、`pngMs`；章节不存在时会列出可用章节标题。

真实构建冒烟测试默认跳过以保持 `npm test` 快速；设置 `FIXTURE_BUILD=1`（CI 的 `CI=true` 也会启用）后运行。

### 常驻预览（`preview --live`）

`preview --live` 启动一个轻量本地 HTTP 预览服务：直接托管预构建模块化 runtime 并按请求实时编译 MDX（几十毫秒级启动与渲染，不依赖 Vite），同时通过 `/events` SSE 监听文件改动自动刷新浏览器页面。第一条命令自动启动后台服务，之后复用，不需要记端口或直接调用 HTTP。

```bash
# 迭代：第一条起服务，之后每次只重算这一篇
npx dense-explain preview part.mdx --live --json
# 只截某个章节
npx dense-explain preview part.mdx --live --png --png-section "关键机制"
# 查看 / 收尾
npx dense-explain serve --status
npx dense-explain serve --stop
```

- `--live` 返回预览 URL（`--json` 的 `url`）；加 `--png` 返回 PNG 路径（`png`），截图参数与普通 `preview` 相同；`--skin` / `--style` / `--default-mode` / `--plain` 也会随单次请求生效，无需重启服务。`--live` 不写单文件 HTML，因此不能与 `-o` 同用。
- `--root <dir>` 只是可选白名单；默认一台机器共享 `~/.dense-explain/server.json` 的同一个后台服务，任何本地 `.md/.mdx` 都能按绝对路径预览。临时片段与截图放在用户目录下的 `.dense-explain/`，带相对图片的真实文档从原文件位置提供。
- 服务只绑 `127.0.0.1`，无 token；后台进程带 `windowsHide`，不占终端、不弹控制台。不要暴露到局域网。
- **多 agent 共用**：不同文档按路径自动隔离 session；多 agent 并行时单个 worker 不要执行 `serve --stop`（它会关闭全机共享的实例），由协调者统一收尾或等后台服务按默认 10 分钟空闲自退；`--png` 每次新起 Chrome，集中截图建议错峰。
- 渲染器按文档自动取舍：纯文本页只加载 `core.{js,css}`，出现 `<Math>`/`<MathBlock>` 时按需加载 `math.{js,css}`，出现 `<Mermaid>` 时按需加载 `pele.js`，无需重启服务。`--features` 作为兼容选项保留。
- 后台服务默认在**无在线预览标签页**且空闲 10 分钟后自退（有浏览器页面通过 SSE 连接时不计时，避免长读断连）；改上限用 `serve --idle 30s|10m|0`，立即关闭用 `serve --stop`，查看状态用 `serve --status`。端口由系统分配，避免固定端口落在系统保留段。
- 服务用于迭代与验图；交付仍走不带 `--live` 的 `preview` / `build` 单文件产物（同一组件、CSS、主题；服务不内联字体/图片、不压缩）。

`serve` 的其它参数（`preview --live` 不接收）：`--port 0|N`（默认 0）、`--root <dir>`（可选白名单）、`--open <file>`（启动时的初始文档）、`--features auto|text|full`、`--idle 30s|10m|0`、`--detach`（后台启动，`--live` 自动使用）；`--status` / `--stop` 管理共享实例。

服务测试默认跳过；`FIXTURE_BUILD=1`（CI 的 `CI=true` 也会启用）时运行。

构建产物：

- `dist/index.html`：Scroll 连续阅读示例，覆盖主要作者组件（`ScrollToc` 为内部组件，`Image` 是 `Figure` 别名，不单独演示）。

该文件内联 JS/CSS，可直接分发；仓库 demo 构建会强制内联示例图片，字体仍遵循上一节的远程加载与离线回退规则。

## 6. 内容入口与源码结构

```text
content/scroll-guide.mdx      # Scroll 连续阅读示例
content/compile-runtime.mdx   # 长文编译与运行示例（scroll）
content/md-direct-demo.md     # Markdown 直转演示源文件
src/main.jsx                  # Scroll 演示入口
src/app/                      # 外观状态与载体壳（use-appearance、ScrollApp）
src/build/                    # 构建辅助插件（optional-features、katex-woff2）
src/components/mdx/           # MDX 组件实现（layout、prose、code、data、chart、media、zoom）
src/core/                     # CLI 与 Obsidian 共享核心（compile、runtime-manifest、page-shell、assets、math、callouts、code-mask、browser）
src/model/                    # 校验、引用、图编号、关系类型、皮肤、remark-data-tables 与 Markdown 转换
src/styles/                   # 基础样式、皮肤、组件风格与动效
packages/dense-explain/       # 发布到 npm 的 CLI 包（bin 与 serve 子模块、同步的 lib/{core,model}、references 及 prepack 生成的 runtime/packaged-skill）
packages/obsidian/            # Obsidian 插件源码（src/render、build、vault、open、mdx）、样式、测试与 README
packages/runtime/             # 预构建的模块化 scroll 运行时（core.{js,css} + math.{js,css} + pele.js）
scripts/sync-template.mjs     # 将 src/{core,model} 同步到 npm 包 lib/；同步指南与 prepack 产物
scripts/render-fixture.mjs    # 把片段/整页编译为 tmp/preview/ 下的局部预览
scripts/install-plugin.mjs    # 将 packages/obsidian/dist 安装到 vault
test/                         # CLI、共享核心、内容校验、文档一致性与发布包测试
```

`src/` 是运行时与编译核心的唯一真相源。CLI 与 Obsidian 插件共用同一套 `src/core/` + `src/model/` 编译管线以及 `packages/runtime` 预构建的模块化渲染器，详细插件结构见 [`OBSIDIAN.md`](./OBSIDIAN.md)。

## 7. Skill 文档与生成物

Skill 入口是 [`skills/dense-explain/SKILL.md`](../skills/dense-explain/SKILL.md)，按任务拆分：

- [`references/components.md`](../skills/dense-explain/references/components.md)：组件 API、默认值、数组形状与陷阱。
- [`references/authoring.md`](../skills/dense-explain/references/authoring.md)：文档转换、溯源、密度与停止条件。
- [`references/cli.md`](../skills/dense-explain/references/cli.md)：命令、flag、外观、资源与版本不一致处理。
- [`references/diagnostics.md`](../skills/dense-explain/references/diagnostics.md)：诊断分类与修复动作。

`components.md` / `diagnostics.md` 是手写作者文档，但必须与实现同步。`test/skill-docs.test.mjs` 会核对完整 prop API、数组契约和诊断分类；`test/package-skill.test.mjs` 检查发布包是否包含完整 skill。

生成关系：

- `src/core/`、`src/model/` → `packages/dense-explain/lib/{core,model}/`。
- `content/` → `packages/dense-explain/references/`，同时生成 skill 内的指南和示例资源。
- `packages/runtime/dist/` → `packages/dense-explain/runtime/`，`skills/` → `packages/dense-explain/packaged-skill/`，两者仅在 `prepack` 时生成，被 `.gitignore` 忽略。

提交前运行 `npm run check:sync`（或 `npm run verify`）；发布前运行 `npm pack --dry-run` 核对 tarball。

## 8. 新增组件

1. 在 `src/components/mdx/` 下对应模块实现组件，并在 `src/components/MDXComponents.jsx` 导出（这个 barrel 同时是运行时组件注册表）。
2. 把组件名加入 `src/model/validate-content.js` 的 `KNOWN_COMPONENTS`。
3. 如果是数组 prop，加入 `ARRAY_PROPS`。
4. 更新 `skills/dense-explain/references/components.md`；如需在 Obsidian 阅读视图映射，更新 `packages/obsidian/src/mdx/renderers.js`（未知组件会降级保留文本）。
5. 运行 `npm run sync`、`npm run verify`（至少跑 `test/component-registry.test.mjs` 与 `test/skill-docs.test.mjs`）。
