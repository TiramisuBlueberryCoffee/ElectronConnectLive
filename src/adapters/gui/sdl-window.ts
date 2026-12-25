// 真实窗口：SDL2 窗口 + Canvas2D 画布。
// 画的流程是：Canvas 上排好版 → 取像素 → 交给 SDL 呈现。
// 这一步之后，“字真的显示在窗口里、键盘真的能翻页”，不再是假适配器。

import { createCanvas } from '@napi-rs/canvas';
import sdl, { type SdlWindow } from '@kmamal/sdl';

import type { IWindow, ScreenFrame, WindowEvent } from '../../core/interfaces.ts';
import type { ReaderSettings } from '../../core/types.ts';
import { CanvasTextRenderer, type Viewport } from './canvas-text.ts';
import { paintFrame } from './paint.ts';

export type SdlWindowOptions = {
  readonly width?: number;
  readonly height?: number;
  readonly title?: string;
};

export class SdlGuiWindow implements IWindow {
  private readonly options: Required<SdlWindowOptions>;

  private window: SdlWindow | null = null;

  private canvas = createCanvas(1, 1);

  private ctx = this.canvas.getContext('2d');

  private settings: ReaderSettings;

  private text: CanvasTextRenderer;

  private handlers: ((event: WindowEvent) => void)[] = [];

  private queue: WindowEvent[] = [];

  private waiters: ((event: WindowEvent) => void)[] = [];

  /** 当前画面：方向键移动选项时要在窗口内部重绘，所以留一份。 */
  private lastFrame: ScreenFrame | null = null;

  /** 选项高亮下标；-1 表示没有高亮。 */
  private selected = -1;

  constructor(settings: ReaderSettings, options: SdlWindowOptions = {}) {
    this.settings = { ...settings };
    this.options = {
      width: options.width ?? 1000,
      height: options.height ?? 700,
      title: options.title ?? 'ECLive',
    };
    this.text = new CanvasTextRenderer(this.viewport(), this.settings);
  }

  viewport(): Viewport {
    return { width: this.options.width, height: this.options.height };
  }

  async open(title = this.options.title): Promise<void> {
    this.window = sdl.video.createWindow({
      title,
      width: this.options.width,
      height: this.options.height,
      resizable: false,
    });

    this.canvas = createCanvas(this.window.pixelWidth, this.window.pixelHeight);
    this.ctx = this.canvas.getContext('2d');

    this.window.on('close', () => {
      this.dispatch({ type: 'close' });
    });

    // 键盘事件是挂在窗口上的（sdl.keyboard 只有 keymapChange）。
    this.window.on('keyDown', (event) => {
      if (event.repeat) {
        return;
      }
      this.handleKey(event.key);
    });
  }

  async close(): Promise<void> {
    this.window?.destroy();
    this.window = null;
  }

  async show(frame: ScreenFrame): Promise<void> {
    this.lastFrame = frame;
    // 选项换了就重置高亮，避免“上一场选到第 3 项、下一场只有 2 项”时高亮跑丢。
    if (frame.choices.length === 0) {
      this.selected = -1;
    } else if (this.selected < 0 || this.selected >= frame.choices.length) {
      this.selected = 0;
    }
    this.repaint();
  }

  /** 当前高亮的选项下标（没有选项时是 -1）。 */
  selectedChoice(): number {
    return this.selected;
  }

  onEvent(handler: (event: WindowEvent) => void): void {
    this.handlers.push(handler);
  }

  /** 等下一条输入；测试和 --shot 模式也走这里，避免两套逻辑。 */
  nextEvent(): Promise<WindowEvent> {
    const queued = this.queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    return new Promise<WindowEvent>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  /** 程序化投递事件（无头验证用，跟真人按键走同一条通路）。 */
  pushEvent(event: WindowEvent): void {
    this.dispatch(event);
  }

  /** 把当前画面存成 PNG，用来确认“真的画出来了”。 */
  async savePng(path: string): Promise<void> {
    const data = await this.canvas.encode('png');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path, data);
  }

  setSettings(settings: ReaderSettings): void {
    this.settings = { ...settings };
    this.text.applySettings(settings);
    this.repaint();
  }

  // ---------------------------------------------------------------- 绘制

  private repaint(): void {
    const frame = this.lastFrame;
    if (frame === null) {
      return;
    }
    paintFrame(this.ctx, {
      frame,
      settings: this.settings,
      viewport: this.viewport(),
      selected: this.selected,
    });
    this.present();
  }

  /**
   * 键盘分派。
   * 只有“这一页真的有选项”时，方向键和 Enter 才走选项；否则 Enter 就是翻页。
   * 这样读正文时不会被选项抢走回车。
   */
  private handleKey(key: string): void {
    const hasChoices = (this.lastFrame?.choices.length ?? 0) > 0;

    if (hasChoices && (key === 'down' || key === 'tab')) {
      this.moveSelection(1);
      return;
    }
    if (hasChoices && (key === 'up' || key === 'tabandshift')) {
      this.moveSelection(-1);
      return;
    }
    if (hasChoices && (key === 'return' || key === 'enter')) {
      this.dispatch({ type: 'select', index: this.selected });
      return;
    }

    if (/^[1-9]$/.test(key) && hasChoices) {
      const index = Number(key) - 1;
      if (index < (this.lastFrame?.choices.length ?? 0)) {
        this.selected = index;
        this.repaint();
        this.dispatch({ type: 'select', index });
      }
      return;
    }

    const mapped = mapKey(key);
    if (mapped !== null) {
      this.dispatch(mapped);
    }
  }

  private moveSelection(delta: number): void {
    const count = this.lastFrame?.choices.length ?? 0;
    if (count === 0) {
      return;
    }
    const current = this.selected < 0 ? 0 : this.selected;
    this.selected = (current + delta + count) % count;
    this.repaint();
  }

  private present(): void {
    const window = this.window;
    if (window === null) {
      return;
    }
    const { width, height } = this.viewport();
    const pixels = this.ctx.getImageData(0, 0, width, height).data;
    // 复制一份到独立 ArrayBuffer，避免 SharedArrayBuffer 与 SDL 的 Buffer 类型不匹配。
    const copy = new Uint8Array(pixels.byteLength);
    copy.set(pixels);
    const buffer = Buffer.from(copy.buffer as ArrayBuffer);
    window.render(width, height, width * 4, 'rgba32', buffer);
  }

  private dispatch(event: WindowEvent): void {
    const waiter = this.waiters.shift();
    if (waiter !== undefined) {
      waiter(event);
      return;
    }
    this.queue.push(event);
    for (const handler of this.handlers) {
      handler(event);
    }
  }
}

function mapKey(key: string): WindowEvent | null {
  if (key === 'space' || key === 'right' || key === 'pagedown') {
    return { type: 'key', key: 'next' };
  }
  if (key === 'left' || key === 'backspace') {
    return { type: 'key', key: 'prev' };
  }
  if (key === 'escape' || key === 'q') {
    return { type: 'key', key: 'quit' };
  }
  if (key === 'b') {
    return { type: 'key', key: 'bookmark' };
  }
  if (key === '=' || key === 'plus') {
    return { type: 'key', key: 'font-bigger' };
  }
  if (key === '-' || key === 'underscore') {
    return { type: 'key', key: 'font-smaller' };
  }
  return null;
}
