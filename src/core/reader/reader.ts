// 阅读器：现代阅读器体验的核心。
//
// 它消费编译好的 Clife 程序：每个标签是一场，ClifeVm 跑一场交出一个 Frame，
// 阅读器负责分页、翻页、选项、进度、书签、设置，并把该显示的内容整理成 ScreenFrame。
// 它只通过 IHost 与外界打交道，不认识具体窗口库，也不认识任何平台。

import type { IHost, ScreenFrame } from '../interfaces.ts';
import {
  DEFAULT_SETTINGS,
  EngineError,
  type ClifeValue,
  type MediaType,
  type ReaderProgress,
  type ReaderSettings,
  type Warning,
} from '../types.ts';
import type { CompiledProgram } from '../clife/ast.ts';
import { tokenize } from '../clife/lexer.ts';
import { ClifeParser } from '../clife/parser.ts';
import { compileProgram } from '../clife/compiler.ts';
import { ClifeVm, createState, type Frame, type FrameChoice, type VmState } from '../clife/vm.ts';

export type ReaderState = 'idle' | 'reading' | 'awaiting-choice' | 'ended';

export type LoadResult = {
  readonly entry: string;
  readonly labels: readonly string[];
  readonly warnings: readonly Warning[];
};

export class Reader {
  private readonly host: IHost;

  private program: CompiledProgram | null = null;

  private vm: ClifeVm | null = null;

  private vmState: VmState = createState();

  private settings: ReaderSettings = { ...DEFAULT_SETTINGS };

  private currentLabel = '';

  private frame: Frame | null = null;

  private paragraphs: readonly string[] = [];

  private pages: readonly string[] = [''];

  private pageIndex = 0;

  private bookmarks: string[] = [];

  private warnings: Warning[] = [];

  private state: ReaderState = 'idle';

  /** 作品文件所在目录，用于解析相对资源路径。 */
  private baseDir = '.';

  constructor(host: IHost) {
    this.host = host;
  }

  // ---------------------------------------------------------------- 加载

  /**
   * 加载一部作品。
   * 阻断性错误（标签重名、跳到未声明标签、语法错）直接抛 EngineError；
   * 资源缺失只记警告，不阻断。
   */
  async load(source: string, entry?: string): Promise<LoadResult> {
    const program = compileProgram(new ClifeParser(tokenize(source)).parseProgram());
    this.program = program;

    const start = entry ?? program.order[0];
    if (start === undefined) {
      throw new EngineError('label-syntax', '作品里没有可用的标签', 1);
    }
    if (!program.labels.has(start)) {
      throw new EngineError('label-unknown', `入口标签不存在："${start}"`, 0);
    }

    this.vmState = createState();
    this.vm = new ClifeVm(program, this.vmState);
    this.bookmarks = [];
    this.warnings = [];

    await this.host.text.applySettings(this.settings);
    await this.enter(start);

    return { entry: start, labels: program.order, warnings: this.getWarnings() };
  }

  /** 设定资源根目录（作品文件所在目录）。由宿主的适配器决定如何拼路径。 */
  setBaseDir(dir: string): void {
    this.baseDir = dir;
  }

  getWarnings(): readonly Warning[] {
    return this.warnings;
  }

  getLabelCount(): number {
    return this.program?.order.length ?? 0;
  }

  getLabels(): readonly string[] {
    return this.program?.order ?? [];
  }

  getCurrentLabel(): string {
    return this.currentLabel;
  }

  getState(): ReaderState {
    return this.state;
  }

  getChoices(): readonly FrameChoice[] {
    return this.frame?.choices ?? [];
  }

  getSettings(): ReaderSettings {
    return { ...this.settings };
  }

  getPageCount(): number {
    return this.pages.length;
  }

  getPageIndex(): number {
    return this.pageIndex;
  }

  // ---------------------------------------------------------------- 进入一场

  private async enter(labelName: string): Promise<void> {
    if (this.vm === null) {
      throw new EngineError('reader-not-loaded', '还没有加载任何作品', 0);
    }

    const frame = this.vm.run(labelName);
    this.frame = frame;
    this.currentLabel = frame.label;
    this.paragraphs = frame.paragraphs;

    await this.checkResources(frame);

    const text = frame.paragraphs.join('\n\n');
    this.pages = await this.host.text.paginate(text, this.settings);
    if (this.pages.length === 0) {
      this.pages = [''];
    }
    this.pageIndex = 0;
    this.state = frame.choices.length > 0 ? 'awaiting-choice' : frame.ended ? 'ended' : 'reading';

    await this.playSceneMedia(frame);
  }

  /**
   * 资源检查：声明了但缺失 / 打不开 → 只警告。
   * 这是作者自测承担的范围，引擎不拦。
   */
  private async checkResources(frame: Frame): Promise<void> {
    for (const resource of frame.resources) {
      const full = this.host.files.resolve(this.baseDir, resource.path);
      const exists = await this.host.files.exists(full);
      if (!exists) {
        this.warnings.push({
          kind: 'resource-missing',
          message: `标签 "${frame.label}" 声明了 ${resource.mediaType} 资源但文件不存在：${resource.path}（继续加载）`,
          line: 0,
        });
      }
    }

    // 声明了某类媒体，但这一场没有对应资源 → 提示，不阻断。
    const used = new Set<MediaType>(frame.resources.map((item) => item.mediaType));
    for (const declared of frame.media) {
      if (declared === 'text') {
        continue;
      }
      if (!used.has(declared)) {
        this.warnings.push({
          kind: 'media-type-unused',
          message: `标签 "${frame.label}" 声明了 ${declared} 类型，但这一场没有 ${declared} 资源`,
          line: 0,
        });
      }
    }
  }

