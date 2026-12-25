// 内存宿主：给测试和无窗口环境用。
// 它实现了 IHost，但没有任何真实窗口/声音/画面——不是播放器，只是记录调用。

import type {
  DecodedImage,
  IAudioPlayer,
  IFileSystem,
  IHost,
  IImageDecoder,
  ITextRenderer,
  IVideoPlayer,
  IWindow,
  ScreenFrame,
  WindowEvent,
} from '../../core/interfaces.ts';
import type { ClifeValue, MediaType, ReaderSettings } from '../../core/types.ts';
import { paginateByChars } from '../common/paginate.ts';

export type HostLog = {
  readonly kind: string;
  readonly detail: string;
};

export class MemoryTextRenderer implements ITextRenderer {
  private settings: ReaderSettings | null = null;

  async applySettings(settings: ReaderSettings): Promise<void> {
    this.settings = { ...settings };
  }

  async paginate(text: string, settings: ReaderSettings): Promise<readonly string[]> {
    this.settings = { ...settings };
    return paginateByChars(text, settings);
  }

  getSettings(): ReaderSettings | null {
    return this.settings;
  }
}

export class MemoryWindow implements IWindow {
  private handler: ((event: WindowEvent) => void) | null = null;

  frames: ScreenFrame[] = [];

  opened = false;

  async open(): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
  }

  async show(frame: ScreenFrame): Promise<void> {
    this.frames.push(frame);
  }

  onEvent(handler: (event: WindowEvent) => void): void {
    this.handler = handler;
  }

  pushEvent(event: WindowEvent): void {
    this.handler?.(event);
  }

  get lastFrame(): ScreenFrame | null {
    return this.frames[this.frames.length - 1] ?? null;
  }
}

export class MemoryAudio implements IAudioPlayer {
  readonly log: string[] = [];

  current: string | null = null;

  volume = 1;

  async load(path: string): Promise<void> {
    this.current = path;
    this.log.push(`load:${path}`);
  }

  async play(): Promise<void> {
    this.log.push('play');
  }

  async pause(): Promise<void> {
    this.log.push('pause');
  }

  async stop(): Promise<void> {
    this.log.push('stop');
  }

  async setVolume(volume: number): Promise<void> {
    this.volume = volume;
    this.log.push(`volume:${volume}`);
  }
}

export class MemoryVideo implements IVideoPlayer {
  readonly log: string[] = [];

  current: string | null = null;

  async load(path: string): Promise<void> {
    this.current = path;
    this.log.push(`load:${path}`);
  }

  async play(): Promise<void> {
    this.log.push('play');
  }

  async pause(): Promise<void> {
    this.log.push('pause');
  }

  async stop(): Promise<void> {
    this.log.push('stop');
  }
}

export class MemoryImages implements IImageDecoder {
  readonly log: string[] = [];

  async decode(path: string): Promise<DecodedImage> {
    this.log.push(`decode:${path}`);
    return { width: 1, height: 1, pixels: new Uint8Array([0, 0, 0, 255]) };
  }
}

export class MemoryFiles implements IFileSystem {
  private readonly files = new Map<string, string>();

  set(path: string, content: string): void {
    this.files.set(path, content);
  }

  async readText(path: string): Promise<string> {
    return this.files.get(path) ?? '';
  }

  resolve(baseDir: string, relative: string): string {
    // 内存宿主不碰真实磁盘，内部统一用正斜杠当键。
    const joined = `${baseDir}/${relative}`.replace(/\/+/g, '/');
    return joined.replace(/\/$/, '');
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(path);
  }
}

export class MemoryHost implements IHost {
  readonly window: MemoryWindow;

  readonly text: MemoryTextRenderer;

  readonly audio: MemoryAudio;

  readonly video: MemoryVideo;

  readonly images: MemoryImages;

  readonly files: MemoryFiles;

  private readonly volumes: Record<MediaType, number> = { text: 0, audio: 1, video: 1, image: 0 };

  constructor() {
    this.window = new MemoryWindow();
    this.text = new MemoryTextRenderer();
    this.audio = new MemoryAudio();
    this.video = new MemoryVideo();
    this.images = new MemoryImages();
    this.files = new MemoryFiles();
  }

  volume(type: MediaType): number {
    return this.volumes[type];
  }

  setVolume(type: MediaType, value: number): void {
    this.volumes[type] = value;
  }

  variablesSnapshot(): Readonly<Record<string, ClifeValue>> {
    return {};
  }
}
