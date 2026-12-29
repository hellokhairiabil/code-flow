import { describe, expect, test } from 'bun:test'
import { parseFunction } from '../utils/astParser'
import { generateNodes } from '../utils/nodeGenerator'
import { firstView, layoutNodes, routeEdge, viewWith } from './FlowCanvas'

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
  const { pos } = layoutNodes(nodes)
  const pointingUp = nodes.flatMap((n) =>
    n.connections.filter((c) => pos[c.target].y <= pos[n.id].y).map((c) => c.label))

  expect(new Set(pointingUp)).toEqual(new Set(['repeat']))
  expect(pos[nodes[0].id].y).toBe(Math.min(...Object.values(pos).map((p) => p.y)))
})

describe('paths', () => {
  const samples = [
    'if (a) { b() } c()',
    'if (a) { if (b) { c() } d() } else if (e) { f() } return g',
    'if (!a) return; if (!b) return; if (!c) { d(); return } return e',
    'for (const a of b) { if (c) continue; if (d) break; e() } f()',
    'for (const a of b) { for (const c of a) { if (d) { e() } } } f()',
    'while (a) b()',
    'do { a(); if (b) break; c() } while (d); e()',
    'switch (a) { case 1: b(); case 2: c(); break; case 3: return d; default: e() } f()',
    'for (const a of b) { switch (a) { case 1: continue; case 2: c(); break } d() }',
    'try { if (a) return b; await c() } catch (e) { d(); throw e } finally { f() } g()',
    'while (true) { if (a) return b; if (c) { d() } e() }',
    'return a; for (const b of c) { d() }',
  ]

  /** What the canvas draws for a function body: a box per node, and per path the points along its line. */
  function draw(body) {
    const code = `async function f() { ${body} }`
    const nodes = generateNodes(parseFunction(code).ast, code)
    const { pos, lanes } = layoutNodes(nodes)
    const boxes = nodes.map((n) => ({ id: n.id, left: pos[n.id].x, top: pos[n.id].y, right: pos[n.id].x + 220, bottom: pos[n.id].y + 64 }))
    const box = Object.fromEntries(boxes.map((b) => [b.id, b]))
    const paths = nodes.flatMap((n) => n.connections.map((c) => {
      const start = { x: box[n.id].left + 110, y: box[n.id].bottom }
      const end = { x: box[c.target].left + 110, y: box[c.target].top }
      const { path, labelX, labelY } = routeEdge(start, end, lanes[`${n.id} ${c.target}`])
      const half = c.label.length * 3 + 6
      const label = c.label && { left: labelX - half, top: labelY - 9, right: labelX + half, bottom: labelY + 9 }
      return { name: `${n.label} -${c.label}-> ${nodes.find((o) => o.id === c.target).label}`, from: box[n.id], to: box[c.target], points: pointsOn(path), label }
    }))
    return { boxes, paths }
  }

  /** Points along an SVG path that is made of cubic curves. */
  function pointsOn(path) {
    const [[x, y], ...curves] = path.slice(1).split('C').map((part) => part.trim().split(/[\s,]+/).map(Number))
    let from = [x, y]
    return curves.flatMap(([ax, ay, bx, by, ...to]) => {
      const at = (t, i, a, b) => from[i] * (1 - t) ** 3 + 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + to[i] * t ** 3
      const points = Array.from({ length: 21 }, (_, i) => ({ x: at(i / 20, 0, ax, bx), y: at(i / 20, 1, ay, by) }))
      from = to
      return points
    })
  }

  const inside = (p, box) => p.x > box.left + 1 && p.x < box.right - 1 && p.y > box.top + 1 && p.y < box.bottom - 1
  const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

  test('never run behind a node', () => {
    for (const body of samples) {
      const { boxes, paths } = draw(body)
      const hidden = paths.filter((p) => p.points.some((point) => boxes.some((box) => inside(point, box))))
      expect({ body, hidden: hidden.map((p) => p.name) }).toEqual({ body, hidden: [] })
    }
  })

  test('go down from the bottom of a node to the top of the next', () => {
    const { paths } = draw('if (a) { b() } c()')
    for (const { from, to, points } of paths) {
      expect(points[0]).toEqual({ x: from.left + 110, y: from.bottom })
      expect(points.at(-1).x).toBeCloseTo(to.left + 110)
      expect(points.at(-1).y).toBeCloseTo(to.top)
    }
  })

  test('go back up along the side, so a return to a loop never looks like a way down', () => {
    for (const body of samples) {
      for (const { from, to, points } of draw(body).paths.filter((p) => p.to.top < p.from.top)) {
        for (const [point, box] of [[points[0], from], [points.at(-1), to]]) {
          expect(Math.min(Math.abs(point.x - box.left), Math.abs(point.x - box.right))).toBeCloseTo(0)
          expect(point.y).toBeCloseTo((box.top + box.bottom) / 2)
        }
      }
    }
  })

  test('carry their label close to where they start, clear of nodes and of other labels', () => {
    for (const body of samples) {
      const { boxes, paths } = draw(body)
      const labels = paths.filter((p) => p.label)
      for (const p of labels) {
        const gap = Math.max(p.label.top - p.from.bottom, p.from.top - p.label.bottom)
        expect({ name: p.name, near: gap >= 0 && gap < 64 }).toEqual({ name: p.name, near: true })
        expect({ name: p.name, on: boxes.filter((b) => overlap(p.label, b)).length }).toEqual({ name: p.name, on: 0 })
        expect({ name: p.name, on: labels.filter((o) => o !== p && overlap(p.label, o.label)).map((o) => o.name) }).toEqual({ name: p.name, on: [] })
      }
    }
  })
})

