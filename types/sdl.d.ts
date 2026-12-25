// @kmamal/sdl 没有自带类型声明，这里只声明 ECLive 用到的一小部分。
// 目的：让适配器在 strict 下能被 tsc 检查，而不是靠 any 混过去。

declare module '@kmamal/sdl' {
  export type SdlWindow = {
    readonly pixelWidth: number;
    readonly pixelHeight: number;
    readonly id: number;
    render(
      width: number,
      height: number,
      stride: number,
      format: 'rgba32',
      buffer: Buffer,
    ): void;
    setTitle(title: string): void;
    destroy(): void;
    on(event: 'close', listener: () => void): void;
    on(event: 'keyDown', listener: (event: KeyEvent) => void): void;
  };

  export type KeyEvent = {
    readonly key: string;
    readonly scancode: string;
    readonly repeat: boolean;
  };

  const sdl: {
    video: {
      createWindow(options: {
        title?: string;
        width?: number;
        height?: number;
        resizable?: boolean;
      }): SdlWindow;
    };
    keyboard: {
      getKey(scancode: number): string | null;
      getScancode(key: string): number;
    };
  };

  export default sdl;
}
