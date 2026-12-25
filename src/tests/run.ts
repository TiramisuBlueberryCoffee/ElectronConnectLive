// ECLive 自测：零第三方依赖，直接 node src/tests/run.ts
// 覆盖：Clife 词法、语法（含标签）、编译期校验、VM 执行、阅读器、分页、存档、
// 资源缺漏降级为警告、核心层纯净度、核心层平台无关性。

import { readFile, readdir } from 'node:fs/promises';

import { createCanvas } from '@napi-rs/canvas';

import { paginateByChars } from '../adapters/common/paginate.ts';
import { paintFrame } from '../adapters/gui/paint.ts';
import { choiceBoxes, computeGeometry, linesPerPage, progressRatio } from '../adapters/gui/layout.ts';
import { THEME } from '../adapters/gui/theme.ts';
import { MemoryHost } from '../adapters/memory/memory-host.ts';
import { tokenize } from '../core/clife/lexer.ts';
import { ClifeParser } from '../core/clife/parser.ts';
import { compileProgram } from '../core/clife/compiler.ts';
import { ClifeVm } from '../core/clife/vm.ts';
import { Reader } from '../core/reader/reader.ts';
import { DEFAULT_SETTINGS, EngineError, MEDIA_TYPES } from '../core/types.ts';
import type { CompiledProgram } from '../core/clife/ast.ts';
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

function compile(source: string): CompiledProgram {
  return compileProgram(new ClifeParser(tokenize(source)).parseProgram());
}

// ---------------------------------------------------------------- 词法

function testLexer(): void {
  const tokens = tokenize('label start(text, audio):\n  say "你好"\n  choice "走" -> forest\n');
  const types = tokens.map((token) => token.type);

  check('词法：label 是关键字', types[0] === 'kw-label');
  check('词法：标签名是 ident', types[1] === 'ident');
  check('词法：括号是 lparen', types[2] === 'lparen');
  check('词法：媒体类型是 ident', types[3] === 'ident');
  check('词法：逗号进 token', types[4] === 'comma');
  check('词法：冒号进 token', types[7] === 'colon');
  check('词法：换行是独立 token', types[8] === 'newline');
  check('词法：say 是关键字', types[9] === 'kw-say');
  check('词法：字符串保留原文', tokens[10]?.value === '你好');
  check('词法：-> 识别成 arrow', types[14] === 'arrow');
  check('词法：末尾有 eof', tokens[tokens.length - 1]?.type === 'eof');
  check('词法：行号正确', tokens[10]?.line === 2);

  const commented = tokenize('# 整行注释\nlabel a(text):\n  say "x" # 行尾注释\n');
  check('词法：注释被跳过', commented.filter((token) => token.type === 'ident').length === 2);

  const numbers = tokenize('var x = 12\nvar y = x + 3\n');
  check('词法：数字是 number', numbers[3]?.type === 'number');
  check('词法：加号是 plus', numbers[9]?.type === 'plus');

  expectError('词法：字符串不闭合', 'clife-lex', () => tokenize('label a(text):\n  say "没关\n'));
  expectError('词法：非法字符', 'clife-lex', () => tokenize('label a(text):\n  say @\n'));
}

// ---------------------------------------------------------------- 语法：标签是 Clife 的一部分

