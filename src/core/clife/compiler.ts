// Clife 编译器：AST → 栈式字节码。
// 跳转目标先按下标占位，随后回填，所以 if/else 不需要二次扫描。

import type { Expr, Op, Stmt } from './ast.ts';

export class Compiler {
  private readonly code: Op[] = [];

  compile(statements: readonly Stmt[]): Op[] {
    this.code.length = 0;
    for (const statement of statements) {
      this.emitStmt(statement);
    }
    this.code.push({ op: 'halt' });
    return this.code;
  }

  private emitStmt(statement: Stmt): void {
    switch (statement.kind) {
      case 'declare':
      case 'assign': {
        this.emitExpr(statement.value);
        this.code.push({
          op: statement.kind === 'declare' ? 'declare' : 'store',
          name: statement.name,
        });
        return;
      }

      case 'jump': {
        this.code.push({ op: 'jumplabel', label: statement.target });
        return;
      }

      case 'mark': {
        this.code.push({ op: 'mark', name: statement.name });
        return;
      }

      case 'unmark': {
        this.code.push({ op: 'unmark', name: statement.name });
        return;
      }

      case 'if': {
        this.emitExpr(statement.cond);
        const jzIndex = this.code.length;
        this.code.push({ op: 'jz', target: -1 });

        for (const child of statement.then) {
          this.emitStmt(child);
        }

        if (statement.otherwise.length === 0) {
          this.patch(jzIndex, this.code.length);
          return;
        }

        const jmpIndex = this.code.length;
        this.code.push({ op: 'jmp', target: -1 });
        this.patch(jzIndex, this.code.length);

        for (const child of statement.otherwise) {
          this.emitStmt(child);
        }
        this.patch(jmpIndex, this.code.length);
        return;
      }
    }
  }

  private emitExpr(expr: Expr): void {
    switch (expr.kind) {
      case 'number':
        this.code.push({ op: 'push', value: expr.value });
        return;
      case 'string':
        this.code.push({ op: 'pushs', value: expr.value });
        return;
      case 'var':
        this.code.push({ op: 'load', name: expr.name });
        return;
      case 'not':
        this.emitExpr(expr.value);
        this.code.push({ op: 'not' });
        return;
      case 'and':
        this.emitExpr(expr.left);
        this.emitExpr(expr.right);
        this.code.push({ op: 'and' });
        return;
      case 'or':
        this.emitExpr(expr.left);
        this.emitExpr(expr.right);
        this.code.push({ op: 'or' });
        return;
      case 'binary': {
        this.emitExpr(expr.left);
        this.emitExpr(expr.right);
        const map = {
          '+': 'add',
          '-': 'sub',
          '==': 'eq',
          '!=': 'neq',
          '>': 'gt',
          '<': 'lt',
          '>=': 'gte',
          '<=': 'lte',
        } as const;
        this.code.push({ op: map[expr.op] } as Op);
        return;
      }
    }
  }

  private patch(index: number, target: number): void {
    const instruction = this.code[index];
    if (instruction === undefined) {
      return;
    }
    if (instruction.op === 'jz' || instruction.op === 'jmp') {
      this.code[index] = { op: instruction.op, target };
    }
  }
}
