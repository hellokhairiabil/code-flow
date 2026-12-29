/**
 * nodeGenerator.js
 * Walks a Babel AST function declaration/expression and produces
 * an array of FlowCode node objects matching the schema.
 */
import { defaultFunction, findFunctions } from './findFunctions'

let nodeCounter = 0
let deadDepth = 0 // >0 while walking code that can never run
let frames = [] // enclosing loops, switches, labelled blocks and tries, innermost last

function nextId() {
  nodeCounter++
  return `node_${nodeCounter}`
}

function codeLines(rawCode, start, end) {
  const lines = rawCode.split('\n')
  return lines.slice(start - 1, end).join('\n').trim()
}

function labelFromNode(astNode, rawCode) {
  const line = codeLines(rawCode, astNode.loc.start.line, astNode.loc.start.line)
  return line.trim().slice(0, 40)
}

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** The code of one expression, or its first line when it spans several. */
function expressionText({ loc: { start, end } }, rawCode) {
  const line = rawCode.split('\n')[start.line - 1]
  return line.slice(start.column, start.line === end.line ? end.column : undefined).trim()
}

/**
 * Determines edgeType based on target node type
 */
function edgeTypeForTarget(targetType) {
  if (targetType === 'throw' || targetType === 'catch') return 'error'
  if (targetType === 'return') return 'happy'
  return 'unknown'
}

function paramName(p) {
  switch (p.type) {
    case 'TSParameterProperty': return paramName(p.parameter)
    case 'AssignmentPattern': return paramName(p.left)
    case 'RestElement': return `...${paramName(p.argument)}`
    case 'ObjectPattern': return '{…}'
    case 'ArrayPattern': return '[…]'
    default: return p.name ?? '?'
  }
}

/**
 * Main export: given a Babel AST and the original raw code string,
 * returns an array of FlowCode node objects for one of its functions.
 */
export function generateNodes(ast, rawCode, fn = defaultFunction(findFunctions(ast))) {
  nodeCounter = 0
  if (!fn) return []

  const funcNode = fn.node
  const nodes = []

  // ─── Entry node ─────────────────────────────────────────────
  const entryId = nextId()
  const params = funcNode.params.map(paramName).join(', ')
  const asyncPrefix = funcNode.async ? 'async ' : ''
  const entryLabel = `${asyncPrefix}${fn.name}(${params})`.slice(0, 40)

  nodes.push({
    id: entryId,
    type: 'entry',
    label: entryLabel,
    code: codeLines(rawCode, funcNode.loc.start.line, funcNode.loc.end.line),
    lineStart: funcNode.loc.start.line,
    lineEnd: funcNode.loc.end.line,
    connections: [],
    warnings: [],
  })


  // Walk the body as a control-flow graph: every block reports where it
  // starts and which paths are still open (and with which label) after it.
  deadDepth = 0
  frames = []
  const isBlockBody = funcNode.body.type === 'BlockStatement'
  const body = isBlockBody
    ? walkStatements(funcNode.body.body, rawCode, nodes)
    : { entry: null, exits: [] }
  if (body.entry) connect(nodes, entryId, body.entry, '')

  // ─── Static checks on the whole function ───────────────────
  const returnsValue = nodes.some((n) => n.type === 'return' && n.hasValue)
  if (isBlockBody && returnsValue && (body.exits.length > 0 || !body.entry)) {
    nodes[0].warnings.push({
      severity: 'warning',
      code: 'missing-return',
      message: 'Some paths reach the end of the function without returning a value, so the caller gets undefined.',
    })
  }

  for (const n of nodes) n.summary = describe(n, nodes)
  return nodes
}