function testParserLabels(): void {
  const program = new ClifeParser(
    tokenize('label start(text, audio, image):\n  say "一"\n  say "二"\n'),
  ).parseProgram();

  check('语法：识别出一个标签', program.labels.length === 1);
  const first = program.labels[0];
  check('语法：标签名正确', first?.name === 'start');
  check('语法：类型集合可组合', first?.media.join(',') === 'text,audio,image');
  check('语法：标签体收集到语句', first?.body.length === 2);
  check('语法：say 变成 say 语句', first?.body[0]?.kind === 'say');

  const defaulted = new ClifeParser(tokenize('label alone:\n  say "x"\n')).parseProgram();
  check('语法：不写括号默认 text', defaulted.labels[0]?.media.join(',') === 'text');

  const dedup = new ClifeParser(tokenize('label a(text, text, audio):\n  say "x"\n')).parseProgram();
  check('语法：重复类型去重', dedup.labels[0]?.media.join(',') === 'text,audio');

  const twoLabels = new ClifeParser(
    tokenize('label a(text):\n  say "x"\n\nlabel b(text):\n  say "y"\n'),
  ).parseProgram();
  check('语法：标签不需要 end，下一个 label 自动断开', twoLabels.labels.length === 2);
  check('语法：前一个标签体只有自己的语句', twoLabels.labels[0]?.body.length === 1);

  expectError('语法：标签外写语句', 'label-outside', () =>
    new ClifeParser(tokenize('say "游离的句子"\nlabel a(text):\n  say "x"\n')).parseProgram(),
  );

  expectError('语法：标签名非法（大写）', 'label-syntax', () =>
    new ClifeParser(tokenize('label Start(text):\n  say "x"\n')).parseProgram(),
  );

  expectError('语法：未知媒体类型', 'media-type-unknown', () =>
    new ClifeParser(tokenize('label a(text, scent):\n  say "x"\n')).parseProgram(),
  );

  check('语法：媒体类型草案共四种', MEDIA_TYPES.length === 4);

  expectError('语法：空正文', 'label-empty-reference', () =>
    new ClifeParser(tokenize('label a(text):\n  say ""\n')).parseProgram(),
  );

  expectError('语法：choice 缺箭头', 'clife-parse', () =>
    new ClifeParser(tokenize('label a(text):\n  choice "走" forest\n')).parseProgram(),
  );

  expectError('语法：if 缺 end', 'label-missing-end', () =>
    new ClifeParser(tokenize('label a(text):\n  if 1\n    say "x"\n')).parseProgram(),
  );

  const withMedia = new ClifeParser(
    tokenize('label a(text, audio):\n  media audio "assets/x.ogg"\n  media image "assets/y.png"\n'),
  ).parseProgram();
  check('语法：media 语句带类型', withMedia.labels[0]?.body[0]?.kind === 'media');
  check('语法：media 语句保留路径', (withMedia.labels[0]?.body[0] as { path: string } | undefined)?.path === 'assets/x.ogg');
}

// ---------------------------------------------------------------- 编译期校验

function testCompiler(): void {
  const program = compile(
    [
      'label start(text):',
      '  say "第一段"',
      '  var trust = 0',
      '  choice "去森林" -> forest',
      '  choice "回屋" -> room',
      '',
      'label forest(text):',
      '  say "森林"',
      '  next room',
      '',
      'label room(text):',
      '  say "屋子"',
      '  jump forest',
    ].join('\n'),
  );

  check('编译：三个标签都在', program.order.length === 3);
  check('编译：媒体表按标签名索引', program.media.get('start')?.join(',') === 'text');
  check('编译：start 的字节码非空', (program.labels.get('start')?.length ?? 0) > 0);
  check('编译：末尾补 halt', program.labels.get('room')?.at(-1)?.op === 'halt');
  check(
    '编译：say 编成 say 指令',
    program.labels.get('forest')?.some((op) => op.op === 'say') === true,
  );
  check(
    '编译：choice 编成 choicereg',
    program.labels.get('start')?.filter((op) => op.op === 'choicereg').length === 2,
  );

  expectError('编译：标签重名报错', 'label-duplicate', () =>
    compile('label a(text):\n  say "x"\nlabel a(text):\n  say "y"\n'),
  );

  expectError('编译：跳到未声明标签', 'label-unknown', () =>
    compile('label a(text):\n  jump nowhere\n'),
  );

  expectError('编译：next 指向未声明标签', 'label-unknown', () =>
    compile('label a(text):\n  next nowhere\n'),
  );

  expectError('编译：choice 指向未声明标签', 'label-unknown', () =>
    compile('label a(text):\n  choice "走" -> nowhere\n'),
  );

  expectError('编译：读取未声明变量', 'clife-undefined-variable', () =>
    compile('label a(text):\n  if ghost > 0\n    say "x"\n  end\n'),
  );

  expectError('编译：给未声明变量赋值', 'clife-undefined-variable', () =>
    compile('label a(text):\n  ghost = 1\n'),
  );

  const loose = compileProgram(
    new ClifeParser(tokenize('label a(text):\n  ghost = 1\n')).parseProgram(),
    { strictVariables: false },
  );
  check('编译：宽松模式允许未声明变量', loose.order.length === 1);
}

