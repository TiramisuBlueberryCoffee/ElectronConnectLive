// Clife 语法：递归下降，产出 AST。
// 支持：var/赋值、+ -、比较、and/or/not、括号、if/else/end、jump、mark/unmark。

import { EngineError } from '../types.ts';
import type { Expr, Stmt, Token } from './ast.ts';

export class ClifeParser {
  private pos = 0;

  private readonly tokens: readonly Token[];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  parseProgram(): Stmt[] {
    const statements = this.parseBlock(new Set(['eof']));
    this.expect('eof');
    return statements;
  }

  // ---------------------------------------------------------------- 语句

  private parseBlock(stop: ReadonlySet<string>): Stmt[] {
    const result: Stmt[] = [];

    for (;;) {
      this.skipNewlines();
      if (stop.has(this.peek().type)) {
        return result;
      }
      result.push(this.parseStatement());
    }
  }

  private parseStatement(): Stmt {
    const token = this.peek();

    switch (token.type) {
      case 'kw-var': {
        this.advance();
        const name = this.expectName('var 缺少变量名');
        this.expect('assign');
        const value = this.parseExpr();
        this.expectLineEnd();
        return { kind: 'declare', name, value, line: token.line };
      }

      case 'kw-jump': {
        this.advance();
        const target = this.expectName('jump 缺少目标标签');
        this.expectLineEnd();
        return { kind: 'jump', target, line: token.line };
      }

      case 'kw-mark': {
        this.advance();
        const name = this.expectName('mark 缺少标记名');
        this.expectLineEnd();
        return { kind: 'mark', name, line: token.line };
      }

      case 'kw-unmark': {
        this.advance();
        const name = this.expectName('unmark 缺少标记名');
        this.expectLineEnd();
        return { kind: 'unmark', name, line: token.line };
      }

      case 'kw-if': {
        this.advance();
        const cond = this.parseExpr();
        this.expectLineEnd();
        const then = this.parseBlock(new Set(['kw-else', 'kw-end', 'eof']));

        let otherwise: Stmt[] = [];
        if (this.peek().type === 'kw-else') {
          this.advance();
          this.expectLineEnd();
          otherwise = this.parseBlock(new Set(['kw-end', 'eof']));
        }

        if (this.peek().type !== 'kw-end') {
          throw new EngineError('clife-parse', 'if 没有配对的 end', token.line);
        }
        this.advance();
        this.expectLineEnd();
        return { kind: 'if', cond, then, otherwise, line: token.line };
      }

      case 'ident': {
        this.advance();
        this.expect('assign');
        const value = this.parseExpr();
        this.expectLineEnd();
        return { kind: 'assign', name: token.value, value, line: token.line };
      }

      default:
        throw new EngineError('clife-parse', `无法识别的语句起始：${token.value || token.type}`, token.line);
    }
  }

  // ---------------------------------------------------------------- 表达式

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.peek().type === 'or') {
      this.advance();
      const right = this.parseAnd();
      left = { kind: 'or', left, right };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.peek().type === 'and') {
      this.advance();
      const right = this.parseNot();
      left = { kind: 'and', left, right };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.peek().type === 'not') {
      this.advance();
      return { kind: 'not', value: this.parseNot() };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive();

    for (;;) {
      const type = this.peek().type;
      let op: '+' | '-' | '==' | '!=' | '>' | '<' | '>=' | '<=' | null = null;

      if (type === 'eq') op = '==';
      else if (type === 'neq') op = '!=';
      else if (type === 'gt') op = '>';
      else if (type === 'lt') op = '<';
      else if (type === 'gte') op = '>=';
      else if (type === 'lte') op = '<=';

      if (op === null) {
        return left;
      }
      this.advance();
      left = { kind: 'binary', op, left, right: this.parseAdditive() };
    }
  }

  private parseAdditive(): Expr {
    let left = this.parsePrimary();

    for (;;) {
      const type = this.peek().type;
      if (type !== 'plus' && type !== 'minus') {
        return left;
      }
      this.advance();
      const right = this.parsePrimary();
      left = { kind: 'binary', op: type === 'plus' ? '+' : '-', left, right };
    }
  }

  private parsePrimary(): Expr {
    const token = this.peek();

    if (token.type === 'number') {
      this.advance();
      return { kind: 'number', value: Number(token.value) };
    }
    if (token.type === 'string') {
      this.advance();
      return { kind: 'string', value: token.value };
    }
    if (token.type === 'ident') {
      this.advance();
      return { kind: 'var', name: token.value };
    }
    if (token.type === 'lparen') {
      this.advance();
      const inner = this.parseExpr();
      this.expect('rparen');
      return inner;
    }

    throw new EngineError('clife-parse', `表达式里出现意外的 ${token.type}`, token.line);
  }

  // ---------------------------------------------------------------- 小工具

  private peek(): Token {
    const token = this.tokens[this.pos];
    if (token === undefined) {
      return { type: 'eof', value: '', line: 0 };
    }
    return token;
  }

  private advance(): Token {
    const token = this.peek();
    this.pos += 1;
    return token;
  }

  private expect(type: Token['type']): Token {
    const token = this.peek();
    if (token.type !== type) {
      throw new EngineError('clife-parse', `期望 ${type}，实际是 ${token.type}`, token.line);
    }
    return this.advance();
  }

  private expectName(message: string): string {
    const token = this.peek();
    if (token.type !== 'ident') {
      throw new EngineError('clife-parse', message, token.line);
    }
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(token.value)) {
      throw new EngineError('clife-parse', `名字非法：${token.value}（小写字母开头、字母数字下划线）`, token.line);
    }
    this.advance();
    return token.value;
  }

  private expectLineEnd(): void {
    const token = this.peek();
    if (token.type === 'newline') {
      this.advance();
      return;
    }
    if (token.type === 'eof') {
      return;
    }
    throw new EngineError('clife-parse', `这一行末尾有多余内容：${token.value}`, token.line);
  }

  private skipNewlines(): void {
    while (this.peek().type === 'newline') {
      this.advance();
    }
  }
}
