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
    const lines = this.wrap(text, settings);
    const lineHeight = settings.fontSize * settings.lineHeight;
    const available =
      this.viewport.height - LAYOUT_BOX.padTop - LAYOUT_BOX.padBottom - LAYOUT_BOX.choiceReserve;
    const linesPerPage = Math.max(1, Math.floor(available / lineHeight));

    if (lines.length === 0) {
      return [''];
    }

    const pages: string[] = [];
    for (let i = 0; i < lines.length; i += linesPerPage) {
      pages.push(lines.slice(i, i + linesPerPage).join('\n'));
    }
    return pages;
  }

  /** 断行：中文按字断，英文尽量在空格处断，超长单词才硬切。 */
  wrap(text: string, settings: ReaderSettings = this.settings): string[] {
    this.measurer.setFont(settings);
    const maxWidth = this.viewport.width - LAYOUT_BOX.padX * 2;
    const output: string[] = [];

    for (const paragraph of text.split('\n')) {
      if (paragraph === '') {
        output.push('');
        continue;
      }

      let line = '';
      let lastSpace = -1;

      for (const ch of [...paragraph]) {
        const candidate = line + ch;
        if (line !== '' && this.measurer.width(candidate) > maxWidth) {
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
    }

    return output;
  }

  getSettings(): ReaderSettings {
    return { ...this.settings };
  }
}
