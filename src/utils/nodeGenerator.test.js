import { expect, test } from 'bun:test'
import { parseFunction } from './astParser'
import { generateNodes } from './nodeGenerator'

// Graph of a function body, with every edge written as "from -label> to".
function graph(body) {
  const code = `async function f(xs) {${body}\n}`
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
  expect(edgesFrom('continue')).toEqual(['-repeat> for (const x of xs)'])
  expect(edgesFrom('break')).toEqual(['-done> after()'])
  expect(edgesFrom('work(x)')).toEqual(['-repeat> for (const x of xs)'])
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
  expect(edgesFrom('continue outer')).toEqual(['-repeat> outer: for (const a of xs)'])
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
  expect(edgesFrom('continue')).toEqual(['-repeat> while (xs)'])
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

test('every switch case is its own path', () => {
  const { nodes, edgesFrom } = graph(`
    switch (xs.kind) {
      case 'a':
      case 'b':
        one()
        break
      case 'c': {
        two()
      }
      default:
        three()
    }
    after()`)
  // 'a' and 'b' share a body, 'c' falls through to default, and a closing break needs no node.
  expect(edgesFrom('switch (xs.kind)')).toEqual(["-'a', 'b'> one()", "-'c'> two()", '-default> three()'])
  expect(edgesFrom('one()')).toEqual(['-> after()'])
  expect(edgesFrom('two()')).toEqual(['-> three()'])
  expect(edgesFrom('three()')).toEqual(['-> after()'])
  expect(nodes.some((n) => n.type === 'break')).toBe(false)
})

test('cases that do nothing go straight on, and so does a switch without default', () => {
  const { edgesFrom } = graph(`
    switch (xs) {
      case 1:
        return 1
      case 2:
        break
      case 3:
    }
    after()`)
  expect(edgesFrom('switch (xs)')).toEqual(['-1> return 1', '-2, 3, no match> after()'])
})

test('inside a switch, break stops at the switch and continue reaches the loop', () => {
  const { edgesFrom } = graph(`
    for (const x of xs) {
      switch (x.kind) {
        case 1:
          if (x.done)
            break
          work(x)
          break
        default:
          continue
      }
      after(x)
    }`)
  expect(edgesFrom('break')).toEqual(['-> after(x)'])
  expect(edgesFrom('work(x)')).toEqual(['-> after(x)'])
  expect(edgesFrom('continue')).toEqual(['-repeat> for (const x of xs)'])
})

test('a switch that returns in every case leaves no path open', () => {
  const { nodes } = graph(`
    switch (xs) {
      case 1: return 'one'
      default: return 'many'
    }`)
  expect(nodes[0].warnings).toEqual([])
})

test('statements in a bare block count like any other', () => {
  const { nodes } = graph(`
    {
      return 1
    };`)
  expect(nodes.map((n) => n.type)).toEqual(['entry', 'return'])
})

test('a throw inside try goes to its catch, and one inside catch goes further out', () => {
  const { edgesFrom } = graph(`
    try {
      try {
        if (xs)
          throw new Error('inner')
        work()
      } catch (e) {
        throw new Error('outer')
      }
    } catch (last) {
      log(last)
    }
    throw new Error('end')`)
  expect(edgesFrom("throw new Error('inner')")).toEqual(['-error> catch (e)'])
  expect(edgesFrom("throw new Error('outer')")).toEqual(['-error> catch (last)'])
  expect(edgesFrom("throw new Error('end')")).toEqual([])
})

test('only a try with a catch guards an await', () => {
  const codes = (body) => graph(body).nodes.flatMap((n) => n.warnings.map((w) => w.code))
  expect(codes('try {\n await a()\n } catch (e) {\n log(e)\n }')).toEqual([])
  expect(codes('try {\n await a()\n } finally {\n done()\n }')).toEqual(['unhandled-await'])
  expect(codes('try {\n work()\n } catch (e) {\n await a()\n }')).toEqual(['unhandled-await'])
})

test('every way out of a try runs finally first and then goes where it was going', () => {
  const { edgesFrom } = graph(`
    for (const x of xs) {
      try {
        if (x.skip)
          continue
        if (x.last)
          break
        if (x.found)
          return x
        if (x.bad)
          throw new Error(x)
        work(x)
      } finally {
        close(x)
      }
      next(x)
    }
    after()`)
  for (const label of ['continue', 'break', 'return x', 'work(x)']) expect(edgesFrom(label)).toEqual(['-> finally'])
  expect(edgesFrom('throw new Error(x)')).toEqual(['-error> finally'])
  expect(edgesFrom('close(x)').sort()).toEqual(['-> next(x)', '-done> after()', '-repeat> for (const x of xs)'])
})

test('nothing follows finally when every path before it has returned or thrown', () => {
  const { nodes, edgesFrom } = graph(`
    try {
      return load(xs)
    } catch (e) {
      throw e
    } finally {
      close()
    }
    never()`)
  expect(edgesFrom('close()')).toEqual([])
  expect(nodes.find((n) => n.label === 'never()').warnings.map((w) => w.code)).toEqual(['unreachable'])
  expect(nodes[0].warnings).toEqual([])
})

test('an error passes through finally on its way to an outer catch', () => {
  const { edgesFrom } = graph(`
    try {
      try {
        work()
      } finally {
        close()
      }
    } catch (e) {
      log(e)
    }`)
  expect(edgesFrom('close()')).toEqual(['-error> catch (e)'])
})

test('a return inside finally replaces the path that was on its way', () => {
  const { edgesFrom } = graph(`
    while (xs) {
      try {
        break
      } finally {
        return 1
      }
    }
    after()`)
  expect(edgesFrom('break')).toEqual(['-> finally'])
  expect(edgesFrom('return 1')).toEqual([])
})

test('a jump that finally cancels does not turn up again further out', () => {
  const { edgesFrom } = graph(`
    while (xs) {
      try {
        try {
          continue
        } finally {
          return 1
        }
      } finally {
        close()
      }
    }`)
  expect(edgesFrom('return 1')).toEqual(['-> finally'])
  expect(edgesFrom('close()')).toEqual([])
})

test('code that can never run still has its own paths', () => {
  const { edgesFrom } = graph(`
    return 1
    while (xs) {
      try {
        continue
      } finally {
        close()
      }
    }`)
  expect(edgesFrom('continue')).toEqual(['-> finally'])
  expect(edgesFrom('close()')).toEqual(['-repeat> while (xs)'])
})

test.each(['while (true)', 'while (1)', 'for (;;)'])('%s can only be left from the inside', (loop) => {
  const { nodes, edgesFrom } = graph(`
    ${loop} {
      if (xs.last)
        break
      if (xs.found)
        return xs
    }
    throw new Error('empty')`)
  expect(edgesFrom(loop)).toEqual(['-each> if (xs.last)'])
  expect(edgesFrom('break')).toEqual(["-done> throw new Error('empty')"])
  expect(nodes[0].warnings).toEqual([])
})

test('code after a loop that never ends is unreachable', () => {
  const { nodes } = graph(`
    while (true) {
      work()
    }
    never()`)
  expect(nodes.at(-1).warnings.map((w) => w.code)).toEqual(['unreachable'])
})

test('a do loop runs its body before the check', () => {
  const { edgesFrom } = graph(`
    start()
    do {
      if (xs.skip)
        continue
      work()
    } while (xs.next())
    after()`)
  expect(edgesFrom('start()')).toEqual(['-> if (xs.skip)'])
  expect(edgesFrom('continue')).toEqual(['-> while (xs.next())'])
  expect(edgesFrom('work()')).toEqual(['-> while (xs.next())'])
  expect(edgesFrom('while (xs.next())')).toEqual(['-repeat> if (xs.skip)', '-done> after()'])
})

test('the check of a do loop is unreachable when the body always leaves', () => {
  const { nodes, edgesFrom } = graph(`
    do {
      if (xs)
        break
      return 1
    } while (xs.next())
    after()`)
  expect(nodes.find((n) => n.type === 'loop').warnings.map((w) => w.code)).toEqual(['unreachable'])
  expect(edgesFrom('break')).toEqual(['-done> after()'])
  expect(edgesFrom('while (xs.next())')).toEqual(['-repeat> if (xs)'])
})

test.each([
  ['an assignment', 'total = await count(xs)'],
  ['a cast', 'const user = (await load(xs)) as User'],
  ['a longer expression', 'const { data } = (await load(xs)).body'],
  ['an argument', 'save(await load(xs))'],
])('an await inside %s gets its own node', (_, line) => {
  const { nodes } = graph(`
    const a = 1
    ${line}
    const b = 2`)
  expect(nodes.map((n) => n.type)).toEqual(['entry', 'group', 'call', 'group'])
})

test('an await inside a nested function does not wait here', () => {
  const { nodes } = graph(`
    const load = async () => { await xs() }
    button.onclick = async () => { await load() }`)
  expect(nodes.map((n) => n.type)).toEqual(['entry', 'group'])
})

test('code that can never run is flagged once and stays connected', () => {
  const { nodes, edgesFrom } = graph(`
    return 1
    work()
    if (xs)
      more()`)
  expect(nodes.filter((n) => n.warnings.some((w) => w.code === 'unreachable')).map((n) => n.label)).toEqual(['work()'])
  expect(edgesFrom('work()')).toEqual(['-> if (xs)'])
})

test('an empty branch keeps both answers on the path they share', () => {
  const { edgesFrom } = graph(`
    if (xs) {
      // later
    }
    after()`)
  expect(edgesFrom('if (xs)')).toEqual(['-true, false> after()'])
})

test.each([
  ['a next statement', 'if (xs) work()\n after()', 'If true, goes to "work()". Otherwise, goes to "after()".'],
  ['the same statement', 'if (xs) {}\n after()', 'If true, goes to "after()". Otherwise, goes to "after()".'],
  ['the end of the function', 'if (xs) work()', 'If true, goes to "work()". Otherwise, the function ends.'],
  ['a loop', 'while (xs)\n if (xs) work()', 'If true, goes to "work()". Otherwise, goes to "while (xs)".'],
])('the summary of a condition names where both answers lead: %s', (_, body, summary) => {
  const { nodes } = graph(`\n${body}`)
  expect(nodes.find((n) => n.type === 'condition').summary).toBe(`Checks a condition. ${summary}`)
})

test.each([
  ['a one-line if', 'if (!xs) return null', ['if (!xs)', 'return null']],
  ['an else if', 'if (xs) {\n a();\n} else if (!xs) {\n b();\n}', ['if (xs)', 'a()', 'if (!xs)', 'b()']],
  ['a condition over several lines', 'if (\n xs.a &&\n xs.b\n) {\n a()\n}', ['if (xs.a && xs.b)', 'a()']],
  ['a one-line loop', 'outer: for (const x of xs) work(x)', ['outer: for (const x of xs)', 'work(x)']],
  ['a call over several lines', 'await save(\n xs,\n 1,\n)', ['await save(xs, 1)']],
  ['a try', 'try { a() } catch (e) { b() } finally { c() }', ['try', 'a()', 'catch (e)', 'b()', 'finally', 'c()']],
])('a node is titled with its own code: %s', (_, body, titles) => {
  const { nodes } = graph(`\n${body}`)
  expect(nodes.slice(1).map((n) => n.label).sort()).toEqual(titles.sort())
})

test('a title that is too long says so', () => {
  const { nodes } = graph(`
    return xs.filter((x) => x.isActive).map((x) => x.firstName + x.lastName).join(', ')`)
  expect(nodes[1].label).toMatch(/^return xs\.filter\(.*…$/)
  expect(nodes[1].label.length).toBeLessThanOrEqual(60)
})

test('the code of a node keeps its shape without the indentation around it', () => {
  const { nodes } = graph(`
    while (xs) {
      if (xs.a) {
        a()
      }
    }`)
  expect(nodes[1].code).toBe('while (xs) {\n  if (xs.a) {\n    a()\n  }\n}')
  expect(nodes[2].code).toBe('if (xs.a) {\n  a()\n}')
  expect(nodes[3].code).toBe('a()')
})
