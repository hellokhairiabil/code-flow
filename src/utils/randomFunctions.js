/**
 * Random functions for the tests, to try shapes of code that nobody would think of.
 *
 * Each step and each check yields its own line number, so a run shows which lines it visits,
 * and the test decides what a check returns and which steps fail.
 */

/** Repeatable random numbers from 0 to 1. */
export const seeded = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

/** A random function: its lines, and for each line the `try` or `catch` that an error on it leaves from. */
export function writeFunction(random) {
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
