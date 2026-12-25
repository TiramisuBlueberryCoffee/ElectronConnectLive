// ECLive 入口。
//
//   node src/main.ts                  → 无窗口演示（内存宿主，纯终端）
//   node src/main.ts --gui            → 真实窗口（SDL2 + Canvas2D 排版），键盘交互
//   node src/main.ts --gui --shot out → 无头验证：开真窗、渲染若干帧、存 PNG、自动退出
//
// 作品路径默认 examples/demo_story/story.clife，可用 --story <path> 指定。
// Clife 是唯一的叙事语言：作品文件里既有标签，也有正文、选项和跳转。

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { GuiHost } from './adapters/gui/gui-host.ts';
import { MemoryHost } from './adapters/memory/memory-host.ts';
import { Reader } from './core/reader/reader.ts';
import { DEFAULT_SETTINGS, type ReaderSettings } from './core/types.ts';

const DEFAULT_STORY = 'examples/demo_story/story.clife';

type Args = {
  readonly gui: boolean;
  readonly shot: string | null;
  readonly storyPath: string;
};

function parseArgs(argv: readonly string[]): Args {
  let gui = false;
  let shot: string | null = null;
  let storyPath = DEFAULT_STORY;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--gui') {
      gui = true;
    } else if (arg === '--shot') {
      shot = argv[i + 1] ?? 'out';
      i += 1;
    } else if (arg === '--story') {
      storyPath = argv[i + 1] ?? DEFAULT_STORY;
      i += 1;
    }
  }

  return { gui, shot, storyPath };
}

async function runHeadlessDemo(storyPath: string): Promise<void> {
  const storySource = await readFile(storyPath, 'utf8');
  const host = new MemoryHost();
  host.files.set('demo_bgm.ogg', '');
  host.files.set('demo_clip.mp4', '');

  const reader = new Reader(host);
  reader.setBaseDir(dirname(storyPath));
  await reader.load(storySource);

  console.log('=== 无窗口演示（内存宿主） ===');
  console.log(`入口标签：${reader.getCurrentLabel()}，标签总数：${reader.getLabelCount()}`);
  console.log(`标签：${reader.getLabels().join(' → ')}`);
  for (const warning of reader.getWarnings()) {
    console.log(`  警告：${warning.message}`);
  }

  for (;;) {
    const frame = reader.currentFrame();
    console.log(`[${frame.label}] ${frame.footer}`);
    for (const line of frame.lines) {
      console.log(`  ${line}`);
    }
    for (const choice of frame.choices) {
      console.log(`    ${choice}`);
    }
    if (!reader.nextPage()) {
      break;
    }
  }
}

async function runGui(storyPath: string, shotDir: string | null): Promise<void> {
  const storySource = await readFile(storyPath, 'utf8');
  const settings: ReaderSettings = { ...DEFAULT_SETTINGS };
  const host = new GuiHost(settings);

  await host.window.open('ECLive — demo_story');

  const reader = new Reader(host);
  reader.setBaseDir(dirname(storyPath));
  await reader.load(storySource);

  for (const warning of reader.getWarnings()) {
    console.log(`  警告：${warning.message}`);
  }
  const viewport = host.window.viewport();
  console.log(`窗口已打开：${viewport.width}x${viewport.height}`);
  console.log(`入口标签：${reader.getCurrentLabel()}，页数：${reader.getPageCount()}`);

  // 无头验证模式：渲染、截图、自动退出。
  if (shotDir !== null) {
    await mkdir(shotDir, { recursive: true });
    await host.window.show(reader.currentFrame());
    await host.window.savePng(`${shotDir}/01-start.png`);

    while (reader.nextPage()) {
      await host.window.show(reader.currentFrame());
    }
    await host.window.show(reader.currentFrame());
    await host.window.savePng(`${shotDir}/02-start-choices.png`);

    await reader.choose(0);
    await host.window.show(reader.currentFrame());
    await host.window.savePng(`${shotDir}/03-after-choice.png`);

    // 用键盘事件走一遍，确认输入通路也是真的（不是直接调函数）。
    host.window.pushEvent({ type: 'key', key: 'next' });
    const event = await host.window.nextEvent();
    if (event.type === 'key' && event.key === 'next') {
      await reader.advance();
    }
    await host.window.show(reader.currentFrame());
    await host.window.savePng(`${shotDir}/04-after-key.png`);

    await host.window.close();
    console.log(`已输出截图：${shotDir}/01-start.png … 04-after-key.png`);
    return;
  }

  // 交互阅读循环
  await host.window.show(reader.currentFrame());
  for (;;) {
    const event = await host.window.nextEvent();

    if (event.type === 'close') {
      break;
    }

    if (event.type === 'select') {
      if (reader.getChoices().length > event.index) {
        await reader.choose(event.index);
      }
    } else if (event.key === 'quit') {
      break;
    } else if (event.key === 'next') {
      // 有选项也要能先翻页读完正文：advance 自己判断“还在中间页就翻页、到了末页且要选就等选”。
      await reader.advance();
    } else if (event.key === 'prev') {
      reader.prevPage();
    } else if (event.key === 'bookmark') {
      reader.toggleBookmark();
    } else if (event.key === 'font-bigger') {
      const current = reader.getSettings();
      await reader.applySettings({ fontSize: Math.min(32, current.fontSize + 2) });
      host.window.setSettings(reader.getSettings());
    } else if (event.key === 'font-smaller') {
      const current = reader.getSettings();
      await reader.applySettings({ fontSize: Math.max(12, current.fontSize - 2) });
      host.window.setSettings(reader.getSettings());
    }

    await host.window.show(reader.currentFrame());
  }

  await host.window.close();
  const progress = reader.saveProgress();
  await writeFile('eclive-save.json', JSON.stringify(progress, null, 2), 'utf8');
  console.log(`已退出，存档写入 eclive-save.json（当前标签 ${progress.label}）`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (!args.gui) {
    await runHeadlessDemo(args.storyPath);
    return;
  }
  await runGui(args.storyPath, args.shot);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `错误：${error.message}` : error);
  process.exitCode = 1;
});
