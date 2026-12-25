// GUI 宿主：把真实窗口 + 真实排版 + 真实文件系统拼成一套 IHost。
// 音频/视频/图片这一轮不接，用“明确说明未接入”的占位实现，不假装能出声出画。

import type {
  DecodedImage,
  IAudioPlayer,
  IHost,
  IImageDecoder,
  IVideoPlayer,
} from '../../core/interfaces.ts';
import type { ClifeValue, MediaType, ReaderSettings } from '../../core/types.ts';
import { NodeFileSystem } from '../node/fs.ts';
import { CanvasTextRenderer } from './canvas-text.ts';
import { SdlGuiWindow } from './sdl-window.ts';

class PendingAudio implements IAudioPlayer {
  async load(path: string): Promise<void> {
    console.log(`[audio] 未接入真实音频，跳过：${path}`);
  }
  async play(): Promise<void> {}
  async pause(): Promise<void> {}
  async stop(): Promise<void> {}
  async setVolume(): Promise<void> {}
}

class PendingVideo implements IVideoPlayer {
  async load(path: string): Promise<void> {
    console.log(`[video] 未接入真实视频，跳过：${path}`);
  }
  async play(): Promise<void> {}
  async pause(): Promise<void> {}
  async stop(): Promise<void> {}
}

class PendingImages implements IImageDecoder {
  async decode(path: string): Promise<DecodedImage> {
    console.log(`[image] 未接入真实图片解码，跳过：${path}`);
    return { width: 1, height: 1, pixels: new Uint8Array([0, 0, 0, 255]) };
  }
}

export class GuiHost implements IHost {
  readonly window: SdlGuiWindow;

  readonly text: CanvasTextRenderer;

  readonly audio: IAudioPlayer = new PendingAudio();

  readonly video: IVideoPlayer = new PendingVideo();

  readonly images: IImageDecoder = new PendingImages();

  readonly files = new NodeFileSystem();

  private readonly volumes: Record<MediaType, number> = { text: 0, audio: 1, video: 1, image: 0 };

  constructor(settings: ReaderSettings) {
    this.window = new SdlGuiWindow(settings);
    this.text = new CanvasTextRenderer(this.window.viewport(), settings);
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