// ─── Plain-language description for the inspector ─────────────
function describe(node, nodes) {
  const out = node.connections
  const to = (c) => `"${getNode(nodes, c.target)?.label ?? c.target}"`
  const by = (label) => out.find((c) => c.label === label)
  switch (node.type) {
    case 'entry':
      return 'Where the function starts. Every run begins here.'
    case 'condition': {
      const t = by('true'), f = by('false')
      return `Checks a condition. ${t ? `If true, goes to ${to(t)}.` : ''} ${f ? `Otherwise, goes to ${to(f)}.` : 'Otherwise, it moves on.'}`.trim()
    }
    case 'switch':
      return 'Compares one value with every case and follows the first that matches.'
    case 'loop': {
      if (node.endless) return 'Repeats its body without end. Only a break, return or throw inside it gets out.'
      const d = by('done')
      return `Repeats its body for each iteration${d ? `, then continues to ${to(d)}` : ''}.`
    }
    case 'try': {
      const e = by('error')
      return `Runs the guarded block.${e ? ` If anything inside throws, control jumps to ${to(e)}.` : ''}`
    }
    case 'catch':
      return 'Runs only when something in the try block throws. The error is available as the caught variable.'
    case 'call':
      return 'Waits for an async operation to finish before moving on. If it rejects, it throws here.'
    case 'finally':
      return 'Runs on every way out of the try block. A path that was already returning, throwing or jumping away still does that afterwards, the others move on.'
    case 'return':
      return `Ends the function ${node.hasValue ? 'and hands a value back to the caller' : 'without a value'}${out[0] ? ', once finally has run' : ''}.`
    case 'throw':
      if (!out[0]) return 'Throws an error to the caller and ends the function.'
      return getNodeType(nodes, out[0].target) === 'finally'
        ? 'Throws an error. Finally runs first, then the error goes on.'
        : `Throws an error, which ${to(out[0])} handles.`
    case 'break':
      return `Jumps out early${out[0] ? ` and continues to ${to(out[0])}` : ''}, skipping whatever is left inside.`
    case 'continue':
      return `Skips the rest of this iteration${out[0] ? ` and goes to ${to(out[0])}` : ''}.`
    case 'group':
      return 'Plain statements that run one after another with no branching.'
    default:
      return ''
  }
}

function getNode(nodes, id) {
  return nodes.find((n) => n.id === id)
}

function getNodeType(nodes, id) {
  const n = getNode(nodes, id)
  return n ? n.type : 'unknown'
}

function connect(nodes, fromId, toId, label) {
  const from = getNode(nodes, fromId)
  if (!from || from.connections.some((c) => c.target === toId)) return
  from.connections.push({
    target: toId,
    label,
    edgeType: label === 'error' ? 'error' : edgeTypeForTarget(getNodeType(nodes, toId)),
  })
}

/** Join every open path to `toId`. */
function wire(nodes, exits, toId) {
  for (const e of exits) connect(nodes, e.id, toId, e.label)
}

function makeNode(nodes, type, label, rawCode, start, end, codeEnd = end) {
  const id = nextId()
  nodes.push({
    id,
    type,
    label,
    code: codeLines(rawCode, start, codeEnd),
    lineStart: start,
    lineEnd: end,
    connections: [],
    warnings: [],
  })
  return id
}

function markUnreachable(nodes, id) {
  getNode(nodes, id).warnings.push({
    severity: 'warning',
    code: 'unreachable',
    message: 'Unreachable code: every path before this returns, throws, jumps away or loops forever.',
  })
}

/**
 * Walk a list of statements.
 * Returns { entry, exits }:
 *   entry – id of the first node (null for an empty block)
 *   exits – open paths [{ id, label }] that continue to whatever comes next.
 *           Empty when every path ends in return/throw/break/continue.
 * Consecutive simple statements are grouped into one "group" node.
 */
function walkStatements(statements, rawCode, nodes) {
  let entry = null
  let exits = null // null = nothing emitted yet
  let groupBuffer = []
  let unreachableMarked = false

  function append(block) {
    if (!block.entry) return
    if (exits === null) {
      entry = block.entry
    } else if (exits.length === 0) {
      // No earlier path gets here: this code can never run.
      if (!unreachableMarked) {
        markUnreachable(nodes, block.entry)
        unreachableMarked = true
      }
    } else {
      wire(nodes, exits, block.entry)
    }
    exits = exits && exits.length === 0 ? [] : block.exits
  }

  function flushGroup() {
    if (groupBuffer.length === 0) return
    const first = groupBuffer[0]
    const last = groupBuffer[groupBuffer.length - 1]
    const id = makeNode(
      nodes, 'group', labelFromNode(first, rawCode), rawCode,
      first.loc.start.line, last.loc.end.line
    )
    groupBuffer = []
    append({ entry: id, exits: [{ id, label: '' }] })
  }

  for (const stmt of statements.flatMap(inline)) {
    if (isBranchingStatement(stmt)) {
      flushGroup()
      const dead = exits?.length === 0
      if (dead) deadDepth++
      const block = processBranchingStatement(stmt, rawCode, nodes)
      if (dead) deadDepth--
      append(block)
    } else {
      groupBuffer.push(stmt)
    }
  }
  flushGroup()

  return { entry, exits: exits ?? [] }
}

