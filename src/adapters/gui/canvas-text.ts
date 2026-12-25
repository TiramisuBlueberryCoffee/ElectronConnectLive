// 真实排版：用 @napi-rs/canvas 的字体度量做断行与分页。
// 这一段是“字号/行距/字体真的生效”的地方，替换掉按字符数硬切的占位实现。

import { createCanvas } from '@napi-rs/canvas';

import type { ITextRenderer } from '../../core/interfaces.ts';
import type { ReaderSettings } from '../../core/types.ts';

export type Viewport = {
  readonly width: number;
  readonly height: number;
};

export const LAYOUT_BOX = {
  padX: 72,
  padTop: 96,
  padBottom: 96,
  /** 给选项区预留的高度，分页时一直扣掉，保证最后一页不会和选项重叠。 */
  choiceReserve: 132,
} as const;

const FAMILY_MAP: Readonly<Record<string, string>> = {
  'default-serif': '"Noto Serif CJK SC", "AR PL UMing CN", serif',
  'default-sans': '"Noto Sans CJK SC", sans-serif',
};

export function resolveFontFamily(family: string): string {
  return FAMILY_MAP[family] ?? `"${family}", serif`;
}

/** 画字和量字共用的测量器，避免两套逻辑导致“量的宽度和画的宽度不一致”。 */
export class TextMeasurer {
  private readonly ctx;

  constructor() {
    const canvas = createCanvas(8, 8);
    const ctx = canvas.getContext('2d');
    this.ctx = ctx;
  }

  setFont(settings: ReaderSettings): void {
    this.ctx.font = `${settings.fontSize}px ${resolveFontFamily(settings.fontFamily)}`;
  }

  width(text: string): number {
    return this.ctx.measureText(text).width;
  }
}

// 避头尾规则用到的字符：不允许出现在行首 / 不允许留在行尾。
const NO_START = '。，、；：！？）》」』】”’…—·%';
const NO_END = '（《「『【“‘';

// 孤行控制：一段至少要有这么多行落在上一页，否则整段推到下一页。
const MIN_LINES_PER_PAGE = 2;

/** 把一段正文按“宽度断行 + 高度分页”排成每页若干行。 */

export class CanvasTextRenderer implements ITextRenderer {
  private readonly viewport: Viewport;

  private readonly measurer = new TextMeasurer();

  private settings: ReaderSettings;

  constructor(viewport: Viewport, settings: ReaderSettings) {
    this.viewport = viewport;
    this.settings = { ...settings };
  }

  async applySettings(settings: ReaderSettings): Promise<void> {
    this.settings = { ...settings };
  }

  async paginate(text: string, settings: ReaderSettings): Promise<readonly string[]> {
    this.settings = { ...settings };
    const blocks = this.wrapBlocks(text, settings);
    const lineHeight = settings.fontSize * settings.lineHeight;
    const available =
      this.viewport.height - LAYOUT_BOX.padTop - LAYOUT_BOX.padBottom - LAYOUT_BOX.choiceReserve;
    const linesPerPage = Math.max(1, Math.floor(available / lineHeight));

    if (blocks.length === 0) {
      return [''];
    }

    const pages: string[] = [];
    let current: string[] = [];

    for (const block of blocks) {
      const remaining = linesPerPage - current.length;

      // 页面剩余高度只够 1 行，而这一段不止 1 行：整段推到下一页，避免页尾吊一行。
      if (current.length > 0 && remaining < Math.min(MIN_LINES_PER_PAGE, block.length)) {
        pages.push(current.join('\n'));
        current = [];
      }

      for (const line of block) {
        if (current.length === linesPerPage) {
          pages.push(current.join('\n'));
          current = [];
        }
        current.push(line);
      }

      if (current.length > 0 && current.length < linesPerPage) {
        current.push('');
      }
    }

    if (current.length > 0) {
      while (current.length > 0 && current[current.length - 1] === '') {
        current.pop();
      }
      pages.push(current.join('\n'));
    }

    return pages.length === 0 ? [''] : pages;
  }

  /** 按段落切行：每个段落一组行，分页时才能做孤行控制。 */
  wrapBlocks(text: string, settings: ReaderSettings = this.settings): string[][] {
    return text
      .split('\n')
      .filter((paragraph) => paragraph !== '')
      .map((paragraph) => this.wrapParagraph(paragraph, settings));
  }

  /** 断行：中文按字断，英文尽量在空格处断，超长单词才硬切，并做避头尾。 */
  wrap(text: string, settings: ReaderSettings = this.settings): string[] {
    // 空段落保留成空行：分段之间的留白是正文的一部分，不能被过滤掉。
    return text
      .split('\n')
      .map((paragraph) => (paragraph === '' ? [''] : this.wrapParagraph(paragraph, settings)))
      .flat();
  }

  private wrapParagraph(paragraph: string, settings: ReaderSettings): string[] {
    this.measurer.setFont(settings);
    const maxWidth = this.viewport.width - LAYOUT_BOX.padX * 2;
    const output: string[] = [];
    let line = '';
    let lastSpace = -1;

    for (const ch of [...paragraph]) {
      const candidate = line + ch;
      if (line !== '' && this.measurer.width(candidate) > maxWidth) {
        // 避头尾：句号引号这类不允许出现在行首的字符，宁可让这一行稍微超一点，
        // 也不要把标点甩到下一行开头；开引号开括号则一起带到下一行。
        if (NO_START.includes(ch)) {
          output.push(line + ch);
          line = '';
          lastSpace = -1;
          continue;
        }

        const tail = [...line].at(-1) ?? '';
        if (NO_END.includes(tail)) {
          output.push([...line].slice(0, -1).join(''));
          line = tail + ch;
          lastSpace = -1;
          continue;
        }

        if (lastSpace > 0 && /[A-Za-z0-9]/.test(ch)) {
          output.push(line.slice(0, lastSpace));
          line = line.slice(lastSpace + 1) + ch;
        } else {
          output.push(line);
          line = ch;
        }
        lastSpace = -1;
        continue;
      }
      line = candidate;
      if (ch === ' ') {
        lastSpace = line.length - 1;
      }
    }

    if (line !== '') {
      output.push(line);
    }
    return output;
  }

  getSettings(): ReaderSettings {
    return { ...this.settings };
  }
}
