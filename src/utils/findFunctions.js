/**
 * findFunctions.js
 * Lists every function in the code, so the reader can choose which one to draw.
 */

export const FUNCTION = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/

/** The AST nodes directly under `n`. */
export function children(n) {
  const found = []
  for (const key in n) {
    if (key === 'loc' || key === 'extra' || key.endsWith('Comments')) continue
    for (const child of [n[key]].flat()) if (typeof child?.type === 'string') found.push(child)
  }
  return found
}

const join = (owner, name) => [owner, name].filter(Boolean).join('.')

/** `load`, `'load'` or `#load`. Empty for patterns and computed keys. */
function keyName(key) {
  if (key.type === 'PrivateName') return `#${key.id.name}`
  const name = key.name ?? key.value ?? ''
  return typeof name === 'object' ? '' : String(name)
}

/** `a.b.c`, or as much of it as can be read as a name. */
function pathName(n) {
  if (/MemberExpression$/.test(n.type)) return join(pathName(n.object), n.computed ? '' : keyName(n.property))
  if (n.type === 'ThisExpression') return 'this'
  return n.type === 'Identifier' ? n.name : ''
}

/** The name `child` gets from its place inside `parent`; `name` is what the parent itself got. */
function nameInside(parent, child, name) {
  switch (parent.type) {
    case 'VariableDeclarator':
      return child === parent.init ? keyName(parent.id) : ''
    case 'AssignmentExpression':
      return child === parent.right ? pathName(parent.left) : ''
    case 'ClassDeclaration':
    case 'ClassExpression':
      return parent.id?.name ?? name
    case 'ObjectProperty':
    case 'ClassProperty':
    case 'ClassPrivateProperty':
      return join(name, keyName(parent.key))
    case 'JSXAttribute':
      return keyName(parent.name)
    case 'CallExpression':
    case 'OptionalCallExpression':
    case 'NewExpression':
      if (child === parent.callee) return ''
      return [name, `${pathName(parent.callee)} callback`.trim()].filter(Boolean).join(': ')
    case 'BlockStatement':
      return ''
    default:
      return name
  }
}

/** Every function with a body to walk, in source order: [{ node, name, line, top }]. */
export function findFunctions(ast) {
  const found = []

  function visit(n, name, top) {
    if (FUNCTION.test(n.type)) {
      const own = n.key ? join(name, keyName(n.key)) : n.id?.name ?? name
      found.push({ node: n, name: own || 'anonymous', line: n.loc.start.line, top })
      name = ''
      top = false
    }
    for (const child of children(n)) {
      visit(child, nameInside(n, child, name), top && !n.arguments?.includes(child))
    }
  }
  visit(ast.program, '', true)
  found.sort((a, b) => a.node.start - b.node.start)

  // `x => x + 1` has nothing to draw, so it only counts when it is all there is.
  const withBody = found.filter((f) => f.node.body.type === 'BlockStatement')
  return withBody.length ? withBody : found
}

/** The one to draw first: a function the code declares itself, before callbacks and nested ones. */
export const defaultFunction = (functions) => functions.find((f) => f.top) ?? functions[0]
