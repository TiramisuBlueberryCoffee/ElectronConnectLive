# ECLive 0.4.1

面向**文字小说**的现代阅读器体验引擎。口号：**氛围是小说的基本功，也是必须的**。

- 主体语言：TypeScript（核心层零第三方依赖，Node ≥ 22.18 直接跑 `.ts`）
- **Clife 是唯一的叙事语言**：标签、正文、选项、跳转、变量、条件全在同一个语言里，
  不再有“标签解析器 + 脚本解析器”两套平行体系
- **已接真实窗口与真实文字排版**：SDL2 窗口 + Canvas2D 字形度量（断行含避头尾、分页含孤行控制）
- **视觉是一套独立的三层结构**：`theme.ts`（颜色字号）→ `layout.ts`（坐标）→ `paint.ts`（只画），换肤不动绘制、绘制不动分页
- **仍未接 Electron**（按约定，第一阶段不碰）；核心层不认识任何平台，Windows / Linux 都能跑
- 音频 / 视频 / 图片解码这一轮未接，占位实现明确打印“未接入”
- MCB 只是验证分支，本项目与它完全隔离，不继承任何代码或数据格式

---

## 现在能跑什么

```bash
npm install              # 装两个渲染依赖：@kmamal/sdl（窗口）、@napi-rs/canvas（排版）
node src/tests/run.ts    # 自测：183 项检查（不需要窗口，绘制也直接在 canvas 上验证）
node src/main.ts         # 无窗口演示（内存宿主，纯终端）
node src/main.ts --gui   # 真实窗口阅读，键盘交互
node src/main.ts --gui --shot out   # 自测用：开真窗、渲染 4 帧、存 PNG（作者自测入口，不作为验收证据）
npm run typecheck        # tsc 类型检查（等价 npm run build，都在做类型检查，不产出 JS）
```

交互键位：`空格/→` 翻页 · `←` 上一页 · `↑↓/Tab` 移动选项 · `Enter` 确认选项 · `1-9` 直选 · `B` 书签 · `+/-` 字号 · `ESC/Q` 退出（退出时写 `eclive-save.json`）。

## 目录

```
ECLive/
├─ src/
│  ├─ main.ts                     演示入口（只做编排）
│  ├─ core/                       核心层：不碰 node:、不碰 adapters、不碰第三方库、不假设平台
│  │  ├─ types.ts                 数据类型、警告、阻断性错误
│  │  ├─ interfaces.ts            IHost / IWindow / ITextRenderer / 音频 / 视频 / 图片 / 文件
│  │  ├─ clife/ast.ts             Clife 的 AST + 字节码（标签是其中一种声明）
│  │  ├─ clife/lexer.ts           Clife 词法
│  │  ├─ clife/parser.ts          Clife 语法：label / media / say / choice / next / if / jump ...
│  │  ├─ clife/compiler.ts        编译成栈式字节码，并在这里做结构校验
│  │  ├─ clife/vm.ts              小型 VM：加减、比较、逻辑、条件、跳转、标记
│  │  └─ reader/reader.ts         阅读器：分页、翻页、选项、书签、设置、存档
│  ├─ adapters/                   适配器层：具体实现只能长在这里
│  │  ├─ common/paginate.ts       按字符分页（无 GUI 时的兜底）
│  │  ├─ gui/theme.ts             主题令牌：颜色/字号/圆角/字体（换肤只改这里）
│  │  ├─ gui/layout.ts            版面几何：版心/页眉/选项区/进度条坐标（分页与绘制共用）
│  │  ├─ gui/paint.ts             绘制：把一帧画到 Canvas2D，可脱离窗口单独测
│  │  ├─ gui/canvas-text.ts       真实排版：字形度量断行（避头尾）+ 高度分页（孤行控制）
│  │  ├─ gui/sdl-window.ts        真实窗口：SDL2 + Canvas 呈现 + 键盘事件
│  │  ├─ gui/gui-host.ts          GUI 宿主（窗口 + 排版 + 真实文件系统）
│  │  ├─ node/fs.ts               真实文件系统（相对资源路径用 path.join 拼，跟平台无关）
│  │  ├─ memory/memory-host.ts    内存宿主（测试用，不产生真实窗口/声音）
│  │  └─ console/console-host.ts  控制台宿主（占位呈现）
│  └─ tests/run.ts                自测
├─ examples/demo_story/
│  ├─ story.clife                 示例作品：一个文件，既有标签也有正文
│  └─ assets/README.md            资源目录说明（故意留空，用来演示“缺资源只警告”）
├─ docs/记ECL的更新.md           这是什么、Connect Life 的命名逻辑、对外 API 怎么用
├─ docs/SPEC-v0.7.md              技术规格（Clife、缺漏分级、平台无关、视觉版面）
├─ docs/archive/                  历史规格 v0.2–v0.6（只作记录）
└─ types/node-lite.d.ts           自写的 Node 最小声明，替代 @types/node
```

