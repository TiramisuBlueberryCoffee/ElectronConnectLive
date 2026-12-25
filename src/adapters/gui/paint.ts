// 绘制：把一帧 ScreenFrame 画到 Canvas2D 上。
//
// 这里只做“画”：算坐标在 layout.ts，颜色字号在 theme.ts。
// 所以它能脱离 SDL 单独跑——测试里直接给一个 canvas 就能验证不崩、且画出来的不是一片空白。

import type { SKRSContext2D } from '@napi-rs/canvas';

import type { ScreenFrame } from '../../core/interfaces.ts';
import type { ReaderSettings } from '../../core/types.ts';
import { resolveFontFamily } from './canvas-text.ts';
import { THEME } from './theme.ts';
import { choiceBoxes, computeGeometry, progressRatio, type Geometry } from './layout.ts';

export type PaintInput = {
  readonly frame: ScreenFrame;
  readonly settings: ReaderSettings;
  readonly viewport: { readonly width: number; readonly height: number };
  /** 当前高亮的选项下标；没有高亮时传 -1。 */
  readonly selected: number;
};

export function paintFrame(ctx: SKRSContext2D, input: PaintInput): Geometry {
  const geometry = computeGeometry(input.viewport.width, input.viewport.height);

  paintBackdrop(ctx, geometry);
  paintHeader(ctx, geometry, input.frame, input.settings);
  paintBody(ctx, geometry, input.frame, input.settings);
  paintChoices(ctx, geometry, input.frame, input.settings, input.selected);
  paintProgress(ctx, geometry, input.frame);
  paintFooter(ctx, geometry, input.frame, input.settings);

  return geometry;
}

// ---------------------------------------------------------------- 背景

function paintBackdrop(ctx: SKRSContext2D, geometry: Geometry): void {
  const { width, height } = geometry;

  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, THEME.window.bgTop);
  base.addColorStop(1, THEME.window.bgBottom);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // 四角压暗：把注意力往中间收，屏幕越大越明显。
  const radius = Math.max(width, height) * 0.78;
  const vignette = ctx.createRadialGradient(width / 2, height * 0.46, radius * 0.28, width / 2, height * 0.46, radius);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, THEME.window.vignette);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // 版心一层极淡的暖光，文字像是坐在纸上而不是浮在黑里。
  ctx.fillStyle = THEME.page.wash;
  ctx.fillRect(geometry.column.x - 28, geometry.column.y - 28, geometry.column.width + 56, geometry.column.height + 56);
}

// ---------------------------------------------------------------- 页眉

