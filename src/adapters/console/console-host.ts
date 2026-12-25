// 控制台宿主：没有真实 GUI 时能在终端里读小说。
// 只负责把 ScreenFrame 打到 stdout、把键盘输入转成 WindowEvent 对应的动作。
// 真实窗口（SDL / GLFW / 以后 Electron）另写适配器，不要改这里以外的核心。

import type { IHost } from '../../core/interfaces.ts';
import type { ClifeValue, MediaType } from '../../core/types.ts';
import { MemoryHost } from '../memory/memory-host.ts';
import { paginateByChars } from '../common/paginate.ts';

export class ConsoleHost implements IHost {
  readonly text = {
    current: null as string | null,
    applySettings: async (): Promise<void> => {},
    paginate: async (text: string, settings: Parameters<typeof paginateByChars>[1]) => paginateByChars(text, settings),
  };

  readonly window = {
    open: async (): Promise<void> => {},
    close: async (): Promise<void> => {},
    show: async (): Promise<void> => {},
    onEvent: (): void => {},
  };

  readonly audio: IHost['audio'];

  readonly video: IHost['video'];

  readonly images: IHost['images'];

  readonly files: IHost['files'];

  private readonly volumes: Record<MediaType, number> = { text: 0, audio: 1, video: 1, image: 0 };

  private readonly silent = new MemoryHost();

  constructor() {
    this.audio = {
      load: async (path) => {
        console.log(`[audio] load ${path}`);
      },
      play: async () => {
        console.log('[audio] play');
      },
      pause: async () => {
        console.log('[audio] pause');
      },
      stop: async () => {
        console.log('[audio] stop');
      },
      setVolume: async (value) => {
        this.volumes.audio = value;
      },
    };

    this.video = {
      load: async (path) => {
        console.log(`[video] load ${path}`);
      },
      play: async () => {
        console.log('[video] play');
      },
      pause: async () => {
        console.log('[video] pause');
      },
      stop: async () => {
        console.log('[video] stop');
      },
    };

    this.images = {
      decode: async () => this.silent.images.decode('inline'),
    };

    this.files = {
      readText: async (path) => this.silent.files.readText(path),
      exists: async () => true,
      resolve: (baseDir, relative) => `${baseDir}/${relative}`,
    };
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