describe('the first view', () => {
  const box = { width: 640, height: 700 }
  const column = (length) => Array.from({ length }, (_, i) => ({ id: `${i}`, position: { x: 40, y: 40 + i * 128 } }))
  const graph = (rfNodes, lanes = {}) => ({ rfNodes, lanes })
  const onCanvas = ({ position: p }, { x, y, zoom }) => ({ left: p.x * zoom + x, top: p.y * zoom + y, right: (p.x + 220) * zoom + x, bottom: (p.y + 64) * zoom + y })

  test('shows a graph as a whole while its text is readable', () => {
    const nodes = column(6)
    const view = firstView(graph(nodes), box)
    expect(view.zoom).toBeGreaterThanOrEqual(0.6)
    expect(onCanvas(nodes[0], view).top).toBeGreaterThan(0)
    expect(onCanvas(nodes[5], view).bottom).toBeLessThan(box.height)
  })

  test('leaves room for paths that run outside the nodes', () => {
    const phone = { width: 390, height: 800 }
    const { x, zoom } = firstView(graph(column(6), { 'a b': [{ x: -60, y: 200 }], 'c d': [{ x: 380, y: 200 }] }), phone)
    expect(-60 * zoom + x).toBeGreaterThan(16)
    expect(380 * zoom + x).toBeLessThan(phone.width - 16)
  })

  test('starts a bigger graph at the entry instead of shrinking it', () => {
    const nodes = column(40)
    const view = firstView(graph(nodes), box)
    const entry = onCanvas(nodes[0], view)
    expect(view.zoom).toBeGreaterThanOrEqual(0.6)
    expect(entry.top).toBeGreaterThan(0)
    expect(entry.top).toBeLessThan(box.height / 8)
    expect((entry.left + entry.right) / 2).toBeCloseTo(box.width / 2)
  })

  test('copes with an empty canvas', () => {
    expect(firstView(graph([]), box)).toEqual({ x: 0, y: 0, zoom: 1 })
  })
})

describe('a node that is opened from elsewhere', () => {
  const box = { width: 640, height: 700 }
  const view = { x: 0, y: 0, zoom: 0.8 }

  test('leaves the view alone while the node is in sight', () => {
    expect(viewWith({ x: 40, y: 40 }, view, box)).toBe(view)
  })

  test('is brought to the middle of the canvas when it is out of sight', () => {
    for (const node of [{ x: 40, y: 2000 }, { x: 700, y: 40 }, { x: -100, y: 40 }]) {
      const { x, y, zoom } = viewWith(node, view, box)
      expect(zoom).toBe(0.8)
      expect((node.x + 110) * zoom + x).toBeCloseTo(320)
      expect((node.y + 32) * zoom + y).toBeCloseTo(350)
    }
  })
})