/** Walk statements with `frame` around them, so a path that leaves them early can find it. */
function walkInside(frame, statements, rawCode, nodes) {
  frame.dead = deadDepth > 0
  frames.push(frame)
  const block = walkStatements(statements, rawCode, nodes)
  frames.pop()
  return block
}

/**
 * Send paths that leave early (`kind` is return, throw, break or continue) to the innermost frame
 * that stops them. `finally` stops every path until it has run, `catch` stops a throw, and loops,
 * switches and labels stop the jumps meant for them. With nothing in the way, the path simply ends.
 */
function leave(nodes, exits, kind, label) {
  if (exits.length === 0) return // a finally that returns or throws itself cancels what was on its way
  const frame = frames.findLast((f) => {
    if (f.waiting) return true
    if (kind === 'throw') return f.thrown
    if (label) return f.labels?.includes(label)
    return kind === 'continue' ? f.continues : kind === 'break' && (f.continues || f.isSwitch)
  })
  // Code that never runs must not add a path into live code.
  if (!frame || (deadDepth > 0 && !frame.dead)) return

  if (kind === 'throw') exits = exits.map((e) => ({ ...e, label: 'error' }))
  if (kind === 'throw' && frame.thrown) frame.thrown.push(...exits)
  else if (frame.waiting) frame.waiting.push({ exits, kind, label })
  else if (kind === 'continue') frame.continues.push(...exits)
  else frame.breaks.push(...exits.map((e) => ({ ...e, label: e.label || (frame.continues ? 'done' : '') })))
}

/** A bare `{ … }` only limits the scope of variables, so its statements run in line with the rest. */
function inline(stmt) {
  if (stmt.type === 'BlockStatement') return stmt.body.flatMap(inline)
  return stmt.type === 'EmptyStatement' ? [] : [stmt]
}

/**
 * Returns true for AST nodes that get their own dedicated FlowCode node
 * (i.e., they cannot be grouped with siblings).
 */
function isBranchingStatement(stmt) {
  if (!stmt) return false
  switch (stmt.type) {
    case 'IfStatement':
    case 'SwitchStatement':
    case 'ForStatement':
    case 'WhileStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'DoWhileStatement':
    case 'ReturnStatement':
    case 'ThrowStatement':
    case 'TryStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'LabeledStatement':
      return true
    case 'ExpressionStatement':
      return stmt.expression.type === 'AwaitExpression'
    case 'VariableDeclaration':
      return stmt.declarations.some((d) => d.init?.type === 'AwaitExpression')
    default:
      return false
  }
}

function processBranchingStatement(stmt, rawCode, nodes) {
  switch (stmt.type) {
    case 'IfStatement':
      return processIf(stmt, rawCode, nodes)
    case 'SwitchStatement':
      return processSwitch(stmt, rawCode, nodes)
    case 'ForStatement':
    case 'WhileStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'DoWhileStatement':
      return processLoop(stmt, rawCode, nodes)
    case 'ReturnStatement':
    case 'ThrowStatement':
      return processTerminal(stmt, rawCode, nodes)
    case 'TryStatement':
      return processTry(stmt, rawCode, nodes)
    case 'BreakStatement':
    case 'ContinueStatement':
      return processJump(stmt, rawCode, nodes)
    case 'LabeledStatement':
      return processLabeled(stmt, rawCode, nodes)
    case 'ExpressionStatement':
    case 'VariableDeclaration':
      return processAwait(stmt, rawCode, nodes)
    default:
      return { entry: null, exits: [] }
  }
}

const blockBody = (s) => (!s ? [] : s.type === 'BlockStatement' ? s.body : [s])

/** Re-label a branch's open paths when the branch is a pass-through. */
function branch(nodes, condId, block, label) {
  if (!block.entry) return [{ id: condId, label }] // empty branch: condition flows straight on
  connect(nodes, condId, block.entry, label)
  return block.exits
}

