/** Every function in this project's own source can be drawn, and no node in it hangs loose. */
import { expect, test } from 'bun:test'
import { Glob } from 'bun'
import { parseFunction } from './astParser'
import { findFunctions } from './findFunctions'
import { generateNodes } from './nodeGenerator'

const root = `${import.meta.dir}/..`

test.each([...new Glob('**/*.{js,jsx}').scanSync(root)])('%s', async (file) => {
  const code = await Bun.file(`${root}/${file}`).text()
  const { ast, error } = parseFunction(code)
  expect(error).toBeUndefined()

  for (const fn of findFunctions(ast)) {
    const nodes = generateNodes(ast, code, fn)
    const reached = new Set(nodes.filter((n) => n.type === 'entry' || n.warnings.some((w) => w.code === 'unreachable')))
    for (const node of reached) for (const c of node.connections) reached.add(nodes.find((n) => n.id === c.target))
    expect({ function: fn.name, reached: reached.size }).toEqual({ function: fn.name, reached: nodes.length })
  }
})