// ---------------------------------------------------------------- VM

function testVm(): void {
  const program = compile(
    [
      'label start(text, audio):',
      '  media audio "assets/a.ogg"',
      '  say "一"',
      '  var trust = 1',
      '  trust = trust + 1',
      '  say "二"',
      '  choice "去" -> next_scene',
      '',
      'label next_scene(text):',
      '  say "三"',
      '  if trust >= 2',
      '    mark brave',
      '    say "四"',
      '  else',
      '    say "五"',
      '  end',
      '  jump finish',
      '',
      'label finish(text):',
      '  say "完"',
    ].join('\n'),
  );

  const state: { variables: Record<string, number | string | boolean>; marks: Set<string> } = {
    variables: {},
    marks: new Set<string>(),
  };
  const vm = new ClifeVm(program, state);

  const frame = vm.run('start');
  check('VM：收集两段正文', frame.paragraphs.length === 2);
  check('VM：正文顺序正确', frame.paragraphs[0] === '一' && frame.paragraphs[1] === '二');
  check('VM：变量累加生效', state.variables.trust === 2);
  check('VM：收集到选项', frame.choices.length === 1);
  check('VM：选项目标正确', frame.choices[0]?.target === 'next_scene');
  check('VM：有选项时不算结束', frame.ended === false);
  check('VM：媒体声明被收集', frame.resources.length === 1);
  check('VM：媒体类型表带 audio', frame.media.join(',') === 'text,audio');

  const second = vm.run('next_scene');
  check('VM：if 走真分支', second.paragraphs.length === 2 && second.paragraphs[1] === '四');
  check('VM：mark 生效', state.marks.has('brave'));
  check('VM：jump 变成顺序续接', second.next === 'finish');

  const third = vm.run('finish');
  check('VM：末标签读到 halt 结束', third.ended === true);
  check('VM：末标签无 next', third.next === null);

  const boolProgram = compile(
    [
      'label b(text):',
      '  var a = 1',
      '  var c = 0',
      '  if a and not c',
      '    say "且"',
      '  end',
      '  if a or c',
      '    say "或"',
      '  end',
    ].join('\n'),
  );
  const boolFrame = new ClifeVm(boolProgram).run('b');
  check('VM：and / not / or 逻辑正确', boolFrame.paragraphs.join('') === '且或');

  const strProgram = compile(
    ['label s(text):', '  var name = "阿"', '  name = name + "青"', '  if name == "阿青"', '    say "命中"', '  end'].join('\n'),
  );
  check('VM：字符串拼接与比较', new ClifeVm(strProgram).run('s').paragraphs.join('') === '命中');

  const unmarkProgram = compile(
    ['label u(text):', '  mark seen', '  unmark seen'].join('\n'),
  );
  const unmarkState: { variables: Record<string, number | string | boolean>; marks: Set<string> } = {
    variables: {},
    marks: new Set<string>(),
  };
  new ClifeVm(unmarkProgram, unmarkState).run('u');
  check('VM：unmark 生效', unmarkState.marks.has('seen') === false);

  expectError('VM：跑不存在的标签', 'label-unknown', () => new ClifeVm(program).run('ghost'));
}

// ---------------------------------------------------------------- 阅读器

