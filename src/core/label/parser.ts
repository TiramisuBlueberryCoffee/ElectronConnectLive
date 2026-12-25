// 标签解析：把作者写的 .ecl 文本变成 Story 模型。
//
// 语法（第一阶段）：
//   label 名字(类型, 类型):
//   media 类型 路径
//   next 标签名
//   choice "显示文本" -> 标签名
//   其余行 = 正文
//
// 结构错误直接抛 EngineError（阻断加载）；
// 资源层面的缺漏只产生 Warning（不阻断）。

import {
  EngineError,
  MEDIA_TYPES,
  type ChoiceDef,
  type MediaResource,
  type MediaType,
  type SceneLabel,
  type Story,
  type Warning,
} from '../types.ts';

const NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const LABEL_LINE = /^label\s+([A-Za-z0-9_]+)\s*(?:\(([^)]*)\))?\s*:\s*$/;
const MEDIA_LINE = /^media\s+([A-Za-z]+)\s*(.*)$/;
const NEXT_LINE = /^next\s*(.*)$/;
const CHOICE_LINE = /^choice\s+"(.*)"\s*->\s*(.*)$/;

type Builder = {
  name: string;
  media: MediaType[];
  resources: MediaResource[];
  body: string[];
  choices: ChoiceDef[];
  next: string | null;
  line: number;
};

function isMediaType(value: string): value is MediaType {
  return (MEDIA_TYPES as readonly string[]).includes(value);
}

export type ParseResult = {
  readonly story: Story;
  readonly warnings: readonly Warning[];
};

export function parseStory(source: string, entryOverride?: string): ParseResult {
  const lines = source.split(/\r?\n/);
  const scenes = new Map<string, SceneLabel>();
  const order: string[] = [];
  const warnings: Warning[] = [];

  let current: Builder | null = null;

  const flush = (): void => {
    if (current === null) {
      return;
    }
    const scene: SceneLabel = {
      name: current.name,
      media: [...current.media],
      resources: [...current.resources],
      text: current.body.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
      choices: [...current.choices],
      next: current.next,
      line: current.line,
    };
    scenes.set(scene.name, scene);
    order.push(scene.name);
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? '';
    const lineNo = i + 1;
    const trimmed = raw.trim();

    if (trimmed === '' || trimmed.startsWith('#')) {
      if (current !== null && trimmed === '') {
        current.body.push('');
      }
      continue;
    }

    const labelMatch = LABEL_LINE.exec(trimmed);
    if (labelMatch !== null) {
      flush();
      const name = labelMatch[1] ?? '';
      if (!NAME_PATTERN.test(name)) {
        throw new EngineError('label-syntax', `标签名非法："${name}"，只允许小写字母开头、字母数字下划线、最长 64`, lineNo);
      }
      if (scenes.has(name)) {
        const first = scenes.get(name);
        throw new EngineError(
          'label-duplicate',
          `标签 "${name}" 重复定义（首次出现在第 ${first?.line ?? 1} 行）`,
          lineNo,
        );
      }

      const media: MediaType[] = [];
      const rawTypes = (labelMatch[2] ?? '').trim();
      if (rawTypes !== '') {
        for (const piece of rawTypes.split(',')) {
          const type = piece.trim();
          if (type === '') {
            throw new EngineError('label-empty-reference', '标签类型列表里有空项', lineNo);
          }
          if (!isMediaType(type)) {
            throw new EngineError(
              'media-type-unknown',
              `未知媒体类型 "${type}"，可用：${MEDIA_TYPES.join(' / ')}`,
              lineNo,
            );
          }
          if (!media.includes(type)) {
            media.push(type);
          }
        }
      }
      if (media.length === 0) {
        media.push('text');
      }

      current = { name, media, resources: [], body: [], choices: [], next: null, line: lineNo };
      continue;
    }

    if (current === null) {
      throw new EngineError('label-outside', `第 ${lineNo} 行内容不在任何标签内`, lineNo);
    }

    const mediaMatch = MEDIA_LINE.exec(trimmed);
    if (mediaMatch !== null) {
      const type = mediaMatch[1] ?? '';
      const path = (mediaMatch[2] ?? '').trim();
      if (path === '') {
        throw new EngineError('label-empty-reference', `media ${type} 缺少资源路径`, lineNo);
      }
      if (!isMediaType(type)) {
        throw new EngineError('media-type-unknown', `未知媒体类型 "${type}"`, lineNo);
      }
      current.resources.push({ type, path, line: lineNo });
      if (!current.media.includes(type)) {
        warnings.push({
          kind: 'resource-unused',
          message: `标签 "${current.name}" 给了 ${type} 资源，但类型集合里没有声明 ${type}`,
          line: lineNo,
        });
      }
      continue;
    }

    const nextMatch = NEXT_LINE.exec(trimmed);
    if (nextMatch !== null) {
      const target = (nextMatch[1] ?? '').trim();
      if (target === '') {
        throw new EngineError('label-empty-reference', `标签 "${current.name}" 的 next 为空`, lineNo);
      }
      if (current.next !== null) {
        throw new EngineError('label-syntax', `标签 "${current.name}" 写了多个 next`, lineNo);
      }
      current.next = target;
      continue;
    }

    const choiceMatch = CHOICE_LINE.exec(trimmed);
    if (choiceMatch !== null) {
      const text = (choiceMatch[1] ?? '').trim();
      const target = (choiceMatch[2] ?? '').trim();
      if (text === '') {
        throw new EngineError('label-empty-reference', `标签 "${current.name}" 的 choice 文本为空`, lineNo);
      }
      if (target === '') {
        throw new EngineError('label-empty-reference', `标签 "${current.name}" 的 choice 目标为空`, lineNo);
      }
      current.choices.push({ text, target, line: lineNo });
      continue;
    }

    current.body.push(raw.replace(/\s+$/, ''));
  }

  flush();

  if (scenes.size === 0) {
    throw new EngineError('label-syntax', '作品里一个标签都没有', 1);
  }

  // 引用校验：跳转到未声明标签 = 阻断性错误。
  for (const scene of scenes.values()) {
    if (scene.next !== null && !scenes.has(scene.next)) {
      throw new EngineError('label-unknown', `标签 "${scene.name}" 的 next 跳转到未声明的标签 "${scene.next}"`, scene.line);
    }
    for (const choice of scene.choices) {
      if (!scenes.has(choice.target)) {
        throw new EngineError(
          'label-unknown',
          `标签 "${scene.name}" 的选项跳转到未声明的标签 "${choice.target}"`,
          choice.line,
        );
      }
    }
  }

  const entry = entryOverride ?? order[0] ?? '';
  if (!scenes.has(entry)) {
    throw new EngineError('label-unknown', `入口标签 "${entry}" 不存在`, 1);
  }

  // 类型声明了却没有对应资源 = 警告，不阻断。
  for (const scene of scenes.values()) {
    for (const type of scene.media) {
      if (type === 'text') {
        continue;
      }
      if (!scene.resources.some((resource) => resource.type === type)) {
        warnings.push({
          kind: 'media-type-unused',
          message: `标签 "${scene.name}" 声明了 ${type}，但没有给出 ${type} 资源（仅警告）`,
          line: scene.line,
        });
      }
    }
  }

  return { story: { entry, scenes, order }, warnings };
}