---

## Clife：一个语言，标签是它的语法

一部作品就是一个 `.clife` 文件，用 VS Code 这类外部编辑器直接写。

```clife
label start(text, audio):
  media audio "assets/bgm_night.ogg"
  say "第一段正文。"
  say "第二段正文。"
  var trust = 0
  choice "去旧书店" -> bookstore
  choice "留在屋里" -> desk

label bookstore(text, image):
  media image "assets/shop_front.png"
  say "书店里只有老板一人在补书。"
  trust = trust + 1
  next street

label room(text, image):
  if trust >= 1
    jump ending_good
  else
    jump ending_plain
  end
```

要点：

| 语法 | 含义 |
| --- | --- |
| `label 名字(类型, 类型):` | 场景入口名**兼**跳转目标；括号里是该场景声明的媒体类型集合，可组合，省略默认 `text` |
| `end`（label 不需要写） | 标签体到下一个 `label` 或文件尾自动结束；`end` 只用来收 `if / else` |
| `media 类型 "相对路径"` | 声明这一场要用到的资源 |
| `say "正文"` | 一段正文。没有“裸文本行”，正文一律显式 `say` |
| `choice "显示文本" -> 标签名` | 选项，只在最后一页出现 |
| `next 标签名` | 这一场读完后顺序续接 |
| `jump 标签名` | 立刻转场 |
| `var x = 表达式` / `x = 表达式` | 变量；支持 `+ - == != > < >= <=`、`and or not`、括号 |
| `mark 名` / `unmark 名` | 剧情标记，随存档走 |
| `#` 或 `//` | 注释 |

语句靠换行分隔，缩进只为人看着舒服，语法上没有意义。

### 媒体类型集合为什么存在

Electron 挂着一个浏览器内核，不能所有模块一直开着。标签后面声明 `(text, audio, video, image)`，
引擎就只挂载这一场用到的模块，场景切走后释放。没声明的模块不加载、不常驻。

### 缺漏怎么分级（这条是硬的）

| 情况 | 行为 |
| --- | --- |
| 标签重名 | **报错，阻断加载**（不允许后写覆盖前写） |
| 跳到未声明的标签 / 空引用 | **报错，阻断加载** |
| 语法错、`if` 缺 `end` | **报错，阻断加载** |
| 读到未声明的变量 | **报错**（编译期，可用 `strictVariables: false` 放宽） |
| 声明了某类媒体但这一场没资源 | **只警告** |
| 资源文件不存在 / 打不开 | **只警告，继续加载** |

最后一类是作者自测承担的范围，引擎只提醒、不拦人。

## 存档

```json
{
  "format": 1,
  "label": "bookstore",
  "pageIndex": 0,
  "variables": { "trust": 1 },
  "marks": [],
  "bookmarks": ["start"],
  "settings": { "fontFamily": "default-serif", "fontSize": 18, "lineHeight": 1.8, "charsPerPage": 320 }
}
```

只存标签名，不存任何内部编号。改正文、改排版不影响旧档；存档里的标签被删掉会被明确拒绝（`save-invalid`）。

