// 真实文件系统适配器：读作品文本、判断资源是否存在。
// 资源不存在只返回 false，由阅读器降级成警告——所以这里不要抛错。

import { readFile, stat } from 'node:fs/promises';

import type { IFileSystem } from '../../core/interfaces.ts';

export class NodeFileSystem implements IFileSystem {
  async readText(path: string): Promise<string> {
    return readFile(path, 'utf8');
  }

  async exists(path: string): Promise<boolean> {
    try {
      const info = await stat(path);
      return info.isFile();
    } catch {
      return false;
    }
  }
}
