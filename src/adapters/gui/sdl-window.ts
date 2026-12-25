// 真实窗口：SDL2 窗口 + Canvas2D 画布。
// 画的流程是：Canvas 上排好版 → 取像素 → 交给 SDL 呈现。
// 这一步之后，“字真的显示在窗口里、键盘真的能翻页”，不再是假适配器。

import { createCanvas } from '@napi-rs/canvas';
import sdl, { type SdlWindow } from '@kmamal/sdl';

import type { IWindow, ScreenFrame, WindowEvent } from '../../core/interfaces.ts';
import type { ReaderSettings } from '../../core/types.ts';
import { CanvasTextRenderer, LAYOUT_BOX, resolveFontFamily, type Viewport } from './canvas-text.ts';

const COLORS = {
  bg: '#16151a',
  paper: '#1e1d23',
  text: '#e9e4d9',
  dim: '#8a8175',
  accent: '#c9a227',
  choiceBg: '#26242c',
  choiceBorder: '#4a4552',
} as const;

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
      const mapped = mapKey(event.key);
      if (mapped !== null) {
        this.dispatch(mapped);
      }
    });
  }

  async close(): Promise<void> {
    this.window?.destroy();
    this.window = null;
  }

  async show(frame: ScreenFrame): Promise<void> {
    this.paint(frame);
    this.present();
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
  }

  // ---------------------------------------------------------------- 绘制

  private paint(frame: ScreenFrame): void {
    const { width, height } = this.viewport();
    const ctx = this.ctx;

    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);

    // 阅读区背景
    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(0, 56, width, height - 56);

    // 顶部：标签 + 媒体类型
    ctx.fillStyle = COLORS.dim;
    ctx.font = `14px ${resolveFontFamily(this.settings.fontFamily)}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(frame.label, LAYOUT_BOX.padX, 28);

    ctx.textAlign = 'right';
    ctx.fillText(`${frame.pageIndex + 1} / ${frame.pageCount}`, width - LAYOUT_BOX.padX, 28);
    ctx.textAlign = 'left';

    // 正文
    ctx.fillStyle = COLORS.text;
    ctx.font = `${this.settings.fontSize}px ${resolveFontFamily(this.settings.fontFamily)}`;
    ctx.textBaseline = 'top';

    const lineHeight = this.settings.fontSize * this.settings.lineHeight;
    const wrapped = this.text.wrap(frame.lines.join('\n'), this.settings);
    let y = LAYOUT_BOX.padTop;
    for (const line of wrapped) {
      ctx.fillText(line, LAYOUT_BOX.padX, y);
      y += lineHeight;
    }

    // 选项
    const choiceTop = height - LAYOUT_BOX.padBottom - LAYOUT_BOX.choiceReserve;
    let choiceY = choiceTop;
    for (const choice of frame.choices) {
      ctx.fillStyle = COLORS.choiceBg;
      ctx.fillRect(LAYOUT_BOX.padX, choiceY, width - LAYOUT_BOX.padX * 2, 36);
      ctx.strokeStyle = COLORS.choiceBorder;
      ctx.strokeRect(LAYOUT_BOX.padX + 0.5, choiceY + 0.5, width - LAYOUT_BOX.padX * 2 - 1, 35);
      ctx.fillStyle = COLORS.text;
      ctx.fillText(choice, LAYOUT_BOX.padX + 16, choiceY + 10);
      choiceY += 44;
    }

    // 底部状态 + 操作提示
    ctx.fillStyle = COLORS.dim;
    ctx.font = `13px ${resolveFontFamily(this.settings.fontFamily)}`;
    ctx.textBaseline = 'bottom';
    ctx.fillText(frame.footer, LAYOUT_BOX.padX, height - 52);

    ctx.fillStyle = COLORS.accent;
    ctx.textAlign = 'right';
    ctx.fillText('空格/→ 翻页   ← 上一页   1-9 选项   B 书签   ESC 退出', width - LAYOUT_BOX.padX, height - 24);
    ctx.textAlign = 'left';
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
  if (key === 'space' || key === 'right' || key === 'return') {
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
  if (/^[1-9]$/.test(key)) {
    return { type: 'select', index: Number(key) - 1 };
  }
  return null;
}