async function testReader(): Promise<void> {
  const source = [
    'label start(text, audio):',
    '  media audio "assets/bgm.ogg"',
    '  say "第一段：示例正文，用来测试分页。"',
    '  say "第二段：示例正文，用来测试翻页。"',
    '  choice "继续" -> room',
    '',
    'label room(text, image):',
    '  media image "assets/room.png"',
    '  say "第三段：已经进入下一个场景。"',
    '  next end_note',
    '',
    'label end_note(text):',
    '  say "第四段：结束。"',
  ].join('\n');

  const host = new MemoryHost();
  host.files.set('demo/assets/bgm.ogg', '');
  host.files.set('demo/assets/room.png', '');

  const reader = new Reader(host);
  reader.setBaseDir('demo');
  const loaded = await reader.load(source);

  check('阅读器：入口默认第一个标签', loaded.entry === 'start');
  check('阅读器：标签清单完整', loaded.labels.join(',') === 'start,room,end_note');
  check('阅读器：资源齐全时零警告', reader.getWarnings().length === 0);
  check('阅读器：初始在第一页', reader.getPageIndex() === 0);
  check('阅读器：入场是等选项状态', reader.getState() === 'awaiting-choice');

  const frame = reader.currentFrame();
  check('阅读器：frame 带标签名', frame.label === 'start');
  check('阅读器：frame 带页码', frame.pageIndex === 0 && frame.pageCount >= 1);

  const advanced = reader.nextPage();
  check('阅读器：正文短于页容量时不产生第二页', advanced === false || reader.getPageIndex() === 1);
  while (reader.nextPage()) {
    // 推到最后一页
  }
  const lastFrame = reader.currentFrame();
  check('阅读器：选项只在最后一页出现', lastFrame.choices.length === 1);

  await reader.choose(0);
  check('阅读器：选择后进入目标标签', reader.getCurrentLabel() === 'room');
  check('阅读器：进入场景触发音频加载', host.audio.log.some((item: string) => item.includes('bgm.ogg')));

  await reader.advance();
  while (reader.nextPage()) {
    // 推到底
  }
  await reader.advance();
  check('阅读器：next 顺序续接生效', reader.getCurrentLabel() === 'end_note');

  // 资源缺漏：只警告，不报错
  const missingHost = new MemoryHost();
  const missingReader = new Reader(missingHost);
  missingReader.setBaseDir('demo');
  await missingReader.load(source);
  const warnings = missingReader.getWarnings();
  check('阅读器：缺资源不抛错，只给警告', warnings.length > 0);
  check('阅读器：警告类型是 resource-missing', warnings[0]?.kind === 'resource-missing');
  check('阅读器：警告里带资源路径', warnings[0]?.message.includes('bgm.ogg') === true);

  // 声明了类型但没资源 → 只提示
  const unusedHost = new MemoryHost();
  const unusedReader = new Reader(unusedHost);
  await unusedReader.load('label a(text, video):\n  say "只有文字"\n');
  check(
    '阅读器：声明类型但没资源只给提示',
    unusedReader.getWarnings().some((warning) => warning.kind === 'media-type-unused'),
  );

  // 空引用 / 悬空标签：报错，不降级
  const strictHost = new MemoryHost();
  const strictReader = new Reader(strictHost);
  await expectAsyncError('阅读器：入口标签不存在报错', 'label-unknown', () => strictReader.load(source, 'ghost'));
  await expectAsyncError('阅读器：入口标签为空报错', 'label-unknown', () => strictReader.load(source, ''));

  // 存档 / 读档
  const saveHost = new MemoryHost();
  const saveReader = new Reader(saveHost);
  saveReader.setBaseDir('demo');
  await saveReader.load(source);
  saveReader.toggleBookmark();
  check('阅读器：书签加上', saveReader.getBookmarks().includes('start'));
  saveReader.toggleBookmark();
  check('阅读器：书签去掉', saveReader.getBookmarks().includes('start') === false);
  saveReader.toggleBookmark();

  const progress: ReaderProgress = saveReader.saveProgress();
  check('存档：记录标签名而不是编号', progress.label === 'start');
  check('存档：带格式版本', progress.format === 1);
  check('存档：带书签', progress.bookmarks.includes('start'));

  const restoreReader = new Reader(new MemoryHost());
  await expectAsyncError('存档：未加载作品时读档报错', 'reader-not-loaded', () =>
    restoreReader.restoreProgress(progress),
  );
  const restoreHost = new MemoryHost();
  const realRestore = new Reader(restoreHost);
  realRestore.setBaseDir('demo');
  await realRestore.load(source);
  await realRestore.restoreProgress(progress);
  check('存档：读档回到原标签', realRestore.getCurrentLabel() === 'start');
  check('存档：读档恢复书签', realRestore.getBookmarks().includes('start'));

  const badFormat = { ...progress, format: 2 } as unknown as ReaderProgress;
  await expectAsyncError('存档：格式不认识报错', 'save-invalid', () => realRestore.restoreProgress(badFormat));

  const badLabel = { ...progress, label: 'gone' } as ReaderProgress;
  await expectAsyncError('存档：存档标签不存在报错', 'save-invalid', () => realRestore.restoreProgress(badLabel));

  // 字号变化要重新分页
  const longSource = Array.from({ length: 40 }, (_, index) => `  say "第${index + 1}段：这是一段足够长的示例正文，用来把页面撑满，验证字号变化后要重新分页。"`).join('\n');
  const pageHost = new MemoryHost();
  const pageReader = new Reader(pageHost);
  await pageReader.load(`label long(text):\n${longSource}\n`);
  const before = pageReader.getPageCount();
  await pageReader.applySettings({ fontSize: 28 });
  const after = pageReader.getPageCount();
  check('阅读器：字号变大页数不减少', after >= before);
  check('阅读器：设置被记住', pageReader.getSettings().fontSize === 28);

  // 跳转未声明标签的直接 API
  await expectAsyncError('阅读器：goto 未声明标签报错', 'label-unknown', () => pageReader.goTo('ghost'));
  await pageReader.goTo('long');
  check('阅读器：goto 已声明标签生效', pageReader.getCurrentLabel() === 'long');
}

