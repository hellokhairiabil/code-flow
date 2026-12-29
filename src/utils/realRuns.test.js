/**
 * Does the drawing match what the code really does? This writes random functions, runs them and compares:
 * every run has to follow the drawn paths, and every drawn path has to happen in some run.
 *
 * Each step and each check yields its own line number, so a run shows which lines it visits,
 * and the test decides what a check returns and which steps fail.
 */
import { test } from 'bun:test'
import { parseFunction } from './astParser'
import { generateNodes } from './nodeGenerator'

const FUNCTIONS = 150
const MOST_RUNS = 20000 // per function, because some paths take several coincidences

/** Repeatable random numbers from 0 to 1. */
const seeded = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

/** A random function: its lines, and for each line the `try` or `catch` that an error on it leaves from. */
function writeFunction(random) {
  const lines = ['function* f() {']
  const guards = {}
  const pick = (list) => list[Math.floor(random() * list.length)]
  const add = (text) => lines.push(text)
  const see = (around) => {
    guards[lines.length + 1] = around.guard
    return `yield ${lines.length + 1}`
  }
  const block = (depth, around) => {
    for (let n = pick([1, 2, 3]); n > 0; n--) statement(depth, around)
  }

  function statement(depth, around) {
    const flat = ['step', 'step', 'step', 'return', 'throw', ...around.jumps]
    const nested = ['if', 'else', 'while', 'endless', 'do', 'switch', 'catch', 'finally', 'both', 'label']
    const kind = pick(depth ? [...flat, ...nested] : flat)
    const inner = (extra) => block(depth - 1, { ...around, ...extra })
    const loopJumps = [...around.jumps.filter((j) => j.includes(' ')), 'break', 'continue']

    // A jump shows up in no run by itself, so a step comes right before it.
    if (kind === 'step' || around.jumps.includes(kind)) add(see(around))
    if (kind === 'step') return
    if (around.jumps.includes(kind)) return add(kind)
    if (kind === 'return' || kind === 'throw') return add(`${kind} ${see(around)}`)

    if (kind === 'if' || kind === 'else') {
      add(`if ((${see(around)}) % 2) {`)
      inner()
      if (kind === 'else') {
        add('} else {')
        inner()
      }
    } else if (kind === 'while') {
      add(`while ((${see(around)}) % 2) {`)
      inner({ jumps: loopJumps })
    } else if (kind === 'endless') {
      add(pick(['while (true) {', 'for (;;) {']))
      add(see(around))
      inner({ jumps: loopJumps })
    } else if (kind === 'do') {
      add('do {')
      inner({ jumps: loopJumps })
      return add(`} while ((${see(around)}) % 2)`)
    } else if (kind === 'label') {
      const name = `l${lines.length}`
      const isLoop = random() < 0.5
      add(isLoop ? `${name}: while ((${see(around)}) % 2) {` : `${name}: {`)
      inner({ jumps: isLoop ? [...loopJumps, `break ${name}`, `continue ${name}`] : [...around.jumps, `break ${name}`] })
    } else if (kind === 'switch') {
      add(`switch ((${see(around)}) % 4) {`)
      for (const test of ['case 0', 'case 1', 'default', 'case 2']) {
        if (random() < 0.3) continue
        add(`${test}:`)
        if (random() < 0.7) inner({ jumps: [...new Set([...around.jumps, 'break'])] })
        if (random() < 0.5) add('break')
      }
    } else {
      const guard = lines.length + 1
      add('try {')
      add(see({ guard }))
      inner({ guard })
      if (kind !== 'finally') {
        add('} catch (e) {')
        inner({ guard: kind === 'both' ? lines.length : around.guard })
      }
      if (kind !== 'catch') {
        add('} finally {')
        add(see(around))
        inner()
        add(see(around))
      }
    }
    add('}')
  }

  block(3, { jumps: [], guard: null })
  add(see({ guard: null })) // shows which paths make it to the end
  add('}')
  return { lines, guards }
}

/** One run: every line it visits, what the test answered there, and whether it ended without a return. */
function run(start, guards, random) {
  const steps = start()
  const visits = []
  try {
    let state = steps.next()
    while (!state.done && visits.length < 80) {
      const fails = guards[state.value] && random() < 0.1
      const answer = Math.floor(random() * 4)
      visits.push({ line: state.value, fails, answer })
      state = fails ? steps.throw(9) : steps.next(answer)
    }
    return { visits, fellOff: state.done && state.value === undefined }
  } catch {
    return { visits, fellOff: false }
  }
}

