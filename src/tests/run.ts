// ECLive 自测：零第三方依赖，直接 node src/tests/run.ts
// 覆盖：标签解析、Clife 词法/语法/编译/VM、阅读器、分页、存档、核心层纯净度。

import { readFile, readdir } from 'node:fs/promises';

import { paginateByChars } from '../adapters/common/paginate.ts';
import { MemoryHost } from '../adapters/memory/memory-host.ts';
import { tokenize } from '../core/clife/lexer.ts';
import { ClifeParser } from '../core/clife/parser.ts';
import { Compiler } from '../core/clife/compiler.ts';
import { ClifeVM } from '../core/clife/vm.ts';
import { parseStory } from '../core/label/parser.ts';
import { Reader } from '../core/reader/reader.ts';
import { DEFAULT_SETTINGS, EngineError } from '../core/types.ts';
import type { ReaderProgress } from '../core/types.ts';

let checks = 0;
let failed = 0;

function check(label: string, condition: boolean): void {
  checks += 1;
  if (!condition) {
    failed += 1;
    console.error(`FAIL  ${label}`);
  }
}

function expectError(label: string, code: string, action: () => unknown): void {
  try {
    action();
    check(`${label} 应当抛错 ${code}`, false);
  } catch (error) {
    const ok = error instanceof EngineError && error.code === code;
    check(`${label} 抛出 ${code}`, ok);
  }
}

async function expectAsyncError(label: string, code: string, action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
    check(`${label} 应当抛错 ${code}`, false);
  } catch (error) {
    const ok = error instanceof EngineError && error.code === code;
    check(`${label} 抛出 ${code}`, ok);
  }
}

// ---------------------------------------------------------------- 标签解析

function testLabelParser(): void {
  const source = [
    'label start(text, audio):',
    'media audio demo_bgm.ogg',
    '这是第一段示例正文。',
    '这是第二段示例正文。',
    'choice "选项一" -> forest',
    'choice "选项二" -> room',
    '',
    'label forest(text, video):',
    'media video demo_clip.mp4',
    '森林里的示例正文。',
    'next room',
    '',
    'label room(text):',
    '房间里的示例正文。',
  ].join('\n');

  const parsed = parseStory(source);
  check('入口是第一个标签', parsed.story.entry === 'start');
  check('标签数量为 3', parsed.story.scenes.size === 3);

  const start = parsed.story.scenes.get('start');
  check('start 类型集合含 text/audio', start?.media.join(',') === 'text,audio');
  check('start 正文保留两段', (start?.text.split('\n').length ?? 0) === 2);
  check('start 有两个选项', start?.choices.length === 2);
  check('选项目标正确', start?.choices[1]?.target === 'room');
  check('media 行不算正文', start?.text.includes('media audio') === false);

  const forest = parsed.story.scenes.get('forest');
  check('forest 有 next', forest?.next === 'room');

  // 类型声明了但没有资源 → 警告，不阻断
  const missingType = parseStory(['label only(text, video):', '正文'].join('\n'));
  check('缺资源只产生警告', missingType.warnings.some((w) => w.kind === 'media-type-unused'));

  // 给了资源但没声明类型 → 警告
  const unused = parseStory(['label only(text):', 'media audio x.ogg', '正文'].join('\n'));
  check('资源与类型不一致产生警告', unused.warnings.some((w) => w.kind === 'resource-unused'));

  // 阻断性错误
  expectError('重名标签', 'label-duplicate', () =>
    parseStory(['label a(text):', 'x', 'label a(text):', 'y'].join('\n')),
  );
  expectError('未知媒体类型', 'media-type-unknown', () =>
    parseStory(['label a(text, smell):', 'x'].join('\n')),
  );
  expectError('空 next', 'label-empty-reference', () =>
    parseStory(['label a(text):', 'next', ''].join('\n')),
  );
  expectError('跳到未声明标签', 'label-unknown', () =>
    parseStory(['label a(text):', 'next nope'].join('\n')),
  );
  expectError('标签外内容', 'label-outside', () => parseStory(['随便写点'].join('\n')));
  expectError('非法标签名', 'label-syntax', () => parseStory(['label Bad(text):', 'x'].join('\n')));
  expectError('入口不存在', 'label-unknown', () => parseStory(['label a(text):', 'x'].join('\n'), 'zzz'));
  expectError('一个标签都没有', 'label-syntax', () => parseStory(''));
  expectError('选项目标为空', 'label-empty-reference', () =>
    parseStory(['label a(text):', 'choice "空" -> ', ''].join('\n')),
  );
}

// ---------------------------------------------------------------- Clife

function compileSource(source: string) {
  const tokens = tokenize(source);
  const program = new ClifeParser(tokens).parseProgram();
  return new Compiler().compile(program);
}