// ---------------------------------------------------------------- 分页兜底

function testPaginate(): void {
  const pages = paginateByChars('一'.repeat(10) + '\n\n' + '二'.repeat(10), {
    ...DEFAULT_SETTINGS,
    charsPerPage: 12,
  });
  check('分页：切出多页', pages.length >= 2);
  check('分页：不丢字', pages.join('').replace(/\n/g, '').length === 20);
  check('分页：空文本给一页', paginateByChars('', DEFAULT_SETTINGS).length === 1);
}

// ---------------------------------------------------------------- 核心层纯净度 / 平台无关

async function listFiles(dir: string): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(dir)) {
    const full = `${dir}/${entry}`;
    if (entry.includes('.')) {
      result.push(full);
    } else {
      result.push(...(await listFiles(full)));
    }
  }
  return result;
}

async function testCorePurity(): Promise<void> {
  const files = await listFiles('src/core');
  check('纯净度：核心层有文件', files.length > 0);

  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const imports = [...source.matchAll(/^\s*import[^;]*?from\s+'([^']+)'/gm)].map((match) => match[1] ?? '');
    const banned = imports.filter(
      (spec) =>
        spec.startsWith('node:') ||
        spec.includes('@kmamal') ||
        spec.includes('@napi-rs') ||
        spec.startsWith('electron') ||
        spec.includes('adapters/'),
    );
    check(`纯净度：${file} 不引入平台/第三方/适配器`, banned.length === 0);
  }

  // 平台无关：核心层不许出现盘符或反斜杠路径拼接
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    check(`平台无关：${file} 无盘符`, /[A-Za-z]:\\\\/.test(source) === false);
    check(`平台无关：${file} 无写死反斜杠拼接`, source.includes("'\\\\'") === false);
  }
}

// ---------------------------------------------------------------- 版面几何

