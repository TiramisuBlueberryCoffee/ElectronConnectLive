// 各适配器共用的分页实现。
// 第一阶段按“字符数”分页，中文按码点算，够用且结果稳定；
// 真接排版库后，这个函数会被 ITextRenderer 的实现替换，核心不用改。

import type { ReaderSettings } from '../../core/types.ts';

export function paginateByChars(text: string, settings: ReaderSettings): readonly string[] {
  const limit = Math.max(1, Math.floor(settings.charsPerPage));
  const normalized = text.replace(/\r\n/g, '\n').trim();

  if (normalized === '') {
    return [''];
  }

  const paragraphs = normalized.split('\n');
  const pages: string[] = [];
  let buffer: string[] = [];
  let used = 0;

  const pushPage = (): void => {
    if (buffer.length > 0) {
      pages.push(buffer.join('\n'));
      buffer = [];
      used = 0;
    }
  };

  for (const paragraph of paragraphs) {
    const chars = [...paragraph];
    const cost = chars.length + (buffer.length > 0 ? 1 : 0);

    if (used + cost <= limit) {
      buffer.push(paragraph);
      used += cost;
      continue;
    }

    pushPage();

    if (chars.length <= limit) {
      buffer.push(paragraph);
      used = chars.length;
      continue;
    }

    // 单段比一页还长：按字符硬切，不丢字。
    let cursor = 0;
    while (cursor < chars.length) {
      const slice = chars.slice(cursor, cursor + limit).join('');
      if (chars.length - cursor <= limit) {
        buffer.push(slice);
        used = [...slice].length;
      } else {
        pages.push(slice);
      }
      cursor += limit;
    }
  }

  pushPage();
  return pages.length === 0 ? [''] : pages;
}
