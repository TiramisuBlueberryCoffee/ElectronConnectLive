# ECLive 0.2.0

面向**文字小说**的现代阅读器体验引擎。口号：**氛围是小说的基本功，也是必须的**。

- 主体语言：TypeScript（核心层零第三方依赖，Node ≥ 22.18 直接跑 `.ts`）
- **已接真实窗口与真实文字排版**：SDL2 窗口 + Canvas2D 字形度量
- **仍未接 Electron**（按约定，第一阶段不碰）
- 音频 / 视频 / 图片解码这一轮未接，占位实现会明确打印“未接入”
- MCB 只是验证分支，本项目与它完全隔离，不继承任何代码或数据格式

---

## 现在能跑什么

```bash
npm install              # 装两个渲染依赖：@kmamal/sdl（窗口）、@napi-rs/canvas（排版）
node src/tests/run.ts    # 自测：99 项检查（不需要 GUI 库）
node src/main.ts         # 无窗口演示（内存宿主，纯终端）
node src/main.ts --gui   # 真实窗口阅读，键盘交互
node src/main.ts --gui --shot out   # 无头验证：开真窗、渲染 4 帧、存 PNG、自动退出
npm run typecheck        # tsc 类型检查
```

交互键位：`空格/→` 翻页 · `←` 上一页 · `1-9` 选项 · `B` 书签 · `+/-` 字号 · `ESC/Q` 退出（退出时写 `eclive-save.json`）。

## 目录

```
ECLive/
├─ src/
│  ├─ main.ts                     演示入口（只做编排）
│  ├─ core/                       核心层：不碰 node:、不碰 adapters、不碰第三方库
│  │  ├─ types.ts                 数据类型、警告、阻断性错误
│  │  ├─ interfaces.ts            IHost / IWindow / ITextRenderer / 音频 / 视频 / 图片 / 文件
│  │  ├─ label/parser.ts          .ecl 标签解析（类型集合、选项、next、media）
│  │  ├─ clife/lexer.ts           Clife 词法
│  │  ├─ clife/parser.ts          Clife 语法（AST）
│  │  ├─ clife/compiler.ts        编译成栈式字节码
│  │  ├─ clife/vm.ts              小型 VM：加减、比较、逻辑、条件、跳转、标记
│  │  └─ reader/reader.ts         阅读器：分页、翻页、选项、书签、设置、存档
│  ├─ adapters/                   适配器层：具体实现只能长在这里
│  │  ├─ common/paginate.ts       按字符分页（无 GUI 时的兜底）
│  │  ├─ gui/canvas-text.ts       真实排版：字体度量断行 + 高度分页
│  │  ├─ gui/sdl-window.ts        真实窗口：SDL2 + Canvas 呈现 + 键盘事件
│  │  ├─ gui/gui-host.ts          GUI 宿主（窗口 + 排版 + 真实文件系统）
│  │  ├─ node/fs.ts               真实文件系统
│  │  ├─ memory/memory-host.ts    内存宿主（测试用，不产生真实窗口/声音）
│  │  └─ console/console-host.ts  控制台宿主（占位呈现）
│  └─ tests/run.ts                自测
├─ examples/demo_story/
│  ├─ story.ecl                   示例作品（通用占位内容）
│  └─ script.clife                示例脚本
├─ docs/SPEC-v0.5.md              技术规格（标签、类型集合、缺漏分级）
└─ types/node-lite.d.ts           自写的 Node 最小声明，替代 @types/node
```

---

## 标签怎么写（`.ecl`）

```text
label start(text, audio):
media audio demo_bgm.ogg

正文段落一。

正文段落二。

choice "去森林" -> forest
choice "留在房间" -> room

label forest(text, video):
media video demo_clip.mp4

正文。

next room
```

规则（实现里真的在校验）：

| 规则 | 行为 |
| --- | --- |
| `label 名字(类型, 类型):` | 类型集合可组合，默认 `text` |
| `media 类型 路径` | 资源声明，不算正文 |
| `next 标签名` | 顺序续接，一个场景只能写一次 |
| `choice "文本" -> 标签名` | 选项，只在最后一页出现 |
| 标签重名 | **报错阻断** |
| 跳到未声明标签 / 空引用 | **报错阻断** |
| 声明了类型但缺资源 | **只警告** |
| 资源打不开 | **只警告** |

## Clife 怎么写（`.clife`）

```text
var trust = 0
trust = trust + 2

if trust >= 2
  mark route_good
  jump forest
else
  jump room
end
```

支持：`var` / 赋值、`+` `-`、`== != > < >= <=`、`and or not`、括号、`if/else/end`、`jump`、`mark/unmark`。
第一版是**单遍执行**：碰到 `jump` 就把场景交给阅读器并停机，不会把整段脚本反复重跑。

## 存档

```json
{
  "format": 1,
  "label": "forest",
  "pageIndex": 0,
  "variables": { "trust": 2 },
  "marks": ["route_good"],
  "bookmarks": [],
  "settings": { "fontFamily": "default-serif", "fontSize": 18, "lineHeight": 1.8, "charsPerPage": 320 }
}
```

只存标签名，不存内部编号；改正文、改模板不影响旧档，删掉标签会被明确拒绝。

---

## 换宿主怎么换（这是分层的意义）

核心层**只**依赖 `src/core/interfaces.ts`。接真实窗口时：

1. 在 `src/adapters/` 下新建目录（如 `node-sdl/` 或以后的 `electron/`）；
2. 实现 `IHost`（窗口、排版、音频、视频、图片、文件）；
3. 在 `main.ts` 换掉 `new MemoryHost()` 这一行；
4. 核心层、Clife、阅读器**一行不改**。

自测里有一条 `testCorePurity` 会扫 `src/core`，断言核心层没有 `node:` 导入、没有 `adapters/` 引用、没有 electron / sdl / glfw 字样，防止以后被污染。

## 已接的依赖（只有这两个）

| 用途 | 库 | 在哪用 |
| --- | --- | --- |
| 窗口 + 键盘输入 | `@kmamal/sdl` 0.11.13 | `src/adapters/gui/sdl-window.ts` |
| 字体度量 + 文字光栅化 | `@napi-rs/canvas` 1.2.1 | `src/adapters/gui/canvas-text.ts`、`sdl-window.ts` |

核心层没有新增任何导入；`testCorePurity` 仍然在扫 `src/core`，禁止 `node:`、`adapters/`、electron、sdl、glfw。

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
| 排版 | `@napi-rs/canvas` | ✅ 已接（真实字宽断行、字号行距生效） |
| 音频解码/播放 | 最基础的音频库 | 未接 |
| 视频 | GIF + MP4，单段 ≤ 30 秒 | 未选 |
| 图片 | 常见静态图解码 | 未选 |
| 宿主 | Electron | 第一阶段明确不接 |

选型只影响 `src/adapters/`，不影响核心。
