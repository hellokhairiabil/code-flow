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
    case 'return':
      return node.hasValue ? 'Ends the function and hands a value back to the caller.' : 'Ends the function without a value.'
    case 'throw':
      return out[0] ? `Throws an error, which ${to(out[0])} handles.` : 'Throws an error to the caller and ends the function.'
    case 'break':
      return `Jumps out early${out[0] ? ` and continues to ${to(out[0])}` : ''}, skipping whatever is left inside.`
    case 'continue':
      return `Skips the rest of this iteration${out[0] ? ` and goes back to ${to(out[0])}` : ''}.`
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
      // Every earlier path returned, threw or jumped away: this code can never run.
      if (!unreachableMarked) {
        getNode(nodes, block.entry).warnings.push({
          severity: 'warning',
          code: 'unreachable',
          message: 'Unreachable code: every path before this returns, throws or jumps away.',
        })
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
  const frame = { isSwitch: true, labels: [], breaks: [] }
  frames.push(frame)

  let tests = [] // cases waiting for a body: `case 1: case 2: …` share the next one
  const idle = [] // cases that do nothing and go straight on
  let falling = [] // open paths of the previous case, which fall into the next body
  for (const c of stmt.cases) {
    tests.push(c.test ? cut(expressionText(c.test, rawCode), 24) : 'default')
    const statements = c.consequent.flatMap(inline)
    const last = statements.at(-1)
    // A closing `break` only marks the end of the case, so it gets no node of its own.
    const closed = last?.type === 'BreakStatement' && !last.label
    const body = walkStatements(closed ? statements.slice(0, -1) : statements, rawCode, nodes)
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
  frames.pop()

  idle.push(...tests)
  if (stmt.cases.every((c) => c.test)) idle.push('no match')
  const straight = idle.length ? [{ id, label: cut(idle.join(', '), 32) }] : []
  return { entry: id, exits: [...falling, ...frame.breaks, ...straight] }
}

function processLoop(stmt, rawCode, nodes, labels = []) {
  const id = makeNode(
    nodes, 'loop', labelFromNode(stmt, rawCode), rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )
  const frame = { loopId: id, labels, breaks: [] }
  frames.push(frame)
  const body = walkStatements(blockBody(stmt.body), rawCode, nodes)
  frames.pop()
  if (body.entry) {
    connect(nodes, id, body.entry, 'each')
    // End of the body goes round again.
    wire(nodes, body.exits.map((e) => ({ ...e, label: 'repeat' })), id)
  }
  return { entry: id, exits: [{ id, label: 'done' }, ...frame.breaks] }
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
  frames.push(frame)
  const body = walkStatements(blockBody(inner), rawCode, nodes)
  frames.pop()
  return { entry: body.entry, exits: [...body.exits, ...frame.breaks] }
}

function processJump(stmt, rawCode, nodes) {
  const isBreak = stmt.type === 'BreakStatement'
  const name = stmt.label?.name
  const keyword = isBreak ? 'break' : 'continue'
  const id = makeNode(
    nodes, keyword, name ? `${keyword} ${name}`.slice(0, 40) : keyword, rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )
  // A jump that never runs must not add a path into live code.
  if (deadDepth === 0) {
    const target = frames.findLast((f) => (name ? f.labels?.includes(name) : f.loopId || (isBreak && f.isSwitch)))
    if (isBreak) target.breaks.push({ id, label: target.loopId ? 'done' : '' })
    else connect(nodes, id, target.loopId, 'repeat')
  }
  return { entry: id, exits: [] } // ends the path here; the target picks it up
}

function processTerminal(stmt, rawCode, nodes) {
  const type = stmt.type === 'ReturnStatement' ? 'return' : 'throw'
  const id = makeNode(
    nodes, type, labelFromNode(stmt, rawCode), rawCode,
    stmt.loc.start.line, stmt.loc.end.line
  )
  if (type === 'return') getNode(nodes, id).hasValue = !!stmt.argument
  // A throw inside try is not the end: the closest try with a catch picks it up.
  else if (deadDepth === 0) frames.findLast((f) => f.thrown)?.thrown.push({ id, label: 'error' })
  return { entry: id, exits: [] } // ends the path
}

function processTry(stmt, rawCode, nodes) {
  const tryId = makeNode(
    nodes, 'try', `try (${stmt.loc.start.line}–${stmt.loc.end.line})`, rawCode,
    stmt.loc.start.line, stmt.loc.end.line,
  )

  const frame = stmt.handler ? { thrown: [] } : {}
  frames.push(frame)
  const tryBody = walkStatements(stmt.block.body, rawCode, nodes)
  frames.pop()
  let exits = tryBody.entry ? tryBody.exits : [{ id: tryId, label: '' }]
  if (tryBody.entry) connect(nodes, tryId, tryBody.entry, '')

  if (stmt.handler) {
    const param = stmt.handler.param?.name ?? ''
    const catchId = makeNode(
      nodes, 'catch', `catch (${param})`.slice(0, 40), rawCode,
      stmt.handler.loc.start.line, stmt.handler.loc.end.line,
    )
    connect(nodes, tryId, catchId, 'error')
    wire(nodes, frame.thrown, catchId)

    const catchBody = walkStatements(stmt.handler.body.body, rawCode, nodes)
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

  if (stmt.finalizer) {
    const fin = walkStatements(stmt.finalizer.body, rawCode, nodes)
    if (fin.entry) {
      wire(nodes, exits, fin.entry)
      exits = fin.exits
    }
  }

  return { entry: tryId, exits }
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
