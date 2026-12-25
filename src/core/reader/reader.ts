// 阅读器：现代阅读器体验的核心。
// 负责分页、翻页、选项、进度、书签、设置，并把该显示的内容整理成 ScreenFrame。
// 它只通过 IHost 与外界打交道，不认识具体窗口库。

import type { IHost, ScreenFrame } from '../interfaces.ts';
import { EngineError, type ClifeValue, type ReaderProgress, type ReaderSettings, type SceneLabel, type Story, type Warning } from '../types.ts';
import { DEFAULT_SETTINGS } from '../types.ts';
import { parseStory } from '../label/parser.ts';

export type ReaderState = 'idle' | 'reading' | 'awaiting-choice' | 'ended';

export class Reader {
  private readonly host: IHost;

  private story: Story | null = null;

  private settings: ReaderSettings = { ...DEFAULT_SETTINGS };

  private currentLabel = '';

  private pages: readonly string[] = [];

  private pageIndex = 0;

  private bookmarks: string[] = [];

  private warnings: Warning[] = [];

  private state: ReaderState = 'idle';

  /** 由宿主侧（Clife VM）交进来的状态，存档时一起存，读档时还给宿主。 */
  private vmVariables: Record<string, ClifeValue> = {};

  private vmMarks: string[] = [];

  constructor(host: IHost) {
    this.host = host;
  }

  // ---------------------------------------------------------------- 加载

  async load(source: string, entry?: string): Promise<void> {
    const parsed = parseStory(source, entry);
    this.story = parsed.story;
    this.warnings = [...parsed.warnings];
    await this.host.text.applySettings(this.settings);
    await this.enter(parsed.story.entry);
  }

  getWarnings(): readonly Warning[] {
    return this.warnings;
  }

  getStory(): Story {
    if (this.story === null) {
      throw new EngineError('reader-not-loaded', '还没有加载任何作品', 0);
    }
    return this.story;
  }

  getState(): ReaderState {
    return this.state;
  }

  // ---------------------------------------------------------------- 场景

  getCurrentScene(): SceneLabel {
    const story = this.getStory();
    const scene = story.scenes.get(this.currentLabel);
    if (scene === undefined) {
      throw new EngineError('label-unknown', `当前标签 "${this.currentLabel}" 不存在`, 0);
    }
    return scene;
  }

  getCurrentLabel(): string {
    return this.currentLabel;
  }

  /** 进入某个标签：分页 + 按类型集合加载媒体。资源缺失只警告。 */
  async enter(label: string): Promise<void> {
    const story = this.getStory();
    const scene = story.scenes.get(label);
    if (scene === undefined) {
      throw new EngineError('label-unknown', `跳转到未声明的标签 "${label}"`, 0);
    }

    // 离开上一个场景时停掉它的媒体，避免模块常驻。
    await this.stopMedia(this.currentLabel);

    this.currentLabel = label;
    this.pageIndex = 0;

    const paginated = await this.host.text.paginate(scene.text, this.settings);
    this.pages = paginated.length === 0 ? [''] : paginated;

    for (const resource of scene.resources) {
      const exists = await this.host.files.exists(resource.path);
      if (!exists) {
        this.warnings.push({
          kind: 'resource-missing',
          message: `资源缺失：${resource.path}（仅警告，继续运行）`,
          line: resource.line,
        });
        continue;
      }

      if (!scene.media.includes(resource.type)) {
        continue;
      }

      if (resource.type === 'audio') {
        await this.host.audio.load(resource.path);
        await this.host.audio.setVolume(this.host.volume('audio'));
        await this.host.audio.play();
      } else if (resource.type === 'video') {
        await this.host.video.load(resource.path);
        await this.host.video.play();
      } else if (resource.type === 'image') {
        await this.host.images.decode(resource.path);
      }
    }

    this.state = scene.choices.length > 0 ? 'awaiting-choice' : 'reading';
    if (scene.next === null && scene.choices.length === 0) {
      this.state = 'ended';
    }
  }

  private async stopMedia(label: string): Promise<void> {
    const story = this.story;
    if (story === null || label === '') {
      return;
    }
    const scene = story.scenes.get(label);
    if (scene === undefined) {
      return;
    }
    if (scene.resources.some((resource) => resource.type === 'audio')) {
      await this.host.audio.stop();
    }
    if (scene.resources.some((resource) => resource.type === 'video')) {
      await this.host.video.stop();
    }
  }

  // ---------------------------------------------------------------- 翻页

  getPageIndex(): number {
    return this.pageIndex;
  }

  getPageCount(): number {
    return this.pages.length;
  }

  getCurrentText(): string {
    return this.pages[this.pageIndex] ?? '';
  }

  isLastPage(): boolean {
    return this.pageIndex >= this.pages.length - 1;
  }

  nextPage(): boolean {
    if (this.isLastPage()) {
      return false;
    }
    this.pageIndex += 1;
    return true;
  }

