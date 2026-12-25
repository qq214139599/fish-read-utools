# 摸鱼阅读 · 复刻版（uTools 插件）

按公开教程复刻的 uTools 插件练习项目：**书架嵌在 uTools 主窗口内 + 本地 TXT / EPUB / MOBI 书籍 + 独立悬浮阅读器窗口 + 老板键快速隐藏 + 全局关键字控制**。

> 说明：本项目依据作者公开的使用教程（<https://luoxx.top/archives/secret-reader-guide>）与公开的关键字约定**独立实现**，不包含原版代码或资源；原版为闭源插件，相关权利归原作者所有。
> 窗口形态参考了开源项目 [utools-electronic-wooden-fish](https://github.com/qq214139599/utools-electronic-wooden-fish) 的做法：**触发关键词后插件界面直接嵌在 uTools 主窗口里，点击「打开」后才用 `utools.createBrowserWindow` 创建悬浮窗口**。

**v3.0.0 架构**：
- 触发 `read` / `xs` / `阅读` / `摸鱼阅读` → 书架直接显示在 **uTools 主窗口**里（`index.html` 就是插件主界面，`pluginSetting.height: 620`）；
- 点击书籍封面 → 在页面脚本中调用 `utools.createBrowserWindow('reader.html', …)` 打开**独立的悬浮阅读器窗口**（透明、无边框、置顶、可拖动、可缩放、可缩成小图标/隐藏）；
- 阅读器窗口关闭（ESC / 关键字 `close-fish-book` / 按钮）后回到 uTools 主窗口里的书架。

---

## 1. 三种体验方式

### 方式 A：浏览器预览（无需 uTools，最快）

```bash
cd moyu-reader
python3 -m http.server 8765 --bind 127.0.0.1   # 或 npm run serve
# 浏览器打开 http://127.0.0.1:8765/index.html
```

- 内置两本示例书；书架直接显示在页面里，点击封面后阅读器以**悬浮卡片**形式叠在页面上（模拟 uTools 里的独立阅读窗口），可拖边缘缩放、缩成小图标、透明隐藏。
- 预览模式由 `js/mock/mock-bridge.js` 适配：数据存 `localStorage + IndexedDB`，**仅支持导入 TXT**；真实系统窗口与全局快捷键需在 uTools 中体验。

### 方式 B：uTools 开发者工具加载（推荐，完整功能）

1. 打开 uTools（本机已安装 8.0.2 与「uTools 开发者工具」）；
2. 搜索并打开 `uTools 开发者工具` → 新建 / 打开工程 → 选择本目录的 `plugin.json`；
3. 点击「安装（开发模式）」，随后在 uTools 搜索 `read` / `xs` / `阅读` / `摸鱼阅读` 即可在 uTools 主窗口中看到书架；
4. 老板键：在 uTools「设置 → 快捷方式」中新增全局快捷键，目标填 `关键字`（见下表）。

### 方式 C：安装打包好的 `.upx`

```bash
npm run pack     # 生成 dist/moyu-reader-replica-3.3.0.upx 与 .zip
```

把 `dist/moyu-reader-replica-3.3.0.upx` 拖入 uTools 搜索框（或右键 → 安装插件应用）即可。`.upx` 是 gzip 压缩的 Electron asar（已用第三方库回读校验通过）；uTools 8 推荐的 `.upxs` 需要官方开发者工具加密签名，脚本无法生成，若你的版本拒绝安装 `.upx` 请用方式 B。

---

## 2. 功能对照

| 模块 | 原版（教程描述） | 复刻版 |
| --- | --- | --- |
| 入口形态 | 关键词触发后书架嵌在 uTools 窗口；阅读器是独立窗口 | ✅ 书架嵌在 uTools 主窗口（`index.html` + `pluginSetting.height: 620`）；点击封面才创建独立悬浮阅读器窗口 `reader.html` |
| 导入本地书籍 | txt / epub / mobi，拖入或选择 | ✅ TXT（UTF-8 / GBK / UTF-16 自动识别）、EPUB（container→OPF→spine，含封面）、MOBI（无 DRM，PalmDOC 解压）；拖入 uTools 的文件通过 files 指令直接导入 |
| 书架 | 封面网格、格式角标、搜索、分类标签、排序、编辑删除、添加卡片 | ✅ 网格 / 列表视图（**会记住选择** `shelfView`）、格式角标、进度角标、书名/作者搜索、分类标签、排序、编辑删除、示例书籍 |
| 书籍右键菜单 | 搜索跳转、章节跳转、修改本地路径、设置封面、删除等 | ✅ 搜索跳转、章节列表（**每页 100 章** + 章节筛选）、修改本地路径、设置分类、设置封面、删除书籍 |
| 阅读器窗口 | 独立悬浮窗、按页展示 | ✅ 独立悬浮窗（透明、无边框/系统阴影、置顶、`skipTaskbar`、`acceptFirstMouse`）；按页展示、右下角进度、章节名、背景/文字色（6 套主题 + 自定义）、**背景透明度 0%–100%（0% 不透明，100% 背景全透明只剩文字；文字始终不透明）**、字体/字号/行高、**段间距（0–60px，默认 8px；原文空行只作段落分隔、不再单独占一行，0 为段落紧贴；段落块渲染，分页测量同步）**、**背景色/文字色支持屏幕取色（取色器）**、每页字数上限、窗口宽高、实时预览 |
| 翻页 | 快捷键、鼠标、滚轮、自动翻页、全局快捷键 | ✅ 阅读器内快捷键（上一页/下一页/上一章/下一章/**退出阅读**，均可自定义）、鼠标左右键、滚轮（方向可换、延迟可调）、自动翻页、8 个全局关键字；`ESC` 与自定义「退出阅读」键都会立即关闭阅读器窗口 |
| 老板键 / 快速隐藏 | 6 种鼠标移出隐藏方式 + 全局关键字隐藏/显示/关闭 | ✅ 6 种模式：真隐藏（移回显示）、只留右下角百分比、缩成小图标（移回显示 / 双击图标恢复）、完全隐藏（双击窗口区域恢复）；**缩小/恢复无动画、立即生效；**小图标尺寸可调（图标大小 32–128px）并支持上传自定义图标（自动压缩到 128px 内，可恢复默认）**；鼠标位置由**阅读器窗口 preload** 每 80ms 轮询（`backgroundThrottling:false`，不被节流），与「窗口移动」共存 |
| 窗口移动 | 设置项 / `toggle-window-move` | ✅ **v3.2.0 改用手动拖动**：按住阅读器窗口中间区域拖动，页面按屏幕坐标增量（`movementX/Y` / `screenX/Y`）经 `reader-preload → 主界面 reader-window.js` 调用 `win.setBounds` 移动窗口（不再依赖在 uTools 自定义窗口里不生效的 `-webkit-app-region: drag`，并修复了样式优先级导致拖动层/小图标一直不显示的问题）；鼠标/滚轮翻页与拖动层互斥，快速隐藏与缩放不受影响 |
| 窗口大小 | 拖边缘调整；或设置宽高 | ✅ 阅读器窗口四周/四角 **8 个方向把手**拖动缩放（窗口移动开启时也可用）；设置里改宽高立即生效；约每 10 秒及关闭时保存位置尺寸 |
| 弹窗关闭 | 无右上角 ×，ESC 或点遮罩关闭 | ✅ 所有弹窗一致 |
| 在线书源 | 原版付费功能 | ⚠️ 未复刻爬虫书源，仅实现「TXT 直链下载导入」 |
| 简繁转换 / 书源管理 / 批量管理 / 云同步 | 有 | ❌ 未复刻 |

---

## 3. 使用说明

- **打开书架**：uTools 搜索 `read` / `xs` / `阅读` / `摸鱼阅读`，书架显示在 uTools 主窗口内；也可把 `.txt/.epub/.mobi` 文件拖入 uTools 搜索框，命中「添加书籍」直接导入。
- **开始阅读**：左键点封面 → 打开独立的悬浮阅读器窗口；同一本书会从上次进度继续。
- **关闭阅读器**：在阅读器窗口按 `ESC`、使用关键字 `close-fish-book`，或（书架界面可见时）点「关闭阅读器」；关键字 `toggle-show-fish-book` 隐藏 / 显示阅读器窗口。
- **右键封面**：搜索跳转 / 章节列表 / 修改本地路径 / 设置分类 / 设置封面 / 删除书籍。
- **视图偏好**：书架右下角第一个按钮切换网格 / 列表，写入设置（`shelfView`），下次打开保持。
- **翻页**：默认 `←` 上一页、`→` 下一页、`Shift+←/→` 切换章节；左键下一页、右键上一页；滚轮上下翻页（可在设置里关闭或反转）。**按页展示，窗口小就字少，先看右下角百分比。**
- **退出阅读快捷键**：`设置 → 阅读器功能 → 退出阅读` 可录入一个按键（默认 `Escape`），阅读器窗口激活时按下立即关闭阅读窗口；`ESC` 始终可用。
- **段间距**：`设置 → 阅读器外观 → 段间距`（0–60px，默认 8px）。原文中的空行只作为段落分隔、不再单独占一行，段落之间的留白由段间距控制；设 0 时段落紧贴（只有行高）。
- **屏幕取色**：背景颜色 / 文字颜色右侧的吸管按钮可调用系统取色器（EyeDropper API），直接到其它应用里点选取色；若当前环境不支持 EyeDropper，则退回 uTools 截屏框选（取选区中心颜色）。
- **设置**：书架右上角齿轮或右下角调色盘图标；修改后点「保存」生效；`ESC` 或点遮罩关闭。保存后立即同步到已打开的阅读器窗口（外观、透明度、快速隐藏、窗口移动等）。
- **老板键**：`设置 → 阅读器功能 → 快速隐藏` 选择鼠标移出后的行为；或使用全局关键字。`设置 → 阅读器外观 → 背景透明度` 0%–100%（0% 完全不透明，100% 背景完全透明只剩文字）。
- **双击恢复**：选择「缩小为小图标，双击小图标重新显示」或「完全隐藏，双击窗口区域重新显示」时，把鼠标移到小图标 / 原窗口区域双击恢复（移入不会误触发）。
- **小图标外观**：`设置 → 阅读器功能` 里可调「图标大小」（32–128px，缩成小图标时窗口与图标等比缩放）并「上传图片」换自己的图标（建议透明底 PNG，自动压缩到 128px 以内；随时可「恢复默认」换回小鱼图标）。
- **调整窗口大小**：阅读器窗口四周/四角 8 个方向把手按住拖动；或在设置里填窗口宽高。

### 全局快捷键关键字（与原版一致）

| 关键字 | 含义 |
| --- | --- |
| `secret-reader-prev-page` | 阅读器翻页 - 上一页 |
| `secret-reader-next-page` | 阅读器翻页 - 下一页 |
| `secret-reader-prev-chapter` | 切换章节 - 上一章 |
| `secret-reader-next-chapter` | 切换章节 - 下一章 |
| `close-fish-book` | 关闭阅读器窗口 |
| `toggle-show-fish-book` | 隐藏 / 显示阅读器窗口 |
| `toggle-auto-page` | 开始 / 停止自动翻页（需先在设置里填自动翻页秒数） |
| `toggle-window-move` | 切换「窗口移动」开关状态 |

> 全局快捷键由 uTools 触发：会先弹出主输入框并自动执行关键字，可能看到输入框闪一下，这是 uTools 机制。控制关键字配置了 `mainHide: true`，不会弹出主窗口。

### 常见坑

1. **开启「窗口移动」后**：鼠标翻页、滚轮翻页会被拖动层拦截而失效，需要关闭「窗口移动」；快速隐藏和边缘缩放不受影响。
2. **快速隐藏只作用于阅读器窗口**；书架在 uTools 主窗口里，鼠标移出不会隐藏。
3. **快捷键不生效**：阅读器内部快捷键只在阅读器窗口激活时有效；全局关键字请在 uTools 快捷方式里绑定。
4. 导入只会复制正文到插件数据目录，**不会修改或删除你的原始书籍文件**。

---

## 4. 目录结构

```
moyu-reader/
├── plugin.json              # uTools 插件清单：main=index.html（嵌入主窗口）、height:620、功能指令/关键字
├── index.html               # 插件主界面 = 书架（直接显示在 uTools 主窗口里）；含仅预览用的阅读卡片容器
├── preload.js               # 主窗口 preload：window.services（书库/导入/设置）+ 转发阅读器窗口发来的请求/进度/设置
├── reader.html              # 独立悬浮阅读器窗口页面（透明窗口，含 8 个缩放把手）
├── reader-preload.js        # 阅读器窗口 preload：window.services.reader（加载/进度/设置/窗口请求）+ 80ms 光标轮询
├── js/reader.js             # 阅读器核心模块 window.MoyuReader（分页展示、翻页、快速隐藏、拖拽缩放、进度）
├── js/reader-boot.js        # reader.html 启动胶水：解析 URL 参数、接入 preload 服务、关闭时请求主界面关窗
├── js/reader-window.js      # 主界面侧：utools.createBrowserWindow 创建并管理阅读器悬浮窗口（缩小/恢复/隐藏/缩放/关闭/位置保存）
├── js/bookshelf.js          # 书架界面逻辑：视图切换与偏好记忆、右键菜单、章节/搜索/设置/帮助弹窗、onPluginEnter 关键字处理
├── css/bookshelf.css        # 书架样式
├── css/reader.css           # 阅读器样式（rgba 背景、快速隐藏态、缩放把手、预览模式卡片）
├── js/shared/               # 浏览器/Node 通用模块
│   ├── defaults.js          # 默认设置、选项、主题、字体栈、hexToRgba
│   ├── chapters.js          # 分章识别、全文搜索
│   ├── keys.js              # 快捷键组合捕获/格式化
│   └── paginator.js         # 分页引擎
├── js/mock/                 # 浏览器预览适配
│   ├── mock-bridge.js       # 模拟 window.services + 悬浮卡片/缩小/透明隐藏/缩放
│   └── sample-books.js      # 两本原创示例书
├── lib/                     # Node 侧数据与解析
│   ├── debug-log.js         # 写入 <数据目录>/moyu-debug.log 的极简日志
│   ├── store.js             # library.json / 正文缓存 / 设置
│   ├── importer.js          # 文件/URL 导入、替换书源
│   ├── zip.js               # 零依赖 ZIP 读取（EPUB 用）
│   └── parsers/             # txt.js / epub.js / mobi.js / html.js
├── assets/                  # 图标（原创小鱼 logo）
├── samples/                 # 示例书籍 TXT
├── scripts/pack.js          # 生成 .upx（gzip+asar）与 .zip，零依赖
├── test/
│   ├── run-tests.js         # 解析器/分章/搜索/存储/设置 单元测试（16 项）
│   ├── preload-sim.js       # preload + 阅读器窗口管理 仿真（假 uTools + 双窗口 IPC）
│   ├── e2e-preview.js       # 浏览器预览 E2E（Playwright，可选）
│   └── fixtures/            # 测试用 EPUB / GBK / UTF-8 文件
└── dist/                    # 打包产物
```

## 5. 实现要点

### 窗口与消息流

```
uTools 主窗口（index.html = 书架，pluginSetting.height: 620，preload.js）
  ├─ 页面脚本（bookshelf.js / reader-window.js）持有阅读器窗口句柄：
  │    utools.createBrowserWindow('reader.html?bookId=…', {
  │      frame:false, transparent:true, hasShadow:false, roundedCorners:false,
  │      acceptFirstMouse:true, resizable:true, alwaysOnTop:true, skipTaskbar:true,
  │      webPreferences:{ preload:'reader-preload.js', backgroundThrottling:false } })
  ├─ 页面通过 utools.onPluginEnter 直接处理功能指令 / 全局关键字：
  │    控制关键字 → readerWin.webContents.send('reader:command', {cmd}) / hide / show / close
  ├─ preload.js：services（书库/导入/设置）；ipcRenderer 监听 reader-preload 的 sendToParent：
  │    reader:win（缩小/恢复/隐藏/显示/缩放/关闭请求）→ services 事件 'reader-win' → reader-window.js 操作窗口
  │    reader:progress → 'reader-progress'；reader:settings-changed → 'settings-changed'
  └─ 阅读器窗口位置尺寸：页面定时读取 getBounds()，每 10 秒及关闭时写入 settings.readerBounds

阅读器悬浮窗口（reader.html + reader-preload.js）
  ├─ window.services.reader：load / saveProgress / patchSettings / stealth / resize / resizeEnd / requestClose / onOpen / onCommand
  ├─ 80ms 光标轮询（快速隐藏）：utools.getCursorScreenPoint() vs window.screenX/screenY/outerWidth/outerHeight
  │     鼠标在窗口外持续 ≥ hideDelay → 下发 enter-stealth；缩小/隐藏后鼠标移回 → 下发 exit-stealth
  └─ 收到主界面 reader:open / reader:command（切书、跳转、翻页、设置更新）→ MoyuReader.handleCommand
```

- 阅读器窗口为透明窗口，页面用 `rgba(bgColor, 1 - bgTransparency)` 绘制背景，实现「只透明背景、文字不透明」；`hasShadow:false, roundedCorners:false` 去掉系统阴影/描边，圆角由 CSS 绘制。
- 快速隐藏的轮询放在阅读器窗口自己的 preload 并关闭后台节流（`backgroundThrottling:false`），解决早期把轮询放在隐藏的 uTools 主窗口里被 Electron 节流导致「鼠标移出后有时收不起来」的问题；缩小/恢复/缩放全部 `setBounds(..., false)` 无动画立即生效。
- 拖拽缩放：阅读器页面 8 个 `.rs` 把手捕获 pointer 事件，把增量通过 `reader-preload → 主界面 reader-window.js` 转成 `win.setBounds`；松手保存窗口宽高与位置。

### 分页引擎（`js/shared/paginator.js`）

- 每章切成 ≤2400 字的块，**按需分页并缓存**；用隐藏的 `.measure` 元素（与正文同宽同字体）二分查找，`scrollHeight` 判断溢出。
- 每页记录 `[start, end)` 字符区间：章节跳转、搜索跳转、进度保存精确到字符；窗口 resize / 拖拽缩放 / 改字号后清缓存并按当前字符偏移重新定位。

### 格式解析（`lib/`）

- **TXT**：BOM → 严格 UTF-8 → 无 BOM UTF-16 → GB18030/GBK → Big5 → 兜底；文件名支持 `《书名》作者：xxx`。
- **EPUB**：`container.xml` → OPF（title / creator / manifest / spine）→ XHTML 转纯文本（h1-h3 作章节名），解析 `cover-image` / `<meta name="cover">` 封面；ZIP 读取自实现（仅用 `zlib.inflateRawSync`）。
- **MOBI**：PalmDB → PalmDOC 头 → MOBI 头（编码、全名、EXTH 作者）→ PalmDOC LZ77 解压 → HTML 转纯文本；DRM / HUFF-CDIC 给出明确报错。
- 分章：正则识别 `第X章/回/卷/节/部/篇/集/话`、`Chapter N`、`序章/楔子/番外` 等；第一章前只有短书名页时并入第一章，长序言单列「开篇」。

### 快速隐藏模式

| 模式 | 实现 |
| --- | --- |
| 完全隐藏，移回显示 | 主界面 `readerWin.hide()`；阅读器 preload 光标轮询发现鼠标回到窗口范围 → `exit-stealth` → `show()` |
| 只保留右下角百分比 | `setBounds` 立即缩到 80×32 锚定右下角（无动画），只显示百分比；鼠标移回小窗恢复 |
| 缩成小图标，移回显示 | 同上缩到 56×56 显示小鱼图标，鼠标移回恢复 |
| 缩成小图标，双击恢复 | 同上，但忽略 mouseenter，`pointerdown` 手动双击判定 / `dblclick` 才恢复 |
| 完全隐藏，双击窗口区域恢复 | 页面 `body.stealth-invisible` 用 CSS `opacity:0`（透明窗口仍在、可接收双击，避免 macOS 上窗口 alpha=0 点击穿透）；双击恢复 |

- 进入隐藏态时先移除 `body.movable` 拖动层，保证小图标/透明窗口能接收双击；恢复后按 `windowMove` 设置加回。

### 数据存储

`utools.getPluginLocalDataPath()` 下：`library.json`（书架与进度）、`settings.json`（阅读器设置、视图偏好 `shelfView`、阅读器窗口 bounds/宽高）、`books/<id>.txt|.json`、`covers/<id>.<ext>`、`moyu-debug.log`（`[main]` 主界面、`[reader]` 阅读器窗口日志）。

## 6. 测试

```bash
npm test              # 16 项单元测试 + preload/阅读器窗口仿真
npm run test:e2e      # 可选：浏览器预览 E2E（需 playwright-core + Chromium）
```

- `test/run-tests.js`：分章/搜索、TXT 编码、EPUB、MOBI、导入/去重/进度/替换书源/删除、设置规范化（背景透明度语义与旧字段迁移、shelfView）。
- `test/preload-sim.js`：假 `utools` + 双窗口 IPC 加载 `preload.js`、`reader-preload.js`、`js/reader-window.js`，验证书库/设置、阅读器窗口创建参数（透明/无阴影/`backgroundThrottling:false`/`acceptFirstMouse`/`reader-preload.js`）、加载与续读、进度与设置同步、主界面→阅读器指令与切书、隐藏/显示、缩小/恢复（`animate=false`）、hide/show、拖拽缩放与最小尺寸、缩放写设置、**光标轮询在窗口移动开启时触发 enter-stealth / 移回触发 exit-stealth**、关闭窗口回调。
- `test/e2e-preview.js`：真实 Chromium 验证列表视图偏好刷新后保持、设置快捷键 `q`、100% 透明背景（alpha=0）、打开阅读卡片、鼠标与快捷键翻页、缩成图标/移回恢复、章节跳转、搜索跳转、双击图标恢复、拖拽右侧把手缩放、双击透明窗口恢复。

### 6.1 启动排障

入口页 `index.html` 若检测不到 `window.services`（preload 未执行）会在页面上显示诊断；详细过程写入插件数据目录 `moyu-debug.log`（macOS：`~/Library/Application Support/uTools/local-data/plugins/<插件ID>/moyu-debug.log`，开发模式 ID 形如 `dev_xxxxxx`）。

## 7. 版本变更摘要

- **v1.0.x**：修复卡在入口页；新增自动引导、页面诊断与日志。
- **v1.1.0**：修复双击恢复（`acceptFirstMouse` + `pointerdown` 双击判定）；「完全隐藏双击恢复」改 CSS 透明；新增背景透明度。
- **v1.2.x**：窗口移动 + 快速隐藏共存；章节列表每页 100 章。
- **v1.3.0**：窗口移动下不再误触发 mouseleave 收起；边缘缩放；去窗口阴影/描边；透明度语义修正为 0%=不透明、100%=全透明。
- **v2.0.0**：曾把书架与阅读器合并为单个自定义窗口（过渡版本）。
- **v3.0.0**：按 [utools-electronic-wooden-fish](https://github.com/qq214139599/utools-electronic-wooden-fish) 的形态调整为 **书架嵌在 uTools 主窗口 + 阅读器独立悬浮窗口**；快速隐藏轮询移入阅读器窗口 preload 并关闭后台节流；缩小/恢复无动画；8 方向拖拽缩放；网格/列表视图偏好持久化。
- **v3.0.1**：修复「鼠标拖动调整阅读器窗口大小时，鼠标拖出窗口范围被快速隐藏打断」——拖拽缩放期间暂停快速隐藏检测（preload 端 `resizingUntil` 续期 + 页面 `resizing` 状态屏蔽 mouseleave/enterStealth），松手后留 450ms 宽限期再恢复检测。
- **v3.1.0**：新增「段间距」设置（阅读器改为段落块 `.ln` 渲染，分页测量使用同一渲染器，段间距通过 `--reader-para-gap` 给非空段落追加 padding-bottom）；新增「退出阅读」快捷键设置（`exitKeys`，默认 `Escape`，阅读器窗口激活时按下立即关闭阅读窗口，ESC 始终可用）。
- **v3.2.0**：
  - 修复「开启窗口移动后窗口仍无法移动」：根因是 `#readerView .drag-layer` 的 ID 选择器优先级压过了 `body.movable .drag-layer`，拖动层从未显示；现改为 **手动拖动**（`pointerdown` + `pointermove` 屏幕坐标增量 → `reader:win` 消息 → 主界面 `setBounds` 移动），并同步修复小图标/百分比/透明隐藏等状态样式的选择器优先级（缩成小图标时终于能显示小鱼图标了）。
  - 颜色选择新增**屏幕取色器**（EyeDropper API，兜底 `utools.screenCapture` 框选取中心色）。
  - 修正**段间距语义**：原文空行只作段落分隔、不再单独占一行，段间距控制段落留白（默认 8px，0 = 紧贴），解决「段间距设成 0 仍感觉很大」的问题。
- **v3.3.0**：缩小为小图标支持**调整大小**（`iconSize` 32–128px，按 4px 取整；窗口缩小尺寸与图标显示尺寸同步变化）与**自定义上传图标**（`customIcon` dataURL，页面 canvas 压缩到 ≤128px PNG；preload `services.icon.pick()` 选图，mock 用文件选择框；可一键恢复默认小鱼图标）。

## 8. 已知限制

- 在线书源未复刻（仅 TXT 直链导入）；简繁转换、书源管理、批量管理、云同步未实现。
- MOBI 为无 DRM 基础支持：不支持 HUFF/CDIC；少数带复杂 trailing data 的文件可能残留个别字符。
- 浏览器预览模式仅支持 TXT 导入；阅读器是模拟卡片，没有真实系统窗口拖动与全局快捷键。
- 阅读器窗口为透明无边框窗口：macOS 下缩放把手/拖边缘均正常；Windows 下若遇到透明窗口拖拽缩放异常，可用设置里的窗口宽高调整。
- 开启「窗口移动」时鼠标/滚轮翻页不可用（拖动层拦截点击），快速隐藏与缩放不受影响；拖拽缩放窗口期间快速隐藏会自动暂停，松手后恢复。
- 快速隐藏只作用于阅读器悬浮窗口；uTools 主窗口里的书架不会触发。

## 9. 致谢与参考

- 原版插件与教程：luoxx，<https://luoxx.top/archives/secret-reader-guide>
- 窗口形态参考：[utools-electronic-wooden-fish](https://github.com/qq214139599/utools-electronic-wooden-fish)（uTools 主窗口内嵌界面 + `utools.createBrowserWindow` 创建悬浮窗口）
- uTools 开发者文档：自定义窗口 / 事件 / 系统 API
- 本项目为学习复刻用途，请勿用于商业分发。
