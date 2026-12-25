// 真实文件系统适配器：读作品文本、判断资源是否存在。
// 资源不存在只返回 false，由阅读器降级成警告——所以这里不要抛错。

import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { IFileSystem } from '../../core/interfaces.ts';

export class NodeFileSystem implements IFileSystem {
  async readText(path: string): Promise<string> {
    return readFile(path, 'utf8');
  }

  resolve(baseDir: string, relative: string): string {
    // 用 path.join 而不是手写分隔符：Windows 反斜杠、Linux 正斜杠都由平台自己决定。
    return join(baseDir, ...relative.split('/'));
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
