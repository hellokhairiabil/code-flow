import { expect, test } from 'bun:test'
import { parseFunction } from './astParser'
import { generateNodes } from './nodeGenerator'

// Graph of a function body, with every edge written as "from -label> to".
function graph(body) {
  const code = `function f(xs) {${body}\n}`
  const nodes = generateNodes(parseFunction(code).ast, code)
  const name = Object.fromEntries(nodes.map((n) => [n.id, n.label]))
  const edgesFrom = (label) =>
    nodes
      .filter((n) => n.label === label)
      .flatMap((n) => n.connections.map((c) => `-${c.label}> ${name[c.target]}`))
  return { nodes, edgesFrom }
}

test('continue returns to its loop and break leaves it', () => {
  const { edgesFrom } = graph(`
    for (const x of xs) {
      if (x.skip)
        continue
      if (x.last)
        break
      work(x)
    }
    after()`)
  expect(edgesFrom('continue')).toEqual(['-repeat> for (const x of xs) {'])
  expect(edgesFrom('break')).toEqual(['-done> after()'])
  expect(edgesFrom('work(x)')).toEqual(['-repeat> for (const x of xs) {'])
})

test('an inner break lands in the outer loop body', () => {
  const { edgesFrom } = graph(`
    for (const a of xs) {
      for (const b of a) {
        break
      }
      tail()
    }
    after()`)
  expect(edgesFrom('break')).toEqual(['-done> tail()'])
})

test('labels reach the outer loop', () => {
  const { edgesFrom } = graph(`
    outer: for (const a of xs) {
      for (const b of a) {
        if (b)
          continue outer
        break outer
      }
    }
    after()`)
  expect(edgesFrom('continue outer')).toEqual(['-repeat> outer: for (const a of xs) {'])
  expect(edgesFrom('break outer')).toEqual(['-done> after()'])
})

test('break leaves a labelled block', () => {
  const { edgesFrom } = graph(`
    checks: {
      if (xs)
        break checks
      work()
    }
    after()`)
  expect(edgesFrom('break checks')).toEqual(['-> after()'])
  expect(edgesFrom('work()')).toEqual(['-> after()'])
})

test('jumps work from inside try and catch', () => {
  const { edgesFrom } = graph(`
    while (xs) {
      try {
        break
      } catch (e) {
        continue
      }
    }
    after()`)
  expect(edgesFrom('break')).toEqual(['-done> after()'])
  expect(edgesFrom('continue')).toEqual(['-repeat> while (xs) {'])
})

test('a jump that can never run is flagged and adds no path', () => {
  const { nodes, edgesFrom } = graph(`
    while (xs) {
      return 1
      break
    }
    after()`)
  expect(edgesFrom('break')).toEqual([])
  expect(nodes.find((n) => n.type === 'break').warnings.map((w) => w.code)).toEqual(['unreachable'])
})