async function testClife(): Promise<void> {
  // 算术与比较
  const vm1 = new ClifeVM();
  const code1 = compileSource([
    'var trust = 0',
    'trust = trust + 2',
    'trust = trust - 1',
    'if trust >= 1',
    '  mark brave',
    'else',
    '  mark timid',
    'end',
    'jump forest',
  ].join('\n'));

  const jumps: string[] = [];
  const result1 = await vm1.run(code1, {
    jump: async (label) => {
      jumps.push(label);
    },
  });

  check('加减结果正确', result1.variables['trust'] === 1);
  check('条件成立走 then 分支', result1.marks.includes('brave') && !result1.marks.includes('timid'));
  check('跳转标签正确', result1.jumpedTo === 'forest' && jumps[0] === 'forest');

  // 逻辑与括号
  const vm2 = new ClifeVM();
  const code2 = compileSource([
    'var a = 1',
    'var b = 0',
    'if (a == 1) and (not (b == 1))',
    '  var ok = 1',
    'else',
    '  var ok = 0',
    'end',
  ].join('\n'));
  const result2 = await vm2.run(code2, { jump: async () => {} });
  check('and / not / 括号生效', result2.variables['ok'] === 1);

  // or 与字符串
  const vm3 = new ClifeVM();
  const code3 = compileSource([
    'var name = "demo"',
    'var flag = 0',
    'if (name == "demo") or (flag == 1)',
    '  flag = 1',
    'end',
  ].join('\n'));
  const result3 = await vm3.run(code3, { jump: async () => {} });
  check('or 与字符串比较生效', result3.variables['flag'] === 1);

  // 未定义变量 → 运行时错误
  await expectAsyncError('未定义变量', 'clife-undefined-variable', async () => {
    const vm = new ClifeVM();
    await vm.run(compileSource('x = 1'), { jump: async () => {} });
  });

  // 重复声明
  await expectAsyncError('重复声明', 'clife-runtime', async () => {
    const vm = new ClifeVM();
    await vm.run(compileSource(['var x = 1', 'var x = 2'].join('\n')), { jump: async () => {} });
  });

  // 词法错误
  expectError('非法字符', 'clife-lex', () => tokenize('var x = 1 @ 2'));
  // 语法错误
  expectError('if 缺 end', 'clife-parse', () =>
    new ClifeParser(tokenize(['if 1 == 1', '  var x = 1'].join('\n'))).parseProgram(),
  );
  expectError('赋值写法错误', 'clife-parse', () =>
    new ClifeParser(tokenize('var = 1')).parseProgram(),
  );

  // 单遍执行：jump 后停机，不再往下跑
  const vm4 = new ClifeVM();
  const result4 = await vm4.run(
    compileSource(['jump a', 'var never = 1'].join('\n')),
    { jump: async () => {} },
  );
  check('jump 后停机', result4.variables['never'] === undefined);
}

// ---------------------------------------------------------------- 分页

function testPagination(): void {
  const short = paginateByChars('短句。', DEFAULT_SETTINGS);
  check('短文本一页', short.length === 1);

  const empty = paginateByChars('', DEFAULT_SETTINGS);
  check('空文本仍返回一页', empty.length === 1 && empty[0] === '');

  const settings = { ...DEFAULT_SETTINGS, charsPerPage: 10 };
  const many = paginateByChars('一二三四五六七八九十甲乙丙丁戊己庚辛壬癸', settings);
  check('超长文本分成多页', many.length > 1);
  check('分页不丢字', many.join('') === '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸');

  const paragraphs = paginateByChars(['第一段', '第二段', '第三段'].join('\n'), {
    ...DEFAULT_SETTINGS,
    charsPerPage: 4,
  });
  check('按段落断页', paragraphs.length >= 2);
}

// ---------------------------------------------------------------- 阅读器

async function makeReader(source: string): Promise<{ reader: Reader; host: MemoryHost }> {
  const host = new MemoryHost();
  host.files.set('demo_bgm.ogg', '');
  const reader = new Reader(host);
  await reader.load(source);
  // 故意把每页压小，才能测“非最后一页不给选项”。
  await reader.applySettings({ charsPerPage: 12 });
  return { reader, host };
}

const STORY = [
  'label start(text, audio):',
  'media audio demo_bgm.ogg',
  '这是 start 场景的第一段示例正文。',
  '',
  '这是第二段示例正文，用来测分页。',
  'choice "去森林" -> forest',
  'choice "去房间" -> room',
  '',
  'label forest(text):',
  '森林场景的示例正文。',
  'next room',
  '',
  'label room(text):',
  '房间场景的示例正文。',
].join('\n');

