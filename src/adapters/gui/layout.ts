// 版面几何：只算坐标，不画东西。
//
// 这里是“分页”和“绘制”唯一共用的几何来源。
// 之前两者各算一套（分页用 padX/padTop，绘制另外写死），页数一多就必然对不上。
// 现在只有一个 computeGeometry()，谁排版都问它。

export type Rect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type Geometry = {
  readonly width: number;
  readonly height: number;
  /** 正文版心：断行宽度和可容纳行数都由它决定。 */
  readonly column: Rect;
  readonly header: {
    readonly baseline: number;
    readonly ruleY: number;
  };
  /** 选项区：高度固定预留，不管这一页有没有选项，保证翻页页数稳定。 */
  readonly choice: {
    readonly x: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly progress: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly footer: {
    readonly baseline: number;
  };
};

/** 版心最大宽度：一行别超过 ~34 个汉字，再宽眼睛会跑丢。 */
const MAX_COLUMN_WIDTH = 660;
/** 两侧留白：随窗口宽度放大，但有上下限。 */
const MARGIN_RATIO = 0.1;
const MIN_MARGIN = 64;
const MAX_MARGIN = 140;
/** 选项区固定预留高度（按 3 个选项算），保证有没有选项都按同样的正文高度分页。 */
const CHOICE_RESERVE = 168;
/** 版心与选项区之间的呼吸。 */
const COLUMN_BOTTOM_GAP = 32;

export function computeGeometry(width: number, height: number): Geometry {
  const margin = Math.min(MAX_MARGIN, Math.max(MIN_MARGIN, Math.round(width * MARGIN_RATIO)));
  const columnWidth = Math.min(width - margin * 2, MAX_COLUMN_WIDTH);
  const columnX = Math.round((width - columnWidth) / 2);

  const headerBaseline = 40;
  const ruleY = 60;
  const columnY = 96;

  const footerBaseline = height - 40;
  const progressY = height - 70;
  const progressHeight = 2;

  const choiceBottom = progressY - 26;
  const choiceTop = choiceBottom - CHOICE_RESERVE;
  const columnHeight = Math.max(0, choiceTop - COLUMN_BOTTOM_GAP - columnY);

  return {
    width,
    height,
    column: { x: columnX, y: columnY, width: columnWidth, height: columnHeight },
    header: { baseline: headerBaseline, ruleY },
    choice: {
      x: columnX,
      top: choiceTop,
      width: columnWidth,
      height: CHOICE_RESERVE,
    },
    progress: { x: columnX, y: progressY, width: columnWidth, height: progressHeight },
    footer: { baseline: footerBaseline },
  };
}

export type ChoiceBox = {
  readonly index: number;
  readonly rect: Rect;
  readonly badge: { readonly cx: number; readonly cy: number; readonly r: number };
  readonly textX: number;
  readonly baseline: number;
};

/**
 * 选项卡片坐标。选项多时把卡片压薄、间距收紧，都塞进固定预留区里，不溢出。
 */
export function choiceBoxes(geometry: Geometry, count: number): ChoiceBox[] {
  if (count <= 0) {
    return [];
  }

  const { x, top, width, height } = geometry.choice;
  let gap = count <= 3 ? 12 : 6;
  let cardHeight = Math.max(26, Math.min(46, (height - gap * (count - 1)) / count));

  // 选项特别多时再退一步：间距压到 2px，卡片按剩下的高度均分，宁可挤也不溢出。
  if (cardHeight * count + gap * (count - 1) > height) {
    gap = 2;
    cardHeight = Math.max(22, (height - gap * (count - 1)) / count);
  }

  const total = cardHeight * count + gap * (count - 1);
  // 少选项时靠底部对齐，视觉上离正文远一点、离页脚近一点，重心更稳。
  const startY = top + Math.max(0, height - total);

  const boxes: ChoiceBox[] = [];
  for (let index = 0; index < count; index += 1) {
    const y = startY + index * (cardHeight + gap);
    const cy = y + cardHeight / 2;
    boxes.push({
      index,
      rect: { x, y, width, height: cardHeight },
      badge: { cx: x + 28, cy, r: 11 },
      textX: x + 52,
      baseline: cy,
    });
  }
  return boxes;
}

/** 进度条已读比例，夹在 0..1。 */
export function progressRatio(pageIndex: number, pageCount: number): number {
  if (pageCount <= 1) {
    return 1;
  }
  const ratio = (pageIndex + 1) / pageCount;
  return Math.min(1, Math.max(0, ratio));
}

/**
 * 分页用：一页能放几行。绘制时按同样的行高往下排，所以两边行数天然一致。
 */
export function linesPerPage(geometry: Geometry, fontSize: number, lineHeight: number): number {
  const lh = fontSize * lineHeight;
  if (lh <= 0) {
    return 1;
  }
  return Math.max(1, Math.floor(geometry.column.height / lh));
}