  prevPage(): boolean {
    if (this.pageIndex === 0) {
      return false;
    }
    this.pageIndex -= 1;
    return true;
  }

  /** 翻到最后一页后继续：有 next 就切场景，有选项就等选择。 */
  async advance(): Promise<boolean> {
    if (!this.isLastPage()) {
      this.nextPage();
      return true;
    }
    const scene = this.getCurrentScene();
    if (scene.next !== null) {
      await this.enter(scene.next);
      return true;
    }
    return false;
  }

  async jumpTo(label: string): Promise<void> {
    await this.enter(label);
  }

  // ---------------------------------------------------------------- 选项

  getChoices(): readonly { text: string; target: string }[] {
    const scene = this.getCurrentScene();
    if (!this.isLastPage()) {
      return [];
    }
    return scene.choices.map((choice) => ({ text: choice.text, target: choice.target }));
  }

  async choose(index: number): Promise<void> {
    const choices = this.getChoices();
    if (choices.length === 0) {
      throw new EngineError('reader-not-loaded', '当前场景没有可选项', 0);
    }
    const choice = choices[index];
    if (choice === undefined) {
      throw new EngineError('reader-not-loaded', `选项下标越界：${index}`, 0);
    }
    await this.enter(choice.target);
  }

  // ---------------------------------------------------------------- 阅读设置

  async applySettings(patch: Partial<ReaderSettings>): Promise<ReaderSettings> {
    this.settings = { ...this.settings, ...patch };
    await this.host.text.applySettings(this.settings);
    // 分页宽度变了，当前场景要重排。
    const scene = this.getStory().scenes.get(this.currentLabel);
    if (scene !== undefined) {
      const page = this.pageIndex;
      const paginated = await this.host.text.paginate(scene.text, this.settings);
      this.pages = paginated.length === 0 ? [''] : paginated;
      this.pageIndex = Math.min(page, this.pages.length - 1);
    }
    return { ...this.settings };
  }

  getSettings(): ReaderSettings {
    return { ...this.settings };
  }

  // ---------------------------------------------------------------- 书签

  toggleBookmark(label = this.currentLabel): boolean {
    const index = this.bookmarks.indexOf(label);
    if (index >= 0) {
      this.bookmarks.splice(index, 1);
      return false;
    }
    this.bookmarks.push(label);
    this.bookmarks.sort();
    return true;
  }

  getBookmarks(): readonly string[] {
    return [...this.bookmarks];
  }

  // ---------------------------------------------------------------- 进度

  /** 把 Clife 的变量与标记交给阅读器，存档时一起落盘。 */
  attachState(variables: Readonly<Record<string, ClifeValue>>, marks: readonly string[]): void {
    this.vmVariables = { ...variables };
    this.vmMarks = [...marks];
  }

  /** 读档后把变量与标记还给宿主，宿主再灌回 VM。 */
  getAttachedState(): { variables: Record<string, ClifeValue>; marks: string[] } {
    return { variables: { ...this.vmVariables }, marks: [...this.vmMarks] };
  }

  /** 只存标签名，不存任何内部编号。 */
  saveProgress(): ReaderProgress {
    return {
      format: 1,
      label: this.currentLabel,
      pageIndex: this.pageIndex,
      variables: { ...this.vmVariables },
      marks: [...this.vmMarks],
      bookmarks: [...this.bookmarks],
      settings: { ...this.settings },
    };
  }

  async loadProgress(progress: ReaderProgress): Promise<void> {
    if (progress.format !== 1) {
      throw new EngineError('save-invalid', `存档格式不支持：${progress.format}`, 0);
    }
    this.bookmarks = [...progress.bookmarks];
    this.settings = { ...progress.settings };
    this.vmVariables = { ...progress.variables };
    this.vmMarks = [...progress.marks];
    await this.host.text.applySettings(this.settings);
    await this.enter(progress.label);
    this.pageIndex = Math.min(Math.max(progress.pageIndex, 0), this.pages.length - 1);
  }

  // ---------------------------------------------------------------- 呈现

  currentFrame(): ScreenFrame {
    const scene = this.getCurrentScene();
    const choices = this.getChoices().map((choice, index) => `${index + 1}. ${choice.text}`);
    const mediaNote = scene.media.length > 1 ? scene.media.join('+') : scene.media[0] ?? 'text';

    return {
      title: this.getStory().entry,
      label: `${this.currentLabel} [${mediaNote}]`,
      lines: this.getCurrentText().split('\n'),
      pageIndex: this.pageIndex,
      pageCount: this.pages.length,
      choices,
      footer: this.bookmarks.includes(this.currentLabel)
        ? `第 ${this.pageIndex + 1} / ${this.pages.length} 页 · 已加书签`
        : `第 ${this.pageIndex + 1} / ${this.pages.length} 页`,
    };
  }
}
