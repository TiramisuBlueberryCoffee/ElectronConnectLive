// 自写的最小运行声明：ECLive 第一阶段零第三方依赖，不引入 @types/node。
// 只声明真正用到的 Node 能力，不把整个 Node 类型面摊进项目。
// 注意：本文件不能写 `export {}`，否则下面的 declare module 会变成模块增强而不是全局声明。

declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>;
  export function readdir(path: string): Promise<string[]>;
}

declare var console: {
  log(...args: unknown[]): void;
  error(...args: unknown[]): void;
};

declare var process: {
  exitCode: number | undefined;
  exit(code?: number): never;
};

interface ImportMeta {
  readonly url: string;
}