function processIf(stmt, rawCode, nodes) {
  const id = makeNode(
    nodes, 'condition', labelFromNode(stmt, rawCode), rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )

  const yes = walkStatements(blockBody(stmt.consequent), rawCode, nodes)
  // No `else`: the false path skips the block and continues to the next statement.
  const no = stmt.alternate
    ? walkStatements(blockBody(stmt.alternate), rawCode, nodes)
    : { entry: null, exits: [] }

  return {
    entry: id,
    exits: [...branch(nodes, id, yes, 'true'), ...branch(nodes, id, no, 'false')],
  }
}

function processSwitch(stmt, rawCode, nodes) {
  const id = makeNode(
    nodes, 'switch', labelFromNode(stmt, rawCode), rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )
  const frame = { isSwitch: true, breaks: [] }

  let tests = [] // cases waiting for a body: `case 1: case 2: …` share the next one
  const idle = [] // cases that do nothing and go straight on
  let falling = [] // open paths of the previous case, which fall into the next body
  for (const c of stmt.cases) {
    tests.push(c.test ? cut(expressionText(c.test, rawCode), 24) : 'default')
    const statements = c.consequent.flatMap(inline)
    const last = statements.at(-1)
    // A closing `break` only marks the end of the case, so it gets no node of its own.
    const closed = last?.type === 'BreakStatement' && !last.label
    const body = walkInside(frame, closed ? statements.slice(0, -1) : statements, rawCode, nodes)
    if (body.entry) {
      connect(nodes, id, body.entry, cut(tests.join(', '), 32))
      wire(nodes, falling, body.entry)
      falling = body.exits
    } else if (closed) {
      idle.push(...tests)
    } else {
      continue
    }
    tests = []
    if (closed) {
      frame.breaks.push(...falling)
      falling = []
    }
  }

  idle.push(...tests)
  if (stmt.cases.every((c) => c.test)) idle.push('no match')
  const straight = idle.length ? [{ id, label: cut(idle.join(', '), 32) }] : []
  return { entry: id, exits: [...falling, ...frame.breaks, ...straight] }
}

function processLoop(stmt, rawCode, nodes, labels = []) {
  const isDo = stmt.type === 'DoWhileStatement'
  const label = isDo ? `while (${expressionText(stmt.test, rawCode)})`.slice(0, 40) : labelFromNode(stmt, rawCode)
  const id = makeNode(nodes, 'loop', label, rawCode, stmt.loc.start.line, stmt.loc.end.line)
  const endless = isEndless(stmt)
  getNode(nodes, id).endless = endless

  const frame = { labels, breaks: [], continues: [] }
  const body = walkInside(frame, blockBody(stmt.body), rawCode, nodes)
  const round = [...body.exits, ...frame.continues] // paths that reach the end of an iteration
  const exits = endless ? frame.breaks : [{ id, label: 'done' }, ...frame.breaks]
  if (!body.entry) return { entry: id, exits }

  if (!isDo) {
    connect(nodes, id, body.entry, 'each')
    wire(nodes, round.map((e) => ({ ...e, label: 'repeat' })), id)
    return { entry: id, exits }
  }
  // A do loop starts with its body and only then reaches the check, if anything gets that far.
  wire(nodes, round, id)
  connect(nodes, id, body.entry, 'repeat')
  if (round.length === 0) markUnreachable(nodes, id)
  return { entry: body.entry, exits: round.length ? exits : frame.breaks }
}

/** `while (true)` and `for (;;)` never finish on their own. */
function isEndless({ type, test }) {
  if (type === 'ForStatement' && !test) return true
  return /^(Boolean|Numeric)Literal$/.test(test?.type) && !!test.value
}

/** `label: loop` passes its labels to the loop; `label: { … }` can only be left with `break label`. */
function processLabeled(stmt, rawCode, nodes) {
  const labels = []
  let inner = stmt
  while (inner.type === 'LabeledStatement') {
    labels.push(inner.label.name)
    inner = inner.body
  }
  if (/^(For|While|DoWhile)/.test(inner.type)) return processLoop(inner, rawCode, nodes, labels)

  const frame = { labels, breaks: [] }
  const body = walkInside(frame, blockBody(inner), rawCode, nodes)
  return { entry: body.entry, exits: [...body.exits, ...frame.breaks] }
}

