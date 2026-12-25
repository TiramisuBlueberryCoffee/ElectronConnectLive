// 视觉主题：只放颜色、字号、圆角、间距这类“长相”的数据，不放任何绘制逻辑。
// 换肤就是换这一张表，绘制代码不用动。
//
// 取向：暗色阅读器，暖白正文 + 一个克制的金色强调色。
// 不用纯黑背景、不用纯白正文——纯黑白在高对比屏上刺眼，也不像纸。

export type Theme = {
  readonly window: {
    readonly bgTop: string;
    readonly bgBottom: string;
    readonly vignette: string;
  };
  readonly page: {
    /** 正文版心的极淡底光，让文字“坐在”一块地方而不是飘在黑里。 */
    readonly wash: string;
  };
  readonly ink: {
    readonly primary: string;
    readonly secondary: string;
    readonly tertiary: string;
  };
  readonly accent: {
    readonly base: string;
    readonly soft: string;
    readonly line: string;
  };
  readonly rule: string;
  readonly choice: {
    readonly bg: string;
    readonly bgActive: string;
    readonly border: string;
    readonly borderActive: string;
    readonly badgeText: string;
    readonly badgeTextActive: string;
  };
  readonly progress: {
    readonly track: string;
    readonly fillFrom: string;
    readonly fillTo: string;
  };
  readonly font: {
    readonly ui: string;
    readonly body: string;
  };
  readonly size: {
    readonly label: number;
    readonly meta: number;
    readonly choice: number;
    readonly hint: number;
  };
  readonly radius: {
    readonly card: number;
  };
};

export const THEME: Theme = {
  window: {
    bgTop: '#100f16',
    bgBottom: '#1a1822',
    vignette: 'rgba(6, 5, 10, 0.72)',
  },
  page: {
    wash: 'rgba(255, 246, 228, 0.018)',
  },
  ink: {
    primary: '#e8e2d5',
    secondary: '#a49d90',
    tertiary: '#6f6a62',
  },
  accent: {
    base: '#c8a15a',
    soft: 'rgba(200, 161, 90, 0.14)',
    line: 'rgba(200, 161, 90, 0.55)',
  },
  rule: 'rgba(255, 255, 255, 0.07)',
  choice: {
    bg: 'rgba(255, 255, 255, 0.030)',
    bgActive: 'rgba(200, 161, 90, 0.11)',
    border: 'rgba(255, 255, 255, 0.075)',
    borderActive: 'rgba(200, 161, 90, 0.68)',
    badgeText: '#8d8679',
    badgeTextActive: '#e8c98c',
  },
  progress: {
    track: 'rgba(255, 255, 255, 0.065)',
    fillFrom: '#a07c3f',
    fillTo: '#dcb972',
  },
  font: {
    ui: 'default-sans',
    body: 'default-serif',
  },
  size: {
    label: 12,
    meta: 12,
    choice: 16,
    hint: 12,
  },
  radius: {
    card: 10,
  },
};

/** 给标签名做一点字距：Canvas 没有 letterSpacing，用窄空格手动撑开。 */
export function letterSpaced(text: string): string {
  return [...text].join('\u2009');
}
