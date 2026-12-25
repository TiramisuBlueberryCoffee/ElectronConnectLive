// Clife 词法。逐行扫描，保留行号用于报错定位。

import { EngineError } from '../types.ts';
import type { Token, TokenType } from './ast.ts';

const KEYWORDS: Readonly<Record<string, TokenType>> = {
  if: 'kw-if',
  else: 'kw-else',
  end: 'kw-end',
  jump: 'kw-jump',
  var: 'kw-var',
  mark: 'kw-mark',
  unmark: 'kw-unmark',
  and: 'and',
  or: 'or',
  not: 'not',
};

const TWO_CHAR: Readonly<Record<string, TokenType>> = {
  '==': 'eq',
  '!=': 'neq',
  '>=': 'gte',
  '<=': 'lte',
};

const ONE_CHAR: Readonly<Record<string, TokenType>> = {
  '+': 'plus',
  '-': 'minus',
  '>': 'gt',
  '<': 'lt',
  '=': 'assign',
  '(': 'lparen',
  ')': 'rparen',
};

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNo = i + 1;
    let pos = 0;

    while (pos < line.length) {
      const ch = line[pos] ?? '';

      if (ch === ' ' || ch === '\t') {
        pos += 1;
        continue;
      }
      if (ch === '#' || ch === '/' || ch === ';') {
        break;
      }

      if (ch >= '0' && ch <= '9') {
        let text = '';
        while (pos < line.length && (line[pos] ?? '') >= '0' && (line[pos] ?? '') <= '9') {
          text += line[pos];
          pos += 1;
        }
        tokens.push({ type: 'number', value: text, line: lineNo });
        continue;
      }

      if (/[A-Za-z_]/.test(ch)) {
        let text = '';
        while (pos < line.length && /[A-Za-z0-9_]/.test(line[pos] ?? '')) {
          text += line[pos];
          pos += 1;
        }
        const keyword = KEYWORDS[text];
        if (keyword !== undefined) {
          tokens.push({ type: keyword, value: text, line: lineNo });
        } else {
          tokens.push({ type: 'ident', value: text, line: lineNo });
        }
        continue;
      }

      if (ch === '"') {
        pos += 1;
        let text = '';
        while (pos < line.length && (line[pos] ?? '') !== '"') {
          text += line[pos];
          pos += 1;
        }
        if (pos >= line.length) {
          throw new EngineError('clife-lex', '字符串没有闭合的引号', lineNo);
        }
        pos += 1;
        tokens.push({ type: 'string', value: text, line: lineNo });
        continue;
      }

      const two = line.slice(pos, pos + 2);
      const twoType = TWO_CHAR[two];
      if (twoType !== undefined) {
        tokens.push({ type: twoType, value: two, line: lineNo });
        pos += 2;
        continue;
      }

      const oneType = ONE_CHAR[ch];
      if (oneType !== undefined) {
        tokens.push({ type: oneType, value: ch, line: lineNo });
        pos += 1;
        continue;
      }

      throw new EngineError('clife-lex', `无法识别的字符 "${ch}"`, lineNo);
    }

    tokens.push({ type: 'newline', value: '\n', line: lineNo });
  }

  tokens.push({ type: 'eof', value: '', line: lines.length + 1 });
  return tokens;
}
