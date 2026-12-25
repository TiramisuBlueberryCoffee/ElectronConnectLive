// Clife VM：小型栈式虚拟机。
//
// 单遍执行（不是每帧执行全脚本）：从某个标签开始跑，收集这一场要显示的正文、
// 媒体声明、选项，遇到 jump / next / choice / halt 就停，交出一个 Frame 给阅读器。
// 阅读器负责分页和绘制，VM 不碰任何平台 API。

import { EngineError, type ClifeValue, type MediaType } from '../types.ts';
import type { CompiledProgram, Op } from './ast.ts';

export type FrameChoice = {
  readonly text: string;
  readonly target: string;
};

export type FrameMedia = {
  readonly mediaType: MediaType;
  readonly path: string;
};

/** 一场的执行结果。 */
export type Frame = {
  readonly label: string;
  readonly media: readonly MediaType[];
  /** 这一场收集到的正文段落，按出现顺序。 */
  readonly paragraphs: readonly string[];
  readonly resources: readonly FrameMedia[];
  readonly choices: readonly FrameChoice[];
  /** 无选项时的顺序续接；null 表示到此为止。 */
  readonly next: string | null;
  /** 变量表快照。 */
  readonly variables: Readonly<Record<string, ClifeValue>>;
  readonly marks: readonly string[];
  /** 是否因为没路可走而结束（读到作品末尾）。 */
  readonly ended: boolean;
};

export type VmState = {
  variables: Record<string, ClifeValue>;
  marks: Set<string>;
};

export function createState(): VmState {
  return { variables: {}, marks: new Set<string>() };
}

const MAX_STEPS = 200000;

export class ClifeVm {
  private readonly program: CompiledProgram;

  readonly state: VmState;

  constructor(program: CompiledProgram, state: VmState = createState()) {
    this.program = program;
    this.state = state;
  }

  /** 跑一场，返回 Frame。 */
  run(labelName: string): Frame {
    const ops = this.program.labels.get(labelName);
    if (ops === undefined) {
      throw new EngineError('label-unknown', `跳转到未声明的标签："${labelName}"`, 0);
    }

    const paragraphs: string[] = [];
    const resources: FrameMedia[] = [];
    const choices: FrameChoice[] = [];
    let next: string | null = null;
    let ended = false;
    let ip = 0;
    let steps = 0;

    const stack: ClifeValue[] = [];

    for (;;) {
      steps += 1;
      if (steps > MAX_STEPS) {
        throw new EngineError('clife-runtime', `标签 "${labelName}" 执行步数超限，可能有死循环`, 0);
      }

      const op: Op | undefined = ops[ip];
      if (op === undefined) {
        ended = true;
        break;
      }
      ip += 1;

      switch (op.op) {
        case 'push':
          stack.push(op.value);
          break;

        case 'pushs':
          stack.push(op.value);
          break;

        case 'load': {
          if (!(op.name in this.state.variables)) {
            throw new EngineError('clife-undefined-variable', `读取未声明的变量："${op.name}"`, 0);
          }
          stack.push(this.state.variables[op.name] ?? 0);
          break;
        }

        case 'declare':
        case 'store': {
          const value = stack.pop() ?? 0;
          this.state.variables[op.name] = value;
          break;
        }

        case 'add':
        case 'sub':
        case 'eq':
        case 'neq':
        case 'gt':
        case 'lt':
        case 'gte':
        case 'lte': {
          const right = stack.pop() ?? 0;
          const left = stack.pop() ?? 0;
          stack.push(binary(op.op, left, right));
          break;
        }

        case 'not': {
          const value = stack.pop() ?? 0;
          stack.push(!truthy(value));
          break;
        }

        case 'and': {
          const right = stack.pop() ?? 0;
          const left = stack.pop() ?? 0;
          stack.push(truthy(left) && truthy(right));
          break;
        }

        case 'or': {
          const right = stack.pop() ?? 0;
          const left = stack.pop() ?? 0;
          stack.push(truthy(left) || truthy(right));
          break;
        }

        case 'jmp':
          ip = op.target;
          break;

        case 'jz': {
          const value = stack.pop() ?? 0;
          if (!truthy(value)) {
            ip = op.target;
          }
          break;
        }

        case 'say':
          paragraphs.push(op.text);
          break;

        case 'media':
          resources.push({ mediaType: op.mediaType, path: op.path });
          break;

        case 'choicereg':
          choices.push({ text: op.text, target: op.target });
          break;

        case 'nextreg':
          next = op.target;
          break;

        case 'mark':
          this.state.marks.add(op.name);
          break;

        case 'unmark':
          this.state.marks.delete(op.name);
          break;

        case 'jumplabel':
          next = op.label;
          break;

        case 'halt':
          ended = choices.length === 0 && next === null;
          break;
      }

      // halt / jumplabel / nextreg 都把控制权交回阅读器：这一场到此为止，
      // 让读者先看到正文，再由阅读器决定是翻页、还是自动进入下一个标签。
      if (op.op === 'halt' || op.op === 'jumplabel' || op.op === 'nextreg') {
        break;
      }
    }

    // 有选项时，读者必须选；没有选项又有 next 就自动往下走；都没有就是到头了。
    if (choices.length === 0 && next === null) {
      ended = true;
    }

    const media = this.program.media.get(labelName) ?? ['text'];

    return {
      label: labelName,
      media,
      paragraphs,
      resources,
      choices,
      next,
      variables: { ...this.state.variables },
      marks: [...this.state.marks],
      ended,
    };
  }
}

function truthy(value: ClifeValue): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return value.length > 0;
}

function binary(op: string, left: ClifeValue, right: ClifeValue): ClifeValue {
  switch (op) {
    case 'add':
      if (typeof left === 'string' || typeof right === 'string') {
        return `${left}${right}`;
      }
      return Number(left) + Number(right);
    case 'sub':
      return Number(left) - Number(right);
    case 'eq':
      return left === right;
    case 'neq':
      return left !== right;
    case 'gt':
      return Number(left) > Number(right);
    case 'lt':
      return Number(left) < Number(right);
    case 'gte':
      return Number(left) >= Number(right);
    default:
      return Number(left) <= Number(right);
  }
}