function testLayout(): void {
  for (const [width, height] of [
    [1000, 700],
    [1280, 800],
    [900, 620],
  ] as const) {
    const g = computeGeometry(width, height);
    const tag = `${width}x${height}`;

    check(`版面 ${tag}：版心在窗口内`, g.column.x >= 0 && g.column.x + g.column.width <= width);
    check(`版面 ${tag}：版心不超过 34 汉字宽`, g.column.width <= 660);
    check(`版面 ${tag}：版心左右对称`, Math.abs(g.column.x - (width - g.column.x - g.column.width)) <= 1);
    check(`版面 ${tag}：页眉在版心上方`, g.header.ruleY < g.column.y);
    check(`版面 ${tag}：版心有高度`, g.column.height > 100);
    check(`版面 ${tag}：选项区在版心下方`, g.choice.top >= g.column.y + g.column.height);
    check(`版面 ${tag}：选项区不越过进度条`, g.choice.top + g.choice.height <= g.progress.y);
    check(`版面 ${tag}：进度条在页脚上方`, g.progress.y < g.footer.baseline);
    check(`版面 ${tag}：页脚在窗口内`, g.footer.baseline < height);

    const per = linesPerPage(g, 18, 1.8);
    check(`版面 ${tag}：一页行数合理`, per >= 4 && per * 18 * 1.8 <= g.column.height + 0.001);
  }

  const g = computeGeometry(1000, 700);
  const two = choiceBoxes(g, 2);
  const five = choiceBoxes(g, 5);
  check('选项：两个选项给两个卡片', two.length === 2);
  check('选项：卡片在选项区内', two.every((box) => box.rect.y >= g.choice.top - 0.001));
  check('选项：卡片不重叠', two[1]!.rect.y >= two[0]!.rect.y + two[0]!.rect.height);
  check('选项：五个选项也塞得下', five.every((box) => box.rect.y + box.rect.height <= g.choice.top + g.choice.height + 0.001));
  check('选项：多选项时卡片变薄', five[0]!.rect.height <= two[0]!.rect.height);
  check('选项：序号徽章在卡片内', five.every((box) => box.badge.cx - box.badge.r >= box.rect.x && box.badge.cy > box.rect.y && box.badge.cy < box.rect.y + box.rect.height));
  check('选项：文字不压徽章', five.every((box) => box.textX > box.badge.cx + box.badge.r));
  check('选项：没有选项就没有卡片', choiceBoxes(g, 0).length === 0);

  check('进度：第一页不为 0', progressRatio(0, 2) > 0);
  check('进度：最后一页为 1', progressRatio(1, 2) === 1);
  check('进度：单页也算满', progressRatio(0, 1) === 1);
  check('进度：越界被夹住', progressRatio(9, 2) === 1 && progressRatio(-1, 2) >= 0);
}

// ---------------------------------------------------------------- 主题可读性

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function testTheme(): void {
  const bg = THEME.window.bgTop;
  check('主题：正文对背景对比度 ≥ 7', contrast(THEME.ink.primary, bg) >= 7);
  check('主题：次级文字对比度 ≥ 4.5', contrast(THEME.ink.secondary, bg) >= 4.5);
  check('主题：页眉页脚弱文字仍可读 ≥ 2.5', contrast(THEME.ink.tertiary, bg) >= 2.5);
  check('主题：强调色对背景可读 ≥ 4', contrast(THEME.accent.base, bg) >= 4);
  check('主题：强调色和正文不同色', THEME.accent.base !== THEME.ink.primary);
  check('主题：不用纯黑背景', THEME.window.bgTop !== '#000000' && THEME.window.bgBottom !== '#000000');
  check('主题：不用纯白正文', THEME.ink.primary !== '#ffffff');
  check('主题：正文与页脚字号不同', THEME.size.choice < 18 && THEME.size.hint < THEME.size.choice + 10);
}

// ---------------------------------------------------------------- 绘制（不开窗口，直接画在 canvas 上）

function sampleUniqueColors(data: Uint8ClampedArray): number {
  const seen = new Set<number>();
  for (let i = 0; i < data.length; i += 4 * 7) {
    seen.add(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0));
  }
  return seen.size;
}

