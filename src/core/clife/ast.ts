// Clife 的语法树与字节码定义。
// Clife 只为文字小说服务：变量、加减、比较、逻辑、条件、跳转、标记。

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
  | 'and'
  | 'or'
  | 'not'
  | 'kw-if'
  | 'kw-else'
  | 'kw-end'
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

/** 栈式字节码。jump 用指令下标，标签跳转单独一条。 */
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
  | { readonly op: 'mark'; readonly name: string }
  | { readonly op: 'unmark'; readonly name: string }
  | { readonly op: 'jumplabel'; readonly label: string }
  | { readonly op: 'halt' };
