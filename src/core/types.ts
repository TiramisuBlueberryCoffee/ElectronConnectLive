// ECLive 核心数据类型。
// 这一层不认识任何第三方库、不认识 Electron、不认识 Node。

export type MediaType = 'text' | 'audio' | 'video' | 'image';

export const MEDIA_TYPES: readonly MediaType[] = ['text', 'audio', 'video', 'image'];

/** 场景里声明的一条媒体资源。 */
export type MediaResource = {
  readonly type: MediaType;
  readonly path: string;
  readonly line: number;
};

/** 场景里的一个选项：显示文本 + 目标标签。 */
export type ChoiceDef = {
  readonly text: string;
  readonly target: string;
  readonly line: number;
};

/** 一个场景（标签）。 */
export type SceneLabel = {
  readonly name: string;
  /** 标签声明的媒体类型集合，允许组合。 */
  readonly media: readonly MediaType[];
  readonly resources: readonly MediaResource[];
  readonly text: string;
  readonly choices: readonly ChoiceDef[];
  /** 无选项时的顺序续接目标。 */
  readonly next: string | null;
  readonly line: number;
};

/** 整部作品：标签 + 入口。 */
export type Story = {
  readonly entry: string;
  readonly scenes: ReadonlyMap<string, SceneLabel>;
  readonly order: readonly string[];
};

/** 阅读器设置：现代阅读器要让读者能调的东西。 */
export type ReaderSettings = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  charsPerPage: number;
};

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontFamily: 'default-serif',
  fontSize: 18,
  lineHeight: 1.8,
  charsPerPage: 320,
};

/** 存档 / 阅读进度。只存标签名，不存任何内部编号。 */
export type ReaderProgress = {
  readonly format: 1;
  readonly label: string;
  readonly pageIndex: number;
  readonly variables: Readonly<Record<string, ClifeValue>>;
  readonly marks: readonly string[];
  readonly bookmarks: readonly string[];
  readonly settings: ReaderSettings;
};

export type ClifeValue = number | string | boolean;

// ---------------------------------------------------------------- 警告与错误

/**
 * 警告：只提示，不阻断加载。
 * 用于资源缺失、资源打不开这类“作者自测承担”的问题。
 */
export type Warning = {
  readonly kind: 'resource-missing' | 'resource-unused' | 'media-type-unused';
  readonly message: string;
  readonly line: number;
};

/**
 * 阻断性错误：结构 / 引用层面的问题。
 * 标签重名、跳转到未声明的标签、空引用。
 */
export type EngineErrorCode =
  | 'label-duplicate'
  | 'label-syntax'
  | 'label-outside'
  | 'label-empty-reference'
  | 'label-unknown'
  | 'media-type-unknown'
  | 'clife-lex'
  | 'clife-parse'
  | 'clife-runtime'
  | 'clife-undefined-variable'
  | 'reader-not-loaded'
  | 'save-invalid';

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly line: number;

  constructor(code: EngineErrorCode, message: string, line = 0) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    this.line = line;
  }
}