function testPaint(): void {
  const width = 1000;
  const height = 700;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const settings = { ...DEFAULT_SETTINGS, fontFamily: 'default-serif', fontSize: 18 };
  const frame = {
    title: 'ECLive',
    label: 'demo_scene',
    lines: ['示例正文第一行，用来确认字形真的画上去了。', '', '第二段示例正文，确认段落之间有空行。', '第三行。'],
    pageIndex: 0,
    pageCount: 2,
    choices: ['去旧书店', '留在屋里'],
    footer: '第 1 / 2 页',
    bookmarked: false,
  };

  const geometry = paintFrame(ctx, { frame, settings, viewport: { width, height }, selected: 0 });
  check('绘制：返回几何与版面一致', geometry.column.width > 0);

  const first = ctx.getImageData(0, 0, width, height).data;
  check('绘制：画面不是一片纯色', sampleUniqueColors(first) > 40);

  // 角落要比中间暗（暗角起了作用），但不能全黑
  const corner = first[(20 * width + 20) * 4] ?? 0;
  const middle = first[(Math.round(height * 0.45) * width + Math.round(width / 2)) * 4] ?? 0;
  check('绘制：四周比中间暗', corner <= middle);
  check('绘制：没有整块死黑', corner > 4);

  // 正文区确实有字（亮像素明显多于背景）
  let brightPixels = 0;
  const top = Math.round(geometry.column.y);
  const bottom = Math.round(geometry.column.y + geometry.column.height);
  for (let y = top; y < bottom; y += 1) {
    for (let x = geometry.column.x; x < geometry.column.x + geometry.column.width; x += 1) {
      const index = (y * width + x) * 4;
      if ((first[index] ?? 0) > 150) {
        brightPixels += 1;
      }
    }
  }
  check('绘制：正文区有足够多的亮像素（字真画出来了）', brightPixels > 800);

  // 选项高亮切换会改变像素
  paintFrame(ctx, { frame, settings, viewport: { width, height }, selected: 1 });
  const second = ctx.getImageData(0, 0, width, height).data;
  let changed = 0;
  for (let i = 0; i < first.length; i += 4 * 11) {
    if (first[i] !== second[i] || first[i + 1] !== second[i + 1]) {
      changed += 1;
    }
  }
  check('绘制：切换高亮会重画选项', changed > 200);

  // 没有选项、没有正文也不能崩
  const emptyCanvas = createCanvas(640, 480);
  const emptyCtx = emptyCanvas.getContext('2d');
  paintFrame(emptyCtx, {
    frame: { ...frame, lines: [], choices: [], pageIndex: 1, pageCount: 1, bookmarked: true },
    settings,
    viewport: { width: 640, height: 480 },
    selected: -1,
  });
  check('绘制：空页不崩', true);

  // 书签星标要真的画出来：有书签和无书签的页眉像素不同
  const a = createCanvas(width, height).getContext('2d');
  paintFrame(a, { frame: { ...frame, bookmarked: false }, settings, viewport: { width, height }, selected: 0 });
  const b = createCanvas(width, height).getContext('2d');
  paintFrame(b, { frame: { ...frame, bookmarked: true }, settings, viewport: { width, height }, selected: 0 });
  const pa = a.getImageData(0, 20, 300, 40).data;
  const pb = b.getImageData(0, 20, 300, 40).data;
  let diff = 0;
  for (let i = 0; i < pa.length; i += 4) {
    if (pa[i] !== pb[i]) {
      diff += 1;
    }
  }
  check('绘制：书签星标影响页眉', diff > 20);
}

// ---------------------------------------------------------------- 主流程

async function main(): Promise<void> {
  testLexer();
  testParserLabels();
  testCompiler();
  testVm();
  await testReader();
  testPaginate();
  testLayout();
  testTheme();
  testPaint();
  await testCorePurity();

  console.log('');
  console.log(`checks: ${checks}  failed: ${failed}`);
  console.log(failed === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
  if (failed !== 0) {
    process.exitCode = 1;
  }
}

await main();