/** Does this label belong to `answer`? At the end of a block, `repeat` or `error` stands in for the usual label. */
function labelFits({ type }, answer, label) {
  if (type === 'condition') return answer % 2 ? label === 'true' : /^(false|repeat|error)$/.test(label)
  if (type === 'loop') return answer % 2 ? /^(each|repeat)$/.test(label) : /^(done|repeat|error)$/.test(label)
  if (type !== 'switch') return true
  return label.split(', ').some((l) => l === String(answer) || /^(default|no match|repeat|error)$/.test(l))
}

function compare(seed) {
  const random = seeded(seed)
  const { lines, guards } = writeFunction(random)
  const code = lines.join('\n')
  const start = (0, eval)(`(${code})`)
  const nodes = generateNodes(parseFunction(code).ast, code)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const fail = (message) => {
    throw new Error(`${message}\nseed ${seed}\n${lines.map((l, i) => `${i + 1}  ${l}`).join('\n')}`)
  }

  // The node that belongs to a line: a group owns all of its lines, a do loop only the one with its check.
  const nodeAt = {}
  const lineOf = new Map()
  for (const n of nodes) {
    const line = lines[n.lineStart - 1] === 'do {' ? n.lineEnd : n.lineStart
    lineOf.set(n, line)
    for (let l = line; l <= (n.type === 'group' ? n.lineEnd : line); l++) nodeAt[l] = n
  }
  const isSilent = (n) => !lines[lineOf.get(n) - 1].includes('yield')

  // An error inside catch on its way to finally is only drawn when nothing else leads there.
  for (const line in guards) {
    if (!nodeAt[guards[line]]?.connections.some((c) => c.label === 'error')) guards[line] = null
  }

  /** Mark the drawn path between two visits as used. Between them come only nodes that no run shows, like `break`. */
  const used = new Set()
  function follow(from, to, fits) {
    const queue = [{ node: from, path: [] }]
    const seen = new Set()
    for (const { node, path } of queue) {
      for (const c of node.connections) {
        const isFailure = /try|catch/.test(node.type) && c.label === 'error'
        if (node === from ? !fits(c.label) : isFailure) continue
        const next = { node: byId.get(c.target), path: [...path, `${node.id}>${c.target}`] }
        if (next.node === to) return next.path.forEach((edge) => used.add(edge))
        if (isSilent(next.node) && !seen.has(next.node)) queue.push(next)
        seen.add(next.node)
      }
    }
    fail(`A run went from line ${lineOf.get(from)} to line ${lineOf.get(to)}, but the graph has no such path.`)
  }

  /** The first path that is drawn from the start of the function but never happened. */
  function neverUsed() {
    const live = new Set([nodes[0]])
    for (const node of live) {
      for (const c of node.connections) {
        if (!used.has(`${node.id}>${c.target}`)) return `${lineOf.get(node)} to line ${lineOf.get(byId.get(c.target))}`
        live.add(byId.get(c.target))
      }
    }
    const dead = new Set(nodes.filter((n) => n.warnings.some((w) => w.code === 'unreachable')))
    for (const node of dead) for (const c of node.connections) dead.add(byId.get(c.target))
    const loose = nodes.find((n) => !live.has(n) && !dead.has(n))
    if (loose) fail(`Nothing leads to line ${lineOf.get(loose)}, and it is not flagged as unreachable.`)
  }

  let fellOff = false
  let unused
  for (let i = 0; i < MOST_RUNS; i++) {
    if (i && i % 100 === 0 && !(unused = neverUsed())) break
    const result = run(start, guards, random)
    fellOff ||= result.fellOff
    let last = { node: nodes[0], line: 0 }
    for (const visit of result.visits) {
      const node = nodeAt[visit.line]
      const { answer, fails } = last
      if (fails) follow(nodeAt[guards[last.line]], node, (label) => label === 'error')
      else if (node !== last.node || visit.line !== last.line + 1) follow(last.node, node, (label) => labelFits(last.node, answer, label))
      last = { ...visit, node }
    }
  }
  if (unused) fail(`The graph has a path from line ${unused}, but no run ever took it.`)

  const warned = nodes[0].warnings.some((w) => w.code === 'missing-return')
  if (warned !== (fellOff && nodes.some((n) => n.type === 'return'))) {
    fail(warned ? 'Every run returns a value, yet the graph warns about it.' : 'Some runs return nothing, and the graph does not warn.')
  }
}

test('real runs follow the graph, and the graph has no path that never happens', () => {
  for (let seed = 1; seed <= FUNCTIONS; seed++) compare(seed)
})
