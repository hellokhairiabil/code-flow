import * as parser from '@babel/parser'

/**
 * Parse a JS function string into a Babel AST.
 * Returns { ast } on success or { error: "message" } on failure.
 */
export function parseFunction(code) {
  try {
    const ast = parser.parse(code, {
      sourceType: 'module',
      plugins: ['asyncGenerators', 'classProperties', 'optionalChaining', 'nullishCoalescingOperator'],
      errorRecovery: false,
      attachComment: true,
      createParenthesizedExpressions: true,
      // Preserve location info
      ranges: true,
    })
    return { ast }
  } catch (err) {
    return { error: err.message || 'Syntax error' }
  }
}