function processJump(stmt, rawCode, nodes) {
  const kind = stmt.type === 'BreakStatement' ? 'break' : 'continue'
  const name = stmt.label?.name
  const id = makeNode(
    nodes, kind, name ? `${kind} ${name}`.slice(0, 40) : kind, rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )
  leave(nodes, [{ id, label: '' }], kind, name)
  return { entry: id, exits: [] } // nothing continues to the next statement
}

function processTerminal(stmt, rawCode, nodes) {
  const type = stmt.type === 'ReturnStatement' ? 'return' : 'throw'
  const id = makeNode(
    nodes, type, labelFromNode(stmt, rawCode), rawCode,
    stmt.loc.start.line, stmt.loc.end.line
  )
  if (type === 'return') getNode(nodes, id).hasValue = !!stmt.argument
  leave(nodes, [{ id, label: '' }], type)
  return { entry: id, exits: [] } // nothing continues to the next statement
}

function processTry(stmt, rawCode, nodes) {
  const { block, handler, finalizer } = stmt
  const tryId = makeNode(
    nodes, 'try', `try (${stmt.loc.start.line}–${stmt.loc.end.line})`, rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )

  const frame = { thrown: handler && [], waiting: finalizer && [] }
  const tryBody = walkInside(frame, block.body, rawCode, nodes)
  let exits = tryBody.entry ? tryBody.exits : [{ id: tryId, label: '' }]
  if (tryBody.entry) connect(nodes, tryId, tryBody.entry, '')
  let lastPart = tryId

  if (handler) {
    const param = handler.param?.name ?? ''
    const catchId = makeNode(
      nodes, 'catch', `catch (${param})`.slice(0, 40), rawCode,
      handler.loc.start.line, handler.loc.end.line,
    )
    connect(nodes, tryId, catchId, 'error')
    wire(nodes, frame.thrown, catchId)
    frame.thrown = null // an error inside catch is no longer caught here
    lastPart = catchId

    const catchBody = walkInside(frame, handler.body.body, rawCode, nodes)
    if (!catchBody.entry) {
      getNode(nodes, catchId).warnings.push({
        severity: 'error',
        code: 'empty-catch',
        message: 'Empty catch block: the error is swallowed silently and the caller never finds out.',
      })
    }
    if (catchBody.entry) connect(nodes, catchId, catchBody.entry, '')
    exits = [...exits, ...(catchBody.entry ? catchBody.exits : [{ id: catchId, label: '' }])]
  }

  if (!finalizer) return { entry: tryId, exits }

  const finallyId = makeNode(
    nodes, 'finally', 'finally', rawCode,
    finalizer.loc.start.line, finalizer.loc.end.line,
  )
  // An uncaught error gets here too. When there is a catch, that is only drawn if nothing else leads here.
  if (!handler || !(exits.length || frame.waiting.length)) {
    frame.waiting.push({ exits: [{ id: lastPart, label: 'error' }], kind: 'throw' })
  }
  wire(nodes, [...exits, ...frame.waiting.flatMap((w) => w.exits)], finallyId)

  const fin = walkStatements(finalizer.body, rawCode, nodes)
  if (fin.entry) connect(nodes, finallyId, fin.entry, '')
  const out = fin.entry ? fin.exits : [{ id: finallyId, label: '' }]
  // Once finally is done, every path that was leaving carries on to where it was going.
  for (const { kind, label } of frame.waiting) leave(nodes, out, kind, label)
  return { entry: tryId, exits: exits.length ? out : [] }
}

function processAwait(stmt, rawCode, nodes) {
  const id = makeNode(
    nodes, 'call', labelFromNode(stmt, rawCode), rawCode,
    stmt.loc.start.line, stmt.loc.end.line
  )
  if (!frames.some((f) => f.thrown)) {
    getNode(nodes, id).warnings.push({
      severity: 'warning',
      code: 'unhandled-await',
      message: 'Awaited outside try/catch: if this rejects, the error goes straight to the caller.',
    })
  }
  return { entry: id, exits: [{ id, label: '' }] }
}
