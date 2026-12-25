// Clife 编译器：AST → 每标签一段字节码。
//
// 编译期统一做结构校验，这是“阻断性错误”的唯一入口：
//   - 标签重名 → label-duplicate
//   - jump / next / choice 指向未声明标签 → label-unknown
//   - 用了没声明过的变量 → clife-undefined-variable（宽松模式可关）
// 资源缺失不在这里判（那属于警告，在加载资源时给）。

import { EngineError, type MediaType } from '../types.ts';
import type { CompiledProgram, Expr, LabelDecl, Op, Program, Stmt } from './ast.ts';

export type CompileOptions = {
  /** 是否检查变量先声明后使用，默认 true。 */
  readonly strictVariables?: boolean;
};

function collectDeclared(statements: readonly Stmt[], into: Set<string>): void {
  for (const stmt of statements) {
    if (stmt.kind === 'declare') {
      into.add(stmt.name);
    } else if (stmt.kind === 'if') {
      collectDeclared(stmt.then, into);
      collectDeclared(stmt.otherwise, into);
    }
  }
}

export function compileProgram(program: Program, options: CompileOptions = {}): CompiledProgram {
  const strictVariables = options.strictVariables ?? true;

  const order: string[] = [];
  const labels = new Map<string, readonly Op[]>();
  const media = new Map<string, readonly MediaType[]>();

  const seen = new Set<string>();
  for (const label of program.labels) {
    if (seen.has(label.name)) {
      throw new EngineError('label-duplicate', `标签重名："${label.name}"（同名的后一个不允许覆盖前一个）`, label.line);
    }
    seen.add(label.name);
    order.push(label.name);
    media.set(label.name, label.media);
  }

  const declared = new Set<string>();
  for (const label of program.labels) {
    collectDeclared(label.body, declared);
  }

  for (const label of program.labels) {
    const ops: Op[] = [];
    compileStatements(label.body, ops, { order, strictVariables, declared, labelName: label.name });
    ops.push({ op: 'halt' });
    labels.set(label.name, ops);
  }

  return { order, labels, media };
}

type Ctx = {
  readonly order: readonly string[];
  readonly strictVariables: boolean;
  readonly declared: ReadonlySet<string>;
  readonly labelName: string;
};

function checkTarget(target: string, ctx: Ctx, line: number): void {
  if (target.trim() === '') {
    throw new EngineError('label-empty-reference', '跳转目标为空（空引用）', line);
  }
  if (!ctx.order.includes(target)) {
    throw new EngineError('label-unknown', `跳转到未声明的标签："${target}"`, line);
  }
}

function compileStatements(statements: readonly Stmt[], ops: Op[], ctx: Ctx): void {
  for (const stmt of statements) {
    compileStatement(stmt, ops, ctx);
  }
}

function compileStatement(stmt: Stmt, ops: Op[], ctx: Ctx): void {
  switch (stmt.kind) {
    case 'say':
      ops.push({ op: 'say', text: stmt.text });
      return;

    case 'media': {
      ops.push({ op: 'media', mediaType: stmt.mediaType, path: stmt.path });
      return;
    }

    case 'choice': {
      checkTarget(stmt.target, ctx, stmt.line);
      ops.push({ op: 'choicereg', text: stmt.text, target: stmt.target });
      return;
    }

    case 'next': {
      checkTarget(stmt.target, ctx, stmt.line);
      ops.push({ op: 'nextreg', target: stmt.target });
      return;
    }

    case 'jump': {
      checkTarget(stmt.target, ctx, stmt.line);
      ops.push({ op: 'jumplabel', label: stmt.target });
      return;
    }

    case 'mark':
      ops.push({ op: 'mark', name: stmt.name });
      return;

    case 'unmark':
      ops.push({ op: 'unmark', name: stmt.name });
      return;

    case 'declare': {
      compileExpr(stmt.value, ops, ctx, stmt.line);
      ops.push({ op: 'declare', name: stmt.name });
      return;
    }

    case 'assign': {
      if (ctx.strictVariables && !ctx.declared.has(stmt.name)) {
        throw new EngineError(
          'clife-undefined-variable',
          `给未声明的变量赋值："${stmt.name}"（先用 var ${stmt.name} = ... 声明）`,
          stmt.line,
        );
      }
      compileExpr(stmt.value, ops, ctx, stmt.line);
      ops.push({ op: 'store', name: stmt.name });
      return;
    }

    case 'if': {
      compileExpr(stmt.cond, ops, ctx, stmt.line);
      const jzIndex = ops.length;
      ops.push({ op: 'jz', target: -1 });

      compileStatements(stmt.then, ops, ctx);

      if (stmt.otherwise.length === 0) {
        ops[jzIndex] = { op: 'jz', target: ops.length };
        return;
      }

      const jmpIndex = ops.length;
      ops.push({ op: 'jmp', target: -1 });
      ops[jzIndex] = { op: 'jz', target: ops.length };
      compileStatements(stmt.otherwise, ops, ctx);
      ops[jmpIndex] = { op: 'jmp', target: ops.length };
      return;
    }
  }
}

function compileExpr(expr: Expr, ops: Op[], ctx: Ctx, line: number): void {
  switch (expr.kind) {
    case 'number':
      ops.push({ op: 'push', value: expr.value });
      return;

    case 'string':
      ops.push({ op: 'pushs', value: expr.value });
      return;

    case 'var': {
      if (ctx.strictVariables && !ctx.declared.has(expr.name)) {
        throw new EngineError(
          'clife-undefined-variable',
          `读取未声明的变量："${expr.name}"`,
          line,
        );
      }
      ops.push({ op: 'load', name: expr.name });
      return;
    }

    case 'not':
      compileExpr(expr.value, ops, ctx, line);
      ops.push({ op: 'not' });
      return;

    case 'and':
      compileExpr(expr.left, ops, ctx, line);
      compileExpr(expr.right, ops, ctx, line);
      ops.push({ op: 'and' });
      return;

    case 'or':
      compileExpr(expr.left, ops, ctx, line);
      compileExpr(expr.right, ops, ctx, line);
      ops.push({ op: 'or' });
      return;

    case 'binary': {
      compileExpr(expr.left, ops, ctx, line);
      compileExpr(expr.right, ops, ctx, line);
      const map: Readonly<Record<string, Op['op']>> = {
        '+': 'add',
        '-': 'sub',
        '==': 'eq',
        '!=': 'neq',
        '>': 'gt',
        '<': 'lt',
        '>=': 'gte',
        '<=': 'lte',
      };
      const op = map[expr.op];
      if (op === 'add') ops.push({ op: 'add' });
      else if (op === 'sub') ops.push({ op: 'sub' });
      else if (op === 'eq') ops.push({ op: 'eq' });
      else if (op === 'neq') ops.push({ op: 'neq' });
      else if (op === 'gt') ops.push({ op: 'gt' });
      else if (op === 'lt') ops.push({ op: 'lt' });
      else if (op === 'gte') ops.push({ op: 'gte' });
      else ops.push({ op: 'lte' });
      return;
    }
  }
}

export function labelNames(program: Program): string[] {
  return program.labels.map((label: LabelDecl) => label.name);
}
