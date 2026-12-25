// Clife 虚拟机：栈式执行，整数/字符串/布尔三种值。
// 第一版是单遍执行：遇到 jumplabel 就把控制权交给阅读器，然后停机。
// 这样剧本流不会被反复重跑，阅读器自己决定什么时候再执行一次脚本。

import { EngineError } from '../types.ts';
import type { ClifeValue } from '../types.ts';
import type { Op } from './ast.ts';

export type VMHooks = {
  /** 跳到某个标签；阅读器负责真正切场景。 */
  readonly jump: (label: string) => Promise<void>;
  readonly onMark?: (name: string) => void;
  readonly onUnmark?: (name: string) => void;
};

export type VMRunResult = {
  readonly jumpedTo: string | null;
  readonly steps: number;
  readonly variables: Readonly<Record<string, ClifeValue>>;
  readonly marks: readonly string[];
};

export const VM_LIMITS = {
  maxSteps: 10000,
  maxValue: 1_000_000_000,
} as const;

export class ClifeVM {
  private readonly variables = new Map<string, ClifeValue>();
  private readonly marks = new Set<string>();

  getVariables(): Readonly<Record<string, ClifeValue>> {
    const result: Record<string, ClifeValue> = {};
    for (const [key, value] of this.variables) {
      result[key] = value;
    }
    return result;
  }

  getMarks(): readonly string[] {
    return [...this.marks].sort();
  }

  setVariable(name: string, value: ClifeValue): void {
    this.variables.set(name, value);
  }

  restore(variables: Readonly<Record<string, ClifeValue>>, marks: readonly string[]): void {
    this.variables.clear();
    for (const [key, value] of Object.entries(variables)) {
      this.variables.set(key, value);
    }
    this.marks.clear();
    for (const mark of marks) {
      this.marks.add(mark);
    }
  }

  async run(code: readonly Op[], hooks: VMHooks): Promise<VMRunResult> {
    const stack: ClifeValue[] = [];
    let pc = 0;
    let steps = 0;
    let jumpedTo: string | null = null;

    const pop = (): ClifeValue => {
      const value = stack.pop();
      if (value === undefined) {
        throw new EngineError('clife-runtime', '栈下溢：表达式不完整', 0);
      }
      return value;
    };

    const popNumber = (): number => {
      const value = pop();
      if (typeof value !== 'number') {
        throw new EngineError('clife-runtime', `这里需要数字，实际拿到 ${typeof value}`, 0);
      }
      return value;
    };

    while (pc < code.length) {
      steps += 1;
      if (steps > VM_LIMITS.maxSteps) {
        throw new EngineError('clife-runtime', `执行步数超过上限 ${VM_LIMITS.maxSteps}，可能有死循环`, 0);
      }

      const instruction = code[pc];
      if (instruction === undefined) {
        break;
      }
      pc += 1;

      switch (instruction.op) {
        case 'push': {
          stack.push(instruction.value);
          break;
        }
        case 'pushs': {
          stack.push(instruction.value);
          break;
        }
        case 'load': {
          const value = this.variables.get(instruction.name);
          if (value === undefined) {
            throw new EngineError('clife-undefined-variable', `变量 "${instruction.name}" 还没有定义`, 0);
          }
          stack.push(value);
          break;
        }
        case 'declare': {
          if (this.variables.has(instruction.name)) {
            throw new EngineError('clife-runtime', `变量 "${instruction.name}" 重复声明`, 0);
          }
          this.variables.set(instruction.name, pop());
          break;
        }
        case 'store': {
          if (!this.variables.has(instruction.name)) {
            throw new EngineError('clife-undefined-variable', `赋值给未声明的变量 "${instruction.name}"`, 0);
          }
          this.variables.set(instruction.name, pop());
          break;
        }
        case 'add': {
          const right = popNumber();
          const left = popNumber();
          const sum = left + right;
          if (Math.abs(sum) > VM_LIMITS.maxValue) {
            throw new EngineError('clife-runtime', `数值超出上限 ${VM_LIMITS.maxValue}`, 0);
          }
          stack.push(sum);
          break;
        }
        case 'sub': {
          const right = popNumber();
          const left = popNumber();
          stack.push(left - right);
          break;
        }
        case 'eq': {
          const right = pop();
          const left = pop();
          stack.push(left === right);
          break;
        }
        case 'neq': {
          const right = pop();
          const left = pop();
          stack.push(left !== right);
          break;
        }
        case 'gt': {
          const right = popNumber();
          const left = popNumber();
          stack.push(left > right);
          break;
        }
        case 'lt': {
          const right = popNumber();
          const left = popNumber();
          stack.push(left < right);
          break;
        }
        case 'gte': {
          const right = popNumber();
          const left = popNumber();
          stack.push(left >= right);
          break;
        }
        case 'lte': {
          const right = popNumber();
          const left = popNumber();
          stack.push(left <= right);
          break;
        }
        case 'not': {
          stack.push(!truthy(pop()));
          break;
        }
        case 'and': {
          const right = pop();
          const left = pop();
          stack.push(truthy(left) && truthy(right));
          break;
        }
        case 'or': {
          const right = pop();
          const left = pop();
          stack.push(truthy(left) || truthy(right));
          break;
        }
        case 'jmp': {
          pc = instruction.target;
          break;
        }
        case 'jz': {
          if (!truthy(pop())) {
            pc = instruction.target;
          }
          break;
        }
        case 'mark': {
          this.marks.add(instruction.name);
          hooks.onMark?.(instruction.name);
          break;
        }
        case 'unmark': {
          this.marks.delete(instruction.name);
          hooks.onUnmark?.(instruction.name);
          break;
        }
        case 'jumplabel': {
          jumpedTo = instruction.label;
          await hooks.jump(instruction.label);
          return {
            jumpedTo,
            steps,
            variables: this.getVariables(),
            marks: this.getMarks(),
          };
        }
        case 'halt': {
          return {
            jumpedTo,
            steps,
            variables: this.getVariables(),
            marks: this.getMarks(),
          };
        }
      }
    }

    return {
      jumpedTo,
      steps,
      variables: this.getVariables(),
      marks: this.getMarks(),
    };
  }
}

export function truthy(value: ClifeValue): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  return value !== '';
}