---

## 视觉与版面

窗口长这样（描述，不截图）：暗色，暖白衬线正文，一个克制的金色强调色。

- **背景**：`#100f16 → #1a1822` 纵向渐变，四角压暗（暗角），中间一层几乎看不见的暖光托住版心；
- **版心**：最大 660px 宽（18px 字约 36 汉字/行），窗口拉宽只增加留白，不拉长行；
- **页眉**：左边小字号、拉开字距、低对比的标签名（加书签时前面多一个金色星标），右边页码 + 百分比，下面一条发丝线；
- **正文**：衬线体，行高 1.8，段间距约 1.1em，避头尾，孤行控制；
- **选项**：圆角卡片 + 左侧序号徽章（数字就是键盘 1-9 的提示）；选中项薄金底、强调色描边、左侧 3px 竖线、文字提亮；
- **底部**：2px 金色渐变进度条 + 低对比页脚（左边页码与字号，右边快捷键）。

三层分工是刻意的：`theme.ts` 只管长相、`layout.ts` 只管坐标、`paint.ts` 只管画。
**分页和绘制共用同一份几何**，所以改了字号或版心不会出现“页数比画面多一行”的老问题。

为什么没有引入 UI 框架：现在这套是自绘，美化成本最低，也不会把将来的 Electron 迁移绑在某个前端框架上。
真要做复杂交互动画（弹层、滚动、过渡），再往 `adapters/electron` 里上 React 之类才有意义。

## 换宿主怎么换（这是分层的意义）

核心层**只**依赖 `src/core/interfaces.ts`，且不认识任何平台：

1. 在 `src/adapters/` 下新建目录（如以后的 `electron/`）；
2. 实现 `IHost`（窗口、排版、音频、视频、图片、文件）；
3. 在 `main.ts` 换掉宿主那一行；
4. 核心层、Clife、阅读器**一行不改**。

跨平台的关键点只有一条：核心层不拼路径、不认分隔符。相对资源路径交给 `IFileSystem.resolve(baseDir, relative)`，
Node 适配器内部用 `node:path` 的 `join`——Windows 出反斜杠、Linux 出正斜杠，核心层完全不知道这件事。

自测里有 `testCorePurity` 扫 `src/core`：不许 import `node:`、不许引用 `adapters/`、不许出现 electron / sdl / glfw，
同时断言核心层没有盘符、没有写死的反斜杠拼接。

## 已接的依赖（只有这两个）

| 用途 | 库 | 在哪用 |
| --- | --- | --- |
| 窗口 + 键盘输入 | `@kmamal/sdl` 0.11.13 | `src/adapters/gui/sdl-window.ts` |
| 字体度量 + 文字光栅化 | `@napi-rs/canvas` 1.2.1 | `src/adapters/gui/canvas-text.ts`、`sdl-window.ts` |

核心层没有新增任何导入。

## 明确还没做

- **音频 / 视频 / 图片**：`PendingAudio` / `PendingVideo` / `PendingImages` 只打印“未接入”，不出声不出画
- Electron 宿主（按约定第一阶段不接）
- Clife 的循环、数组、函数、调试器
- 多存档槽位、章节目录、鼠标交互（键盘已可用）
- 高 DPI 缩放、字体选择 UI（字号快捷键已可用）

## 依赖计划（等你定，我不擅自装）

| 用途 | 候选方向 | 状态 |
| --- | --- | --- |
| 窗口 | `@kmamal/sdl` | ✅ 已接（SDL2 预编译二进制） |
| 排版 | `@napi-rs/canvas` | ✅ 已接（真实字宽断行、避头尾、字号行距生效） |
| 音频解码/播放 | 最基础的音频库 | 未接 |
| 视频 | GIF + MP4，单段 ≤ 30 秒 | 未选 |
| 图片 | 常见静态图解码 | 未选 |
| 宿主 | Electron | 第一阶段明确不接 |

选型只影响 `src/adapters/`，不影响核心。
