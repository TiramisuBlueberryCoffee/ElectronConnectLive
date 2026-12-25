// ECLive 入口：无窗口环境下的演示运行。
//
// 第一阶段没有 GUI 适配器（不上 Electron，也还没定窗口库），
// 所以这里用内存宿主跑一遍完整流程：加载作品 → 分页阅读 → 执行 Clife → 落到目标场景。
// 真实窗口适配器接进来后，main 只换一行 host 的构造，其余不动。

import { readFile } from 'node:fs/promises';

import { MemoryHost } from './adapters/memory/memory-host.ts';
import { tokenize } from './core/clife/lexer.ts';
import { ClifeParser } from './core/clife/parser.ts';
import { Compiler } from './core/clife/compiler.ts';
import { ClifeVM } from './core/clife/vm.ts';
import { Reader } from './core/reader/reader.ts';

const STORY_PATH = 'examples/demo_story/story.ecl';
const SCRIPT_PATH = 'examples/demo_story/script.clife';

async function main(): Promise<void> {
  const storySource = await readFile(STORY_PATH, 'utf8');
  const host = new MemoryHost();

  // 资源是否真的存在，决定“加载”还是“警告”。这里把示例资源登记成存在。
  host.files.set('demo_bgm.ogg', '');
  host.files.set('demo_clip.mp4', '');

  const reader = new Reader(host);
  await reader.load(storySource);

  console.log('=== 加载完成 ===');
  console.log(`入口标签：${reader.getCurrentLabel()}`);
  console.log(`标签总数：${reader.getStory().scenes.size}`);

  const warnings = reader.getWarnings();
  console.log(`警告数：${warnings.length}`);
  for (const warning of warnings) {
    console.log(`  警告：${warning.message}`);
  }

  console.log('');
  console.log('=== 逐页阅读 start 场景 ===');
  for (;;) {
    const frame = reader.currentFrame();
    console.log(`[${frame.label}] ${frame.footer}`);
    for (const line of frame.lines) {
      console.log(`  ${line}`);
    }
    if (frame.choices.length > 0) {
      console.log('  选项：');
      for (const choice of frame.choices) {
        console.log(`    ${choice}`);
      }
    }
    if (!reader.nextPage()) {
      break;
    }
  }

  console.log('');
  console.log('=== 执行 Clife 脚本 ===');
  const scriptSource = await readFile(SCRIPT_PATH, 'utf8');
  const program = new ClifeParser(tokenize(scriptSource)).parseProgram();
  const code = new Compiler().compile(program);

  const vm = new ClifeVM();
  const result = await vm.run(code, {
    jump: async (label) => {
      await reader.enter(label);
    },
    onMark: (name) => {
      console.log(`  标记：${name}`);
    },
  });

  console.log(`  执行步数：${result.steps}`);
  console.log(`  变量：${JSON.stringify(result.variables)}`);
  console.log(`  标记：${JSON.stringify(result.marks)}`);
  console.log(`  跳转到：${result.jumpedTo ?? '(无)'}`);

  console.log('');
  console.log('=== 落点场景 ===');
  const landed = reader.currentFrame();
  console.log(`[${landed.label}] ${landed.footer}`);
  for (const line of landed.lines) {
    console.log(`  ${line}`);
  }

  console.log('');
  reader.attachState(result.variables, result.marks);

  console.log('=== 存档 ===');
  console.log(JSON.stringify(reader.saveProgress(), null, 2));
}

main().catch((error: unknown) => {
  if (error instanceof Error) {
    console.error(`错误：${error.message}`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
