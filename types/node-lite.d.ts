// 自写的最小运行声明：ECLive 不引入 @types/node。
// 只声明真正用到的 Node 能力，不把整个 Node 类型面摊进项目。
// 注意：本文件不能写 `export {}`，否则下面的 declare module 会变成模块增强而不是全局声明。

declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>;
  export function readdir(path: string): Promise<string[]>;
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<void>;
  export function writeFile(path: string, data: string | Uint8Array, encoding?: 'utf8'): Promise<void>;
  export function stat(path: string): Promise<{ isFile(): boolean }>;
}

declare module 'node:path' {
  export function join(...parts: string[]): string;
  export function dirname(path: string): string;
  export function basename(path: string): string;
  export function resolve(...parts: string[]): string;
  export function isAbsolute(path: string): boolean;
  export const sep: string;
}

declare var console: {
  log(...args: unknown[]): void;
  error(...args: unknown[]): void;
};

declare var process: {
  readonly argv: string[];
  exitCode: number | undefined;
  exit(code?: number): never;
};

declare class Buffer extends Uint8Array {
  static from(data: ArrayBuffer | Uint8Array, byteOffset?: number, length?: number): Buffer;
}

interface ImportMeta {
  readonly url: string;
}