async function testReader(): Promise<void> {
  const { reader, host } = await makeReader(STORY);

  check('初始标签是 start', reader.getCurrentLabel() === 'start');
  check('初始在首页', reader.getPageIndex() === 0);
  check('页面数 ≥ 1', reader.getPageCount() >= 1);

  // 音频按类型集合加载并播放
  check('音频被加载', host.audio.log.includes('load:demo_bgm.ogg'));
  check('音频被播放', host.audio.log.includes('play'));

  // 翻页边界
  while (reader.nextPage()) {
    // 一直翻到最后一页
  }
  check('翻到最后一页后不再前进', reader.nextPage() === false);
  check('最后一页才有选项', reader.getChoices().length === 2);

  // 中途页没有选项
  reader.prevPage();
  const midChoices = reader.getChoices().length;
  check('非最后一页不显示选项', midChoices === 0);

  // 选第一个选项
  while (reader.nextPage()) {
    // 回到最后一页
  }
  await reader.choose(0);
  check('选项跳转到 forest', reader.getCurrentLabel() === 'forest');

  // next 续接
  await reader.advance();
  check('next 续接到 room', reader.getCurrentLabel() === 'room');

  // 跳转到未声明标签 → 阻断性错误
  await expectAsyncError('跳到未声明标签', 'label-unknown', () => reader.jumpTo('nowhere'));

  // 设置变更后重排，页码不越界
  await reader.applySettings({ charsPerPage: 8 });
  check('重排后页码不越界', reader.getPageIndex() < reader.getPageCount());
  check('设置生效', reader.getSettings().charsPerPage === 8);

  // 书签
  const added = reader.toggleBookmark();
  check('加书签成功', added && reader.getBookmarks().includes('room'));
  const removed = reader.toggleBookmark();
  check('再点一次取消书签', !removed && !reader.getBookmarks().includes('room'));

  // 存档往返：只存标签名，但 Clife 状态要带上
  reader.attachState({ trust: 2 }, ['route_good']);
  reader.toggleBookmark('forest');
  const progress: ReaderProgress = reader.saveProgress();
  check('存档存的是标签名', progress.label === 'room');
  check('存档带书签', progress.bookmarks.includes('forest'));
  check('存档带 Clife 变量', progress.variables['trust'] === 2);
  check('存档带 Clife 标记', progress.marks.includes('route_good'));

  const second = await makeReader(STORY);
  await second.reader.loadProgress(progress);
  check('读档回到同一标签', second.reader.getCurrentLabel() === 'room');
  check('读档恢复书签', second.reader.getBookmarks().includes('forest'));
  check('读档恢复 Clife 状态', second.reader.getAttachedState().variables['trust'] === 2);

  // 非法存档格式
  await expectAsyncError('存档格式不支持', 'save-invalid', () =>
    second.reader.loadProgress({ ...progress, format: 9 as unknown as 1 }),
  );

  // 资源缺失只警告
  const missing = new Reader(new MemoryHost());
  await missing.load(['label only(text, audio):', 'media audio nope.ogg', '正文'].join('\n'));
  check('资源缺失产生警告', missing.getWarnings().some((w) => w.kind === 'resource-missing'));
  check('资源缺失不阻断加载', missing.getCurrentLabel() === 'only');

  // 画面帧结构
  const frame = reader.currentFrame();
  check('帧里有标签名', frame.label.startsWith('room'));
  check('帧里有页码', frame.footer.includes('页'));
}

// ---------------------------------------------------------------- 核心层纯净度

async function testCorePurity(): Promise<void> {
  const files = await collect('src/core');

  check('核心层至少有 8 个文件', files.length >= 8);

  for (const file of files) {
    const text = await readFile(file, 'utf8');
    check(`${file} 不引用 node: 内置模块`, !/from\s+['"]node:/.test(text));
    check(`${file} 不引用 adapters 层`, !/from\s+['"][^'"]*adapters\//.test(text));
    check(`${file} 不引用 electron`, !/from\s+['"]electron['"]/.test(text));
    check(`${file} 不导入 sdl/glfw`, !/from\s+['"][^'"]*(sdl|glfw)/i.test(text));
  }
}

async function collect(dir: string): Promise<string[]> {
  const result: string[] = [];
  const entries = await readdir(dir);

  for (const name of entries as unknown as string[]) {
    const path = `${dir}/${name}`;
    if (name.endsWith('.ts')) {
      result.push(path);
      continue;
    }
    if (!name.includes('.')) {
      const nested = await collect(path);
      for (const item of nested) {
        result.push(item);
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------- 入口

async function main(): Promise<void> {
  testLabelParser();
  await testClife();
  testPagination();
  await testReader();
  await testCorePurity();

  console.log(`checks: ${checks}, failed: ${failed}`);
  console.log(failed === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
  if (failed > 0) {
    process.exitCode = 1;
  }
}

await main();