  private async playSceneMedia(frame: Frame): Promise<void> {
    for (const resource of frame.resources) {
      const full = this.host.files.resolve(this.baseDir, resource.path);
      if (!(await this.host.files.exists(full))) {
        continue;
      }
      if (resource.mediaType === 'audio') {
        await this.host.audio.load(full);
        await this.host.audio.play();
      } else if (resource.mediaType === 'video') {
        await this.host.video.load(full);
        await this.host.video.play();
      } else if (resource.mediaType === 'image') {
        try {
          await this.host.images.decode(full);
        } catch {
          this.warnings.push({
            kind: 'resource-missing',
            message: `图片解码失败：${resource.path}（继续加载）`,
            line: 0,
          });
        }
      }
    }
  }

  // ---------------------------------------------------------------- 翻页

  currentFrame(): ScreenFrame {
    if (this.frame === null) {
      throw new EngineError('reader-not-loaded', '还没有加载任何作品', 0);
    }

    const pageText = this.pages[this.pageIndex] ?? '';
    const lines = pageText === '' ? [] : pageText.split('\n');

    const choices =
      this.pageIndex === this.pages.length - 1 ? this.frame.choices.map((choice) => choice.text) : [];

    const bookmarkMark = this.bookmarks.includes(this.currentLabel) ? '★ ' : '';

    return {
      title: 'ECLive',
      label: this.currentLabel,
      lines,
      pageIndex: this.pageIndex,
      pageCount: this.pages.length,
      choices,
      footer: `${bookmarkMark}第 ${this.pageIndex + 1} / ${this.pages.length} 页　字号 ${this.settings.fontSize}　空格翻页　1-9 选项　B 书签`,
    };
  }

  nextPage(): boolean {
    if (this.pageIndex + 1 < this.pages.length) {
      this.pageIndex += 1;
      return true;
    }
    return false;
  }

  prevPage(): boolean {
    if (this.pageIndex > 0) {
      this.pageIndex -= 1;
      return true;
    }
    return false;
  }

  /** 在最后一页按确认：有选项就等选，没选项就顺序往下走。 */
  async advance(): Promise<void> {
    if (this.nextPage()) {
      return;
    }
    if (this.getChoices().length > 0) {
      return;
    }
    const next = this.frame?.next ?? null;
    if (next !== null) {
      await this.enter(next);
    }
  }

  async choose(index: number): Promise<void> {
    const choice = this.frame?.choices[index];
    if (choice === undefined) {
      throw new EngineError('clife-runtime', `没有第 ${index + 1} 个选项`, 0);
    }
    await this.enter(choice.target);
  }

  /** 直接跳到某个标签（调试/手动跳转用）。 */
  async goTo(labelName: string): Promise<void> {
    if (this.program === null || !this.program.labels.has(labelName)) {
      throw new EngineError('label-unknown', `跳转到未声明的标签："${labelName}"`, 0);
    }
    await this.enter(labelName);
  }

  // ---------------------------------------------------------------- 设置 / 书签 / 存档

  async applySettings(patch: Partial<ReaderSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    await this.host.text.applySettings(this.settings);
    const text = this.paragraphs.join('\n\n');
    this.pages = await this.host.text.paginate(text, this.settings);
    if (this.pages.length === 0) {
      this.pages = [''];
    }
    this.pageIndex = Math.min(this.pageIndex, this.pages.length - 1);
  }

  toggleBookmark(): boolean {
    const has = this.bookmarks.includes(this.currentLabel);
    this.bookmarks = has
      ? this.bookmarks.filter((name) => name !== this.currentLabel)
      : [...this.bookmarks, this.currentLabel];
    return !has;
  }

  getBookmarks(): readonly string[] {
    return this.bookmarks;
  }

  getVariables(): Readonly<Record<string, ClifeValue>> {
    return { ...this.vmState.variables };
  }

  saveProgress(): ReaderProgress {
    return {
      format: 1,
      label: this.currentLabel,
      pageIndex: this.pageIndex,
      variables: { ...this.vmState.variables },
      marks: [...this.vmState.marks],
      bookmarks: [...this.bookmarks],
      settings: { ...this.settings },
    };
  }

  async restoreProgress(progress: ReaderProgress): Promise<void> {
    if (progress.format !== 1) {
      throw new EngineError('save-invalid', `存档格式不认识：${String(progress.format)}`, 0);
    }
    if (this.program === null) {
      throw new EngineError('reader-not-loaded', '读档前要先加载作品', 0);
    }
    if (!this.program.labels.has(progress.label)) {
      throw new EngineError('save-invalid', `存档里的标签在这部作品里不存在："${progress.label}"`, 0);
    }

    this.vmState = {
      variables: { ...progress.variables },
      marks: new Set(progress.marks),
    };
    this.vm = new ClifeVm(this.program, this.vmState);
    this.bookmarks = [...progress.bookmarks];
    this.settings = { ...progress.settings };
    await this.host.text.applySettings(this.settings);

    await this.enter(progress.label);
    this.pageIndex = Math.min(progress.pageIndex, this.pages.length - 1);
  }
}
