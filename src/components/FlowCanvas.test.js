import { expect, test } from 'bun:test'
import { parseFunction } from '../utils/astParser'
import { generateNodes } from '../utils/nodeGenerator'
import { layoutNodes } from './FlowCanvas'

test('loops read top to bottom: only "repeat" edges point up', () => {
  const code = `function f(rows) {
    for (const row of rows) {
      for (const cell of row) {
        if (cell.dirty) {
          save(cell)
        }
        log(cell)
      }
    }
    return rows
  }`
  const nodes = generateNodes(parseFunction(code).ast, code)
  const pos = layoutNodes(nodes)
  const pointingUp = nodes.flatMap((n) =>
    n.connections.filter((c) => pos[c.target].y <= pos[n.id].y).map((c) => c.label))

  expect(new Set(pointingUp)).toEqual(new Set(['repeat']))
  expect(pos[nodes[0].id].y).toBe(Math.min(...Object.values(pos).map((p) => p.y)))
})
