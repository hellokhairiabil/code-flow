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

// Errors that only say the code was copied out of its class or function, not that it is broken.
const OUT_OF_PLACE = ['IllegalReturn', 'SuperNotAllowed', 'UnexpectedSuper', 'InvalidPrivateFieldResolution']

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
          errorRecovery: true, // collects errors in ast.errors where it can, instead of throwing
          attachComment: true,
          createParenthesizedExpressions: true,
          // Preserve location info
          ranges: true,
        })
        const broken = ast.errors.find((err) => !OUT_OF_PLACE.includes(err.reasonCode))
        if (broken) throw broken
        return { ast }
      } catch (err) {
        firstError ??= err
      }
    }
  }
  return { error: firstError.message || 'Syntax error' }
}