function paintHeader(ctx: SKRSContext2D, geometry: Geometry, frame: ScreenFrame, settings: ReaderSettings): void {
  const uiFont = `${THEME.size.label}px ${resolveFontFamily(THEME.font.ui)}`;

  ctx.save();
  ctx.font = uiFont;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // 标签名：小字号 + 拉开字距 + 低对比，它只是坐标，不该抢正文。
  ctx.letterSpacing = '1.6px';
  ctx.fillStyle = frame.bookmarked ? THEME.accent.base : THEME.ink.tertiary;
  ctx.fillText(frame.bookmarked ? `★ ${frame.label}` : frame.label, geometry.column.x, geometry.header.baseline);

  // 页码靠右，跟标签名同色同字号。
  ctx.textAlign = 'right';
  ctx.letterSpacing = '0.6px';
  ctx.fillStyle = THEME.ink.tertiary;
  const pct = Math.round(progressRatio(frame.pageIndex, frame.pageCount) * 100);
  ctx.fillText(`${frame.pageIndex + 1} / ${frame.pageCount}　${pct}%`, geometry.column.x + geometry.column.width, geometry.header.baseline);

  // 一条发丝线，把页眉和正文分开；不用整块底板。
  ctx.letterSpacing = '0px';
  ctx.strokeStyle = THEME.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(geometry.column.x, geometry.header.ruleY + 0.5);
  ctx.lineTo(geometry.column.x + geometry.column.width, geometry.header.ruleY + 0.5);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- 正文

function paintBody(ctx: SKRSContext2D, geometry: Geometry, frame: ScreenFrame, settings: ReaderSettings): void {
  const lineHeight = settings.fontSize * settings.lineHeight;

  ctx.save();
  ctx.font = `${settings.fontSize}px ${resolveFontFamily(settings.fontFamily)}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.ink.primary;

  let y = geometry.column.y;
  for (const line of frame.lines) {
    if (line === '') {
      // 空行是段间距。分页时按整行算（页数才稳定），画的时候只走 0.62 行，
      // 于是视觉上的段间距约 1.1em，接近排版规范里 0.75–1.25em 的区间，不会散架。
      y += lineHeight * 0.62;
      continue;
    }
    ctx.fillText(line, geometry.column.x, y);
    y += lineHeight;
  }
  ctx.restore();
}

// ---------------------------------------------------------------- 选项

function paintChoices(
  ctx: SKRSContext2D,
  geometry: Geometry,
  frame: ScreenFrame,
  settings: ReaderSettings,
  selected: number,
): void {
  if (frame.choices.length === 0) {
    return;
  }

  const boxes = choiceBoxes(geometry, frame.choices.length);
  ctx.save();
  ctx.textBaseline = 'middle';

  for (const box of boxes) {
    const active = box.index === selected;
    const { rect } = box;

    // 卡片底
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, THEME.radius.card);
    ctx.fillStyle = active ? THEME.choice.bgActive : THEME.choice.bg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = active ? THEME.choice.borderActive : THEME.choice.border;
    ctx.stroke();

    // 选中项左侧一条强调竖线，方向感比整块变色更清楚
    if (active) {
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y + 8, 3, rect.height - 16, 2);
      ctx.fillStyle = THEME.accent.base;
      ctx.fill();
    }

    // 序号徽章：圆底 + 数字，键盘 1-9 直选的提示就藏在这里
    ctx.beginPath();
    ctx.arc(box.badge.cx, box.badge.cy, box.badge.r, 0, Math.PI * 2);
    ctx.fillStyle = active ? THEME.accent.soft : 'rgba(255, 255, 255, 0.045)';
    ctx.fill();
    ctx.strokeStyle = active ? THEME.accent.line : THEME.choice.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `12px ${resolveFontFamily(THEME.font.ui)}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = active ? THEME.choice.badgeTextActive : THEME.choice.badgeText;
    ctx.fillText(String(box.index + 1), box.badge.cx, box.badge.cy + 0.5);

    // 选项文字
    ctx.textAlign = 'left';
    ctx.font = `${THEME.size.choice}px ${resolveFontFamily(settings.fontFamily)}`;
    ctx.fillStyle = active ? THEME.ink.primary : THEME.ink.secondary;
    ctx.fillText(frame.choices[box.index] ?? '', box.textX, box.baseline + 0.5);
  }

  ctx.restore();
}

// ---------------------------------------------------------------- 进度与页脚

function paintProgress(ctx: SKRSContext2D, geometry: Geometry, frame: ScreenFrame): void {
  const { x, y, width, height } = geometry.progress;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, height / 2);
  ctx.fillStyle = THEME.progress.track;
  ctx.fill();

  const ratio = progressRatio(frame.pageIndex, frame.pageCount);
  if (ratio > 0) {
    const fill = ctx.createLinearGradient(x, 0, x + width, 0);
    fill.addColorStop(0, THEME.progress.fillFrom);
    fill.addColorStop(1, THEME.progress.fillTo);
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(height, width * ratio), height, height / 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.restore();
}

function paintFooter(ctx: SKRSContext2D, geometry: Geometry, frame: ScreenFrame, settings: ReaderSettings): void {
  const hint = '空格 翻页　← 上一页　↑↓ 选项　⏎ 确认　B 书签　ESC 退出';

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `${THEME.size.hint}px ${resolveFontFamily(THEME.font.ui)}`;

  ctx.textAlign = 'left';
  ctx.fillStyle = THEME.ink.tertiary;
  ctx.letterSpacing = '0.4px';
  ctx.fillText(`${frame.footer}　·　字号 ${settings.fontSize}`, geometry.column.x, geometry.footer.baseline);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(200, 161, 90, 0.5)';
  ctx.fillText(hint, geometry.column.x + geometry.column.width, geometry.footer.baseline);

  ctx.letterSpacing = '0px';
  ctx.restore();
}
