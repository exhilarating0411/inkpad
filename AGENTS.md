# NeatNotes 维护指南

本文对应 `v1.1.1`。产品名是 **NeatNotes**，源码仓库是 [exhilarating0411/inkpad](https://github.com/exhilarating0411/inkpad)。改品牌时注意保留 `inkpad:` 存储键前缀和数据库名，以便继续读取已有数据。

NeatNotes 是本地优先的个人笔记应用。Web/PWA、Windows Electron 和安卓 APK 共用一套 React 19 + TypeScript 编辑器，通过 Vite 构建。Yjs 管理可合并的笔记数据，React 状态和浏览器存储管理界面。项目没有自建应用服务器。

写笔记时，本机负责保存。用户可选用独立的 GitHub 私有仓库合并多台设备的修改。**发布软件和同步笔记是两条独立路径**，部署网站无需笔记令牌，编辑笔记也无需运行 Actions。

用户操作和快捷键见 [README](README.md)。接手修改时，先从下表定位功能，再按涉及的数据和平台查看后面的实现约束。

## 功能与修改入口

| 任务 | 当前行为和边界 | 优先阅读 |
| --- | --- | --- |
| 整理笔记 | 笔记本 → 分区 → 页面。页面含顶层最多三级，可折叠、拖动、升降级、跨区移动。移动带整棵子树。删除单页会提升其子页，删除分区或笔记本会连同其中的页面一起删除。没有回收站或结构撤销。 | [TopBar](src/components/TopBar.tsx)、[PageTree](src/components/PageTree.tsx)、[structure](src/store/structure.ts) |
| 手写和选择 | 缩放 10%～800%，支持笔、荧光笔、整笔擦除、套索/框选、拖移、缩放、复制和撤销。检测到笔后支持防误触。手指双击可切换橡皮。笔迹保存压力值，现有笔宽固定。 | [Canvas](src/canvas/Canvas.tsx)、[ink](src/canvas/ink.ts)、[geometry](src/canvas/geometry.ts)、[Toolbar](src/components/Toolbar.tsx) |
| 文本、表格和图片 | 文本框可改尺寸和颜色。默认表格为 3×3，可增删行列、改列宽、用 Tab 导航。画布把等列数的 TSV 识别为表格，范围为 2～200 行、2～30 列。格内是文本，无公式计算。图片支持文件、粘贴和拖放，大图可能缩小或重编码。 | [ElementViews](src/canvas/ElementViews.tsx)、[table](src/canvas/table.ts)、[clipboard](src/canvas/clipboard.ts)、[images](src/store/images.ts) |
| Markdown 文档 | 编辑、分栏、预览，支持 GFM、KaTeX、任务勾选和插图。下载的 `.md` 只含源码，`inkpad-img:` 引用依赖应用内图片库。手写页与文档是两种独立页型。 | [MarkdownPage](src/markdown/MarkdownPage.tsx)、[commands](src/markdown/commands.ts)、[render](src/markdown/render.ts) |
| 搜索 | 默认搜当前笔记本，可扩大至全部。按空白分词、忽略大小写、所有词均须命中。范围含标题、文本框、表格、Markdown 源码。空查询列出全局最近 8 页。没有手写或图片 OCR，也不搜日历备注。 | [PageTree 的 SearchPanel](src/components/PageTree.tsx)、[search](src/store/search.ts) |
| 日历 | 全部笔记本共用一个日历。按日标记、写备注、批量涂选、统计和单独导出。移除项目会清掉所选月起的标记，保留更早月份。改名和改色影响历史显示。没有定时提醒。 | [CalendarWidget](src/calendar/CalendarWidget.tsx)、[model](src/calendar/model.ts)、[views](src/calendar/views.tsx)、[print](src/calendar/print.tsx) |
| PDF | 页面连子页、分区或整本都可导出，书签跟随层级。手写页按内容生成一张可变尺寸页面，笔迹为矢量。文本框、表格和按 A4 分页的文档主体为图片。需要可选文字时可用单篇文档的 Print / PDF。没有 PDF 导入或批注页型。 | [ExportDialog](src/components/ExportDialog.tsx)、[plan](src/export/plan.ts)、[pdf](src/export/pdf.ts)、[text](src/export/text.ts) |
| 外观 | 浅色、深色、跟随设备。每张手写页可选八种纸色和四种底纹。纸张随页同步，主题和下次新建页的默认纸张留在设备。导出用浅色。 | [theme](src/theme.ts)、[paper](src/paper.ts)、[styles.css](src/styles.css) |

## 启动与数据流

```text
index.html → src/main.tsx → App.tsx
                              ├─ TopBar / PageTree / CalendarWidget → workspaceDoc
                              └─ Canvas 或 MarkdownPage → 每页一个 Y.Doc

workspaceDoc 和页面文档的更新 ──┬─ backend → IndexedDB 或 Electron 文件夹
                               └─ 本地修改标记 → sync → GitHub 笔记仓库
图片二进制 → backend.images → 单独的上传队列和按需下载
```

1. [main.tsx](src/main.tsx) 应用主题、请求浏览器持久存储并挂载 React。模块加载时，[backend.ts](src/store/backend.ts) 根据 `window.neatnotes` 选择存储实现，[workspace.ts](src/store/workspace.ts) 创建全局 Yjs 文档并开始读取本机数据。
2. `workspaceReady` 表示本机目录已读完。`structureReady` 还会执行 `prepare()`，将旧 folders 布局迁到 `settings.layout = 2`、修复孤立引用，并给全新工作区建第一页。这两个阶段均不保证远端内容已下载。缺失、跨区或循环的父引用由 `parentOf` 按顶层处理。
3. [App.tsx](src/App.tsx) 的 `resolve` 根据记住的 ID 和仍存在的目录选择页面。[useWorkspaceVersion](src/components/Menu.tsx) 监听目录变化。编辑器以页 ID 为 React key，切页会重挂载。Markdown 编辑器和 PDF 生成模块按需加载。
4. 编辑器通过 `openPage(id)` 复用内存中的页面。搜索、导出和部分同步路径用 `withStoredPage` 临时读取未打开的页，结束后释放。批量遍历时注意 `openPage` 会缓存页面，切页不会自动清空缓存。

### 数据应该放在哪里

| 所属位置 | 结构与用途 |
| --- | --- |
| `workspaceDoc` | `notebooks`、`sections`、`pages`、`settings` 和旧 `folders`。页面标题、类型、时间、纸张、排序及父子关系在 [PageMeta](src/store/types.ts) 中，正文另存。 |
| 同一个 `workspaceDoc` | `cal-items` 放项目，`cal-marks` 按日期和项目 ID 分键，`cal-notes` 按日期分键。日期使用本地日历日 `YYYY-MM-DD`，项目有效期含 `from` 月、不含 `until` 月。 |
| 页面 `page:<id>` | 手写页的 `elements` 是按元素 ID 索引的 Y.Map。表格行列和宽度在元素内，单元格文本另放 `cells`，键为 `tableId\|rowId\|colId`。Markdown 正文使用 `getText('markdown')`。 |
| 图片库 | 画布用 `imageId`，文档用 `inkpad-img:<id>`。两者都通过 `storeImage` 写入、`imageUrl` 读取。新设备首次查看图片可能要联网。 |
| 设备状态 | `localStorage` 记住工具、视口、当前页、折叠、主题、同步配置及待上传标记等。同步引擎还维护 `shadow:<docId>` 和 `syncMeta`。这些状态不属于笔记正文。 |

**合并粒度由数据结构决定。** Markdown 使用 Y.Text。不同元素、不同单元格可分别合并。页面元数据、文本框、表格结构是整条对象写回，同一格也只对应一个字符串。两台设备同时改同一键时，不能假定两份文字或两个字段都会留下。应用没有实时协作光标、成员管理或冲突选择界面。

### 从落笔追到保存

- `Canvas.tsx` 的 `onPointerDown/Move/Up` 管理手势。`toWorld` 将屏幕坐标还原到页面坐标。实时路径用预测点预览，抬笔后提交采样点。笔迹存 `x,y,pressure` 三元组、未平移的 `bbox` 和位移 `dx/dy`。
- 从 1.1.1 起，iPad 上的 `pen` 输入使用普通笔工具时写入 `uniform: true`，通过圆头、圆角的中心线描边，屏幕、剪贴板和 PDF 都按此标记渲染。鼠标、触摸、荧光笔和未带标记的旧笔迹仍填充 `perfect-freehand` 轮廓。不要根据查看笔记的设备切换画法。
- 画布的 `transact` 用 `stopCapturing()` 划分撤销步骤，再用 `LOCAL` 事务改 `elements` 和 `cells`。文本框和单元格输入走 `TYPING`，由输入控件负责文字撤销。Markdown 通过 CodeMirror 和 `y-codemirror.next` 绑定 Y.Text，有独立撤销管理器。
- Yjs 更新由持久化层保存。`openPage` 的监听器对本地修改调用 `touchPage` 和 `markDirty`，初始加载及 `REMOTE` 更新跳过这一步。`touchPage` 对更新时间做约 5 秒节流。搜索直接读已打开页，其他页按更新时间缓存，后台写入未打开页时应检查 `forgetPageText`。

## 本地存储与平台

**浏览器和 PWA** 使用 `y-indexeddb` 保存 `inkpad:<文档名>`，另用 `idb-keyval` 保存图片（`inkpad-images`）和同步记录（`inkpad-sync`）。[storage.ts](src/store/storage.ts) 会请求持久存储，浏览器可以拒绝。离线资源缓存和笔记数据库相互独立。换域名、端口或浏览器配置后，应先检查是否打开了另一个本地数据空间。

**Windows** 由 [main.cjs](electron/main.cjs) 加载 `app://neatnotes/index.html`，通过 [preload.cjs](electron/preload.cjs) 暴露 [DesktopApi](src/desktop/api.ts)。渲染进程调用 [folderBackend.ts](src/store/folderBackend.ts)，主进程校验相对路径、写临时文件后改名，监听外部新增文件。新增桌面能力时要对应检查这三处接口及调用方。

- 用户选择的笔记目录含 `v2/workspace/`、`v2/pages/<id>/` 和 `images/`。文档为一组 Yjs 二进制更新。停笔约 400 ms 写盘，连续修改最多约 2 秒触发一次写入，失败约 5 秒后重试。每份文档累计 40 个已知文件时尝试合并快照。关闭窗口前主进程最多等 5 秒刷新。
- 默认用户数据目录为 `%AppData%\NeatNotes`。其中 `device/sync` 和 `device/shadows` 保存本机同步进度，`settings.json` 记录文件夹和窗口状态，`secrets.json` 保存经 Electron `safeStorage` 加密的令牌。笔记文件本身没有应用层端到端加密。
- 换目录从 [SyncSettings](src/components/SyncSettings.tsx) 暂停同步开始。主进程按目标内容提供移动、合并或仅使用目标目录。仅切换会重置设备的同步记录和影子文档。若 GitHub 同步仍开启，远端笔记会再次合入。

**安卓 APK** 由 [MainActivity](android/MainActivity.java) 将安装包内的编辑器资源映射到固定的 `https://appassets.androidplatform.net/index.html`。WebView 使用应用自己的 IndexedDB 和 localStorage，与 Chrome/PWA 隔离。保留包名和来源才能读取旧笔记。卸载或清除数据会删除本机笔记。GitHub 同步沿用 Web 端逻辑和令牌存储，内容安全策略允许连接 GitHub API。

- [android.ts](src/android.ts) 只在安卓构建中监听消息端口和返回键。WebView 只向内置编辑器交付端口。PDF 和 Markdown 经系统文件选择器指定目的地，每次确认写入后再传下一块。插图使用系统图片选择器。
- 打包使用 JDK 21、Android SDK Platform 36 和 Build Tools 36.0.0。配置 `JAVA_HOME` 与 `ANDROID_HOME`，后者在本机默认指向 `%LOCALAPPDATA%\NeatNotesDev\sdk`。构建与签名见 [package.mjs](android/package.mjs)。首次创建全新应用签名时才运行 `npm run android:build` 和 `node android/package.mjs --init-key`。本机已生成密钥，后续运行 `npm run android:package`。
- 备份整个签名目录 `%LOCALAPPDATA%\NeatNotesDev\signing`（可用 `NEATNOTES_SIGNING_DIR` 指定目录），其中含私钥和密码，禁止提交、分发或输出内容。更新时沿用签名，提高 [Manifest](android/AndroidManifest.xml) 的 `versionCode`，显示版本来自 package.json。当前安卓包手动分发，不随 Windows 标签自动发布。

## GitHub 笔记同步

在同步设置填写已有仓库的所有者、仓库名、分支和令牌，界面预填 `inkpad-notes`、`main`。应使用独立私有仓库，令牌仅授予该仓库 Contents 读写权限。[GitHub.check](src/sync/github.ts) 没有强制检查仓库私有性，分支查询返回 404/409 时还会尝试创建 README。**连接会产生写入，勿用源码仓库试连。** Web 端令牌随 `inkpad:sync` 存在 localStorage，排错时避免分享完整配置。

按 [sync.ts](src/sync/sync.ts) 的 `syncNow → syncOnce → syncRoundInner` 排查。

1. **调度。** 本地编辑停止约 1.5 秒触发，前台每 5 秒轮询，联网或切换可见性也触发。重活会等待[书写空隙](src/store/activity.ts)。[budget.ts](src/sync/budget.ts) 管理请求预算，限流、离线和恢复大库都会延长等待。
2. **下载。** 读取分支 HEAD 和文件树，先合并工作区，再分批合并仍存在的页面，当前页优先。`REMOTE` 更新同时进入本地文档和代表已知远端状态的影子文档。`applied` 按路径记账，所以不要手改已上传的文件。
3. **上传。** 用影子文档的状态向量计算差异。小更新写成 `.b64`，大更新用 `.bin`，图片单独写入 `images/`。Git Data API 创建 tree 和 commit，非强制更新分支。遇到并发抢先提交会重新读取再试，每轮最多尝试 4 次。提交成功后才确认上传，`clearDirty(id, version)` 防止误清上传期间的新编辑。启动后的首次成功同步还会检查有无漏传文档。
4. **整理。** 远端单文档达到 30 个文件时尝试生成快照，尚未下载完整的页跳过合并。工作区文件全部应用后才清理已删页的远端文档。旧 `workspace/`、`pages/` 仍可读，新数据写到 `v2/`。

排查时区分三个现象。

- **目录到了，正文或图片没到。** `SyncState.left` 表示待下载页数。图片按需拉取，`usePending` 只统计待上传的工作区和页面，图片另看 `pendingImages()`。同步状态空闲不能证明每张图片均可离线读取。
- **克隆笔记仓库后缺页。** Windows 文件夹后端只读 `.bin`，GitHub 同步还会解码 `.b64`。直接把 Git 克隆目录选作 Windows 笔记目录可能漏数据。用应用同步恢复远端内容，或使用原 Windows 笔记目录的完整副本。
- **切换仓库可能漏传。** `connect` 会标记全部文档，但影子文档、已应用路径和图片队列没有按仓库及分支隔离。切换同步目标不能当作完整迁移。关闭同步保留两端数据，删除笔记则会同步删除。

## GitHub Actions 与版本发布

以下工作流都在**源码仓库**，使用 Node.js 22。当前没有针对拉取请求的独立测试工作流。

| 工作流 | 触发与结果 | 核对方式 |
| --- | --- | --- |
| [Deploy to GitHub Pages](.github/workflows/deploy.yml) | 推送到 `main` 或手动运行。Ubuntu 上跳过 Electron 二进制下载，执行 `npm ci`、`npm run build`，上传 `dist/` 并部署到 Pages。纯文档推送也会触发。 | 查看 [Actions](https://github.com/exhilarating0411/inkpad/actions) 和 [线上 version.json](https://exhilarating0411.github.io/inkpad/version.json) 的短提交号。 |
| [Release Windows app](.github/workflows/release-desktop.yml) | 推送 `v*` 标签。Windows 上检查标签严格等于 `v` 加 `package.json` 的版本，构建桌面资源和 NSIS 安装包。使用工作流的 `GITHUB_TOKEN` 及 `gh` 创建或更新 Release，上传并校验文件大小。 | [Releases](https://github.com/exhilarating0411/inkpad/releases) 应同时有 `NeatNotes-Setup-<版本>.exe`、同名 `.exe.blockmap` 和 `latest.yml`。 |

- Web 由 [vite.config.ts](vite.config.ts) 写入构建时间和 `GITHUB_SHA` 前七位，本地默认为 `dev`。[version.ts](src/version.ts) 对比线上版本并处理 PWA 更新。`base: './'` 适配 Pages 子路径。
- Windows 发布前同步更新 [package.json](package.json) 和锁文件，确认目标提交，再推送对应的新版本标签。只推 `main` 不会发布安装包。已打包应用通过 `electron-updater` 检查 Release，失败时查看用户数据目录下的 `logs/updater.log`。

## 修改与验证

| 准备修改 | 需要一起检查的地方 |
| --- | --- |
| 新画布元素或工具 | 从 `CanvasElement`、`Tool` 和工具栏开始。检查指针手势、快捷键、图层、命中、缩放、撤销、剪贴板和 PDF。含文字的元素还要接入搜索。旧客户端可能无法显示新类型。 |
| 表格或文字布局 | `ElementViews` 的 DOM/CSS、`geometry` 的边界、`export/text` 和 `canvas/table` 的测量需一致。复制或导出前用 `withCells` 补齐文本，粘贴用 `storeTable`，删除用 `deleteCells`。 |
| 新页型或目录操作 | 核对 `PageKind`、创建菜单、空状态、`App` 分派、搜索和导出。调整层级时检查 `MAX_DEPTH`、拖动、子树移动、旧数据迁移及书签顺序。 |
| Markdown 渲染 | 保留 `renderMarkdown` 的 DOMPurify 清洗。预览和 PDF 分别填充图片。编辑器聚焦时 Ctrl/⌘+K 是插入链接，其他位置是搜索。 |
| 存储或同步 | 同时考虑 IndexedDB、文件夹、旧版本读取和远端快照。保留事务来源、写入完成时机和并发编辑保护。桌面保存失败会在 `App` 里覆盖同步状态，先确认是否为本地文件夹错误。 |

### 本地命令

在仓库根目录运行。全新环境可用 `npm ci` 按锁文件安装依赖，Node 版本可与 Actions 对齐。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | Vite 开发服务器，默认端口 5173，脚本带 `--host`。 |
| `npm run typecheck` | 执行 `tsc -b`。范围见 [tsconfig.json](tsconfig.json)，不覆盖 Electron 的两个 CommonJS 文件。 |
| `node --experimental-strip-types --test tests/ink.test.mjs` | 运行[笔迹回归测试](tests/ink.test.mjs)，覆盖 iPad 识别、压力变化、短笔、转角、旧笔迹与 PDF 路径。 |
| `npm run build`、`npm run preview` | 类型检查、构建 Web 到 `dist/`，再预览生产版。验证 PWA 离线能力时使用生产构建。 |
| `npm run desktop:build`、`npm run desktop` | 前者生成不含 PWA 的 `dist-desktop/`，后者重新构建并启动 Electron。 |
| `npx vite --port 5199 --strictPort` | 保持运行，在另一终端执行 `npm run desktop:dev`。Electron 开发地址固定为 5199。 |
| `npm run desktop:package` | 在 `release/` 生成 Windows 安装包，参数为 `--publish never`，不会上传。 |
| `npm run android:build`、`npm run android:package` | 前者生成无 PWA 的 `dist-android/`，后者重新构建、签名并校验 `release/NeatNotes-版本号.apk`。 |

### 按改动选做回归

仓库没有配置 `npm test` 或独立 lint 脚本。类型检查和构建无法验证手势、存储恢复或跨设备行为。可按改动选择以下场景。

1. **目录与保存**　在临时工作区建三级页面，跨区移动父页后删父页。确认子页提升、刷新后顺序保留，搜索和 PDF 书签顺序符合预期。
2. **画布**　缩放后写两笔，撤销一次只去掉最后一笔。再测试整笔擦除、混合选区缩放、跨页粘贴、表格最后一格 Tab 加行，以及中文换行和 PDF 边界。
3. **文档与日历**　在分栏里插公式、任务和图片，预览勾选后检查源码、重开和打印。跨月标记后移除项目，核对历史、统计和日历 PDF。
4. **同步**　用独立测试数据模拟断网编辑、同表不同格并发、提交被抢先和中途关闭。确认恢复后两端内容一致，未上传标记正确。测试入口 `inkpad:test-api` 可指向模拟服务，配合假令牌使用。
5. **桌面**　可将 `NEATNOTES_USER_DATA` 和 `NEATNOTES_FOLDER` 分别指向两个独立的临时目录，隔离设备状态与笔记。验证关闭重开、外部文件到达和切换目录。修改主进程或预加载脚本后，另跑 `node --check electron/main.cjs` 和 `node --check electron/preload.cjs`。
6. **安卓**　在隔离模拟器上测试飞行模式首次打开、横竖屏切换、手写及插图后重开、键盘和返回键、保存 PDF 和 Markdown、打印返回，以及同签名覆盖安装后原有数据是否保留。
