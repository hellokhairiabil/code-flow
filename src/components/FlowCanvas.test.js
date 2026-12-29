import { describe, expect, test } from 'bun:test'
import { parseFunction } from '../utils/astParser'
import { generateNodes } from '../utils/nodeGenerator'
import { firstView, layoutNodes } from './FlowCanvas'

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

describe('the first view', () => {
  const box = { width: 640, height: 700 }
  const column = (length) => Array.from({ length }, (_, i) => ({ id: `${i}`, position: { x: 40, y: 40 + i * 128 } }))
  const onCanvas = ({ position: p }, { x, y, zoom }) => ({ left: p.x * zoom + x, top: p.y * zoom + y, right: (p.x + 220) * zoom + x, bottom: (p.y + 64) * zoom + y })

  test('shows a graph as a whole while its text is readable', () => {
    const nodes = column(6)
    const view = firstView(nodes, box)
    expect(view.zoom).toBeGreaterThanOrEqual(0.6)
    expect(onCanvas(nodes[0], view).top).toBeGreaterThan(0)
    expect(onCanvas(nodes[5], view).bottom).toBeLessThan(box.height)
  })

  test('starts a bigger graph at the entry instead of shrinking it', () => {
    const nodes = column(40)
    const view = firstView(nodes, box)
    const entry = onCanvas(nodes[0], view)
    expect(view.zoom).toBeGreaterThanOrEqual(0.6)
    expect(entry.top).toBeGreaterThan(0)
    expect(entry.top).toBeLessThan(box.height / 8)
    expect((entry.left + entry.right) / 2).toBeCloseTo(box.width / 2)
  })

  test('copes with an empty canvas', () => {
    expect(firstView([], box)).toEqual({ x: 0, y: 0, zoom: 1 })
  })
})
