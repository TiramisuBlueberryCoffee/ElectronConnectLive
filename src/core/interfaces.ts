// ECLive 抽象接口层。
//
// 核心只认识这里定义的接口，不认识 SDL、GLFW、某个 npm 排版库、也不认识 Electron。
// 将来换宿主，只是新写一个实现 IHost 的适配器，核心一行不改。
// 所有跨层数据都是本项目的普通对象，不把第三方对象/句柄往核心传。

import type { ClifeValue, MediaType, ReaderSettings } from './types.ts';

/** 屏幕上的一帧：阅读器把“该显示什么”交出去，由适配器决定怎么画。 */
export type ScreenFrame = {
  readonly title: string;
  readonly label: string;
  readonly lines: readonly string[];
  readonly pageIndex: number;
  readonly pageCount: number;
  readonly choices: readonly string[];
  readonly footer: string;
  /** 当前场景是否已加书签，页眉的小星标用它。 */
  readonly bookmarked: boolean;
};

export type WindowEvent =
  | { readonly type: 'key'; readonly key: string }
  | { readonly type: 'select'; readonly index: number }
  | { readonly type: 'close' };

/** 窗口：只负责生命周期、呈现、事件。 */
export interface IWindow {
  open(title: string): Promise<void>;
  close(): Promise<void>;
  show(frame: ScreenFrame): Promise<void>;
  onEvent(handler: (event: WindowEvent) => void): void;
}

/** 排版：把正文切成页。真实实现可以换成任意排版库。 */
export interface ITextRenderer {
  applySettings(settings: ReaderSettings): Promise<void>;
  paginate(text: string, settings: ReaderSettings): Promise<readonly string[]>;
}

export interface IAudioPlayer {
  load(path: string): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  setVolume(volume: number): Promise<void>;
}

export interface IVideoPlayer {
  load(path: string): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
}

export type DecodedImage = {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
};

export interface IImageDecoder {
  decode(path: string): Promise<DecodedImage>;
}

/**
 * 文件系统：作品文件与资源读取。
 * exists 用于把“资源缺失”降级成警告，而不是让加载失败。
 */
export interface IFileSystem {
  readText(path: string): Promise<string>;
  exists(path: string): Promise<boolean>;
  /**
   * 把作品里的相对资源路径解析成宿主可用的路径。
   * 放在适配器里做，核心就用不到任何平台的分隔符与盘符规则。
   */
  resolve(baseDir: string, relative: string): string;
}

/** 宿主：一套可替换的实现，Node 适配器 / Electron 适配器都实现它。 */
export interface IHost {
  readonly window: IWindow;
  readonly text: ITextRenderer;
  readonly audio: IAudioPlayer;
  readonly video: IVideoPlayer;
  readonly images: IImageDecoder;
  readonly files: IFileSystem;
  /** 可变状态存这里，方便存档时一次性取走。 */
  volume(type: MediaType): number;
  setVolume(type: MediaType, value: number): void;
  /** 引擎回传变量给媒体层做插值等用途时用，第一阶段只读。 */
  variablesSnapshot(): Readonly<Record<string, ClifeValue>>;
}
