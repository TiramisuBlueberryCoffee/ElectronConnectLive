// Clife 语法：递归下降，产出 AST。
//
// 顶层只允许 label 声明；标签体里的语句包括 say / media / choice / next /
// var / 赋值 / if / jump / mark / unmark。
// 标签不需要写 end：遇到下一个 label 或文件结束，这一场就结束了（和 RenPy 一样，
// 一部小说几十上百场，不用为每一场都补一个收尾符号）。end 只用来收 if / else。

import { EngineError, MEDIA_TYPES, type MediaType } from '../types.ts';
import type { Expr, LabelDecl, Program, Stmt, Token } from './ast.ts';

const NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

type MediaName = MediaType;

function isMediaType(value: string): value is MediaName {
  return (MEDIA_TYPES as readonly string[]).includes(value);
}

export class ClifeParser {
  private pos = 0;

  private readonly tokens: readonly Token[];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  parseProgram(): Program {
    const labels: LabelDecl[] = [];

    for (;;) {
      this.skipNewlines();
      if (this.peek().type === 'eof') {
        break;
      }
      if (this.peek().type !== 'kw-label') {
        const token = this.peek();
        throw new EngineError('label-outside', `第 ${token.line} 行：标签之外不允许写语句（${token.value || token.type}）`, token.line);
      }
      labels.push(this.parseLabel());
    }

    if (labels.length === 0) {
      throw new EngineError('label-syntax', '作品里一个标签都没有', 1);
    }

    return { labels };
  }

  // ---------------------------------------------------------------- 标签

  private parseLabel(): LabelDecl {
    const start = this.expect('kw-label');
    const nameToken = this.expect('ident');
    const name = nameToken.value;

    if (!NAME_PATTERN.test(name)) {
      throw new EngineError('label-syntax', `标签名非法："${name}"（小写字母开头，字母数字下划线，最长 64）`, start.line);
    }

    const media: MediaType[] = [];
    if (this.peek().type === 'lparen') {
      this.advance();
      if (this.peek().type !== 'rparen') {
        for (;;) {
          const typeToken = this.peek();
          const typeName = typeToken.value;
          if (typeToken.type !== 'ident') {
            throw new EngineError('label-syntax', `媒体类型必须是名字，实际是 ${typeToken.type}`, typeToken.line);
          }
          if (!isMediaType(typeName)) {
            throw new EngineError(
              'media-type-unknown',
              `未知媒体类型 "${typeName}"，可用：${MEDIA_TYPES.join(' / ')}`,
              typeToken.line,
            );
          }
          if (!media.includes(typeName)) {
            media.push(typeName);
          }
          this.advance();
          if (this.peek().type === 'comma') {
            this.advance();
            continue;
          }
          break;
        }
      }
      this.expect('rparen');
    }
    if (media.length === 0) {
      media.push('text');
    }

    this.expect('colon');
    this.expectLineEnd();

    const body = this.parseBlock(new Set(['kw-label', 'eof']));

    return { name, media, body, line: start.line };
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
      case 'kw-say': {
        this.advance();
        const text = this.expect('string');
        this.expectLineEnd();
        if (text.value.trim() === '') {
          throw new EngineError('label-empty-reference', 'say 的正文为空', text.line);
        }
        return { kind: 'say', text: text.value, line: token.line };
      }

      case 'kw-media': {
        this.advance();
        const typeToken = this.expect('ident');
        if (!isMediaType(typeToken.value)) {
          throw new EngineError('media-type-unknown', `未知媒体类型 "${typeToken.value}"`, typeToken.line);
        }
        const pathToken = this.expect('string');
        this.expectLineEnd();
        if (pathToken.value.trim() === '') {
          throw new EngineError('label-empty-reference', `media ${typeToken.value} 缺少资源路径`, token.line);
        }
        return {
          kind: 'media',
          mediaType: typeToken.value,
          path: pathToken.value,
          line: token.line,
        };
      }

      case 'kw-choice': {
        this.advance();
        const textToken = this.expect('string');
        this.expect('arrow');
        const targetToken = this.expect('ident');
        this.expectLineEnd();
        if (textToken.value.trim() === '') {
          throw new EngineError('label-empty-reference', 'choice 的显示文本为空', textToken.line);
        }
        return {
          kind: 'choice',
          text: textToken.value,
          target: this.requireLabelName(targetToken, 'choice 的目标'),
          line: token.line,
        };
      }

      case 'kw-next': {
        this.advance();
        const targetToken = this.expect('ident');
        this.expectLineEnd();
        return {
          kind: 'next',
          target: this.requireLabelName(targetToken, 'next 的目标'),
          line: token.line,
        };
      }

      case 'kw-jump': {
        this.advance();
        const targetToken = this.expect('ident');
        this.expectLineEnd();
        return {
          kind: 'jump',
          target: this.requireLabelName(targetToken, 'jump 的目标'),
          line: token.line,
        };
      }

      case 'kw-var': {
        this.advance();
        const name = this.expectName('var 缺少变量名');
        this.expect('assign');
        const value = this.parseExpr();
        this.expectLineEnd();
        return { kind: 'declare', name, value, line: token.line };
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
        const then = this.parseBlock(new Set(['kw-else', 'kw-end', 'kw-label', 'eof']));

        let otherwise: Stmt[] = [];
        if (this.peek().type === 'kw-else') {
          this.advance();
          this.expectLineEnd();
          otherwise = this.parseBlock(new Set(['kw-end', 'kw-label', 'eof']));
        }

        if (this.peek().type !== 'kw-end') {
          throw new EngineError('label-missing-end', 'if 没有配对的 end', token.line);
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
        throw new EngineError(
          'clife-parse',
          `无法识别的语句起始：${token.value || token.type}`,
          token.line,
        );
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
    if (!NAME_PATTERN.test(token.value)) {
      throw new EngineError('clife-parse', `名字非法：${token.value}（小写字母开头、字母数字下划线）`, token.line);
    }
    this.advance();
    return token.value;
  }

  private requireLabelName(token: Token, what: string): string {
    if (!NAME_PATTERN.test(token.value)) {
      throw new EngineError('clife-parse', `${what}非法：${token.value}`, token.line);
    }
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
