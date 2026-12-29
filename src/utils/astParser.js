import * as parser from '@babel/parser'

// Code as pasted, then as a method copied out of a class, then out of an object.
// The wrapper sits on line 0, so line numbers still match the pasted code.
const WRAPPERS = [
  { startLine: 1, open: '', close: '' },
  { startLine: 0, open: '(class {\n', close: '\n})' },
  { startLine: 0, open: '({\n', close: '\n})' },
]

// `<T>value` casts clash with JSX, so the second try leaves JSX out.
const SYNTAXES = [
  ['typescript', 'decorators-legacy', 'jsx'],
  ['typescript', 'decorators-legacy'],
]

/**
 * Parse JavaScript or TypeScript, with or without JSX, into a Babel AST.
 * Returns { ast } on success or { error: "message" } on failure.
 */
export function parseFunction(code) {
  let firstError
  for (const { startLine, open, close } of WRAPPERS) {
    for (const plugins of SYNTAXES) {
      try {
        const ast = parser.parse(open + code + close, {
          sourceType: 'module',
          startLine,
          plugins,
          errorRecovery: false,
          attachComment: true,
          createParenthesizedExpressions: true,
          // Preserve location info
          ranges: true,
        })
        return { ast }
      } catch (err) {
        firstError ??= err
      }
    }
  }
  return { error: firstError.message || 'Syntax error' }
}
