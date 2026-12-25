// Clife 的语法树与字节码定义。
//
// Clife 是 ECLive 唯一的叙事语言：标签（label）、媒体声明（media）、正文（say）、
// 选项（choice）、顺序续接（next）、跳转（jump）、变量与条件，全部是 Clife 语法的一部分。
// 不再存在“另一套标签语言”。

import type { MediaType } from '../types.ts';

export type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'plus'
  | 'minus'
  | 'eq'
  | 'neq'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'assign'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'colon'
  | 'arrow'
  | 'and'
  | 'or'
  | 'not'
  | 'kw-label'
  | 'kw-end'
  | 'kw-say'
  | 'kw-media'
  | 'kw-choice'
  | 'kw-next'
  | 'kw-if'
  | 'kw-else'
  | 'kw-jump'
  | 'kw-var'
  | 'kw-mark'
  | 'kw-unmark'
  | 'newline'
  | 'eof';

export type Token = {
  readonly type: TokenType;
  readonly value: string;
  readonly line: number;
};

export type Expr =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'var'; readonly name: string }
  | {
      readonly kind: 'binary';
      readonly op: '+' | '-' | '==' | '!=' | '>' | '<' | '>=' | '<=';
      readonly left: Expr;
      readonly right: Expr;
    }
  | { readonly kind: 'and'; readonly left: Expr; readonly right: Expr }
  | { readonly kind: 'or'; readonly left: Expr; readonly right: Expr }
  | { readonly kind: 'not'; readonly value: Expr };

export type Stmt =
  | { readonly kind: 'say'; readonly text: string; readonly line: number }
  | { readonly kind: 'media'; readonly mediaType: MediaType; readonly path: string; readonly line: number }
  | { readonly kind: 'choice'; readonly text: string; readonly target: string; readonly line: number }
  | { readonly kind: 'next'; readonly target: string; readonly line: number }
  | { readonly kind: 'declare'; readonly name: string; readonly value: Expr; readonly line: number }
  | { readonly kind: 'assign'; readonly name: string; readonly value: Expr; readonly line: number }
  | { readonly kind: 'jump'; readonly target: string; readonly line: number }
  | { readonly kind: 'mark'; readonly name: string; readonly line: number }
  | { readonly kind: 'unmark'; readonly name: string; readonly line: number }
  | {
      readonly kind: 'if';
      readonly cond: Expr;
      readonly then: readonly Stmt[];
      readonly otherwise: readonly Stmt[];
      readonly line: number;
    };

/** 一个标签：名字 + 媒体类型集合 + 标签体。 */
export type LabelDecl = {
  readonly name: string;
  readonly media: readonly MediaType[];
  readonly body: readonly Stmt[];
  readonly line: number;
};

/** 一整部作品 = 一组标签。 */
export type Program = {
  readonly labels: readonly LabelDecl[];
};

/** 栈式字节码。if/else 的跳转在编译期回填成指令下标。 */
export type Op =
  | { readonly op: 'push'; readonly value: number }
  | { readonly op: 'pushs'; readonly value: string }
  | { readonly op: 'load'; readonly name: string }
  | { readonly op: 'store'; readonly name: string }
  | { readonly op: 'declare'; readonly name: string }
  | { readonly op: 'add' }
  | { readonly op: 'sub' }
  | { readonly op: 'eq' }
  | { readonly op: 'neq' }
  | { readonly op: 'gt' }
  | { readonly op: 'lt' }
  | { readonly op: 'gte' }
  | { readonly op: 'lte' }
  | { readonly op: 'not' }
  | { readonly op: 'and' }
  | { readonly op: 'or' }
  | { readonly op: 'jmp'; readonly target: number }
  | { readonly op: 'jz'; readonly target: number }
  | { readonly op: 'say'; readonly text: string }
  | { readonly op: 'media'; readonly mediaType: MediaType; readonly path: string }
  | { readonly op: 'choicereg'; readonly text: string; readonly target: string }
  | { readonly op: 'nextreg'; readonly target: string }
  | { readonly op: 'mark'; readonly name: string }
  | { readonly op: 'unmark'; readonly name: string }
  | { readonly op: 'jumplabel'; readonly label: string }
  | { readonly op: 'halt' };

/** 编译结果：每个标签一段字节码，加一张媒体类型表。 */
export type CompiledProgram = {
  readonly order: readonly string[];
  readonly labels: ReadonlyMap<string, readonly Op[]>;
  readonly media: ReadonlyMap<string, readonly MediaType[]>;
};
