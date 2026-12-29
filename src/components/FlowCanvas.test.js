import { describe, expect, test } from 'bun:test'
import { parseFunction } from '../utils/astParser'
import { generateNodes } from '../utils/nodeGenerator'
import { seeded, writeFunction } from '../utils/randomFunctions'
import { firstView, layoutNodes, routeEdge, toReactFlow, viewWith } from './FlowCanvas'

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
    'for (const a of b) { for (const c of a) { if (d) continue; if (e) return f; g() } } h()',
    'for (const a of b) { if (c) { if (d) continue; e() } else if (f) { g() } else { return h } } i()',
    'do { a(); if (b) continue; c() } while (d); e(); if (f) { g() } h()',
    'do { a(); break } while (b); c()',
    'do { if (a) { b(); continue } return c } while (d); e()',
    'if (a) { return b; c() } else { while (true) { d() } e() } f()',
    'for (const a of b) { try { if (c) continue; if (d) break; e() } catch (f) { if (g) return h; i() } finally { j() } } k()',
  ]

  const draw = (body) => drawCode(`async function f() { ${body} }`)

  /** What the canvas draws for a function: a box per node, and per path the points along its line. */
  function drawCode(code) {
    const nodes = generateNodes(parseFunction(code).ast, code)
    const { rfNodes, rfEdges } = toReactFlow(nodes)
    const boxes = rfNodes.map(({ id, position: { x, y } }) => ({ id, left: x, top: y, right: x + 220, bottom: y + 64 }))
    const box = Object.fromEntries(boxes.map((b) => [b.id, b]))
    const name = Object.fromEntries(nodes.map((n) => [n.id, n.label]))
    const paths = rfEdges.map(({ source, target, label: text, data }) => {
      const start = { x: box[source].left + 110, y: box[source].bottom }
      const end = { x: box[target].left + 110, y: box[target].top }
      const { path, labelX, labelY, shared } = routeEdge(start, end, data.lane)
      const spot = data.sharesLabel ? shared : { x: labelX, y: labelY }
      const half = (text?.length ?? 0) * 3 + 6
      const label = text && { left: spot.x - half, top: spot.y - 9, right: spot.x + half, bottom: spot.y + 9 }
      return { name: `${name[source]} -${text}-> ${name[target]}`, from: box[source], to: box[target], points: pointsOn(path), label, shared: data.sharesLabel }
    })
    return { boxes, paths }
  }

  /** Points along an SVG path that is made of straight lines and quadratic bends, at most 4px apart. */
  function pointsOn(path) {
    const points = []
    for (const [, command, rest] of path.matchAll(/([MLQ])([^MLQ]+)/g)) {
      const numbers = rest.trim().split(/[\s,]+/).map(Number)
      const to = { x: numbers.at(-2), y: numbers.at(-1) }
      const from = points.at(-1) ?? to
      const via = command === 'Q' ? { x: numbers[0], y: numbers[1] } : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4))
      for (let i = command === 'M' ? steps : 1; i <= steps; i++) {
        const t = i / steps
        const at = (k) => from[k] * (1 - t) ** 2 + 2 * via[k] * t * (1 - t) + to[k] * t ** 2
        points.push({ x: at('x'), y: at('y') })
      }
    }
    return points
  }

  const inside = (p, box) => p.x > box.left + 1 && p.x < box.right - 1 && p.y > box.top + 1 && p.y < box.bottom - 1
  const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

  /** Paths that run behind a node. */
  const hidden = ({ boxes, paths }) => paths
    .filter((p) => p.points.some((point) => boxes.some((box) => inside(point, box))))
    .map((p) => p.name)

  /** Pairs of paths that run along the same stretch although they neither leave from nor lead to the same node. */
  function together({ paths }) {
    const spots = new Map()
    paths.forEach((path, i) => path.points.forEach((p) => {
      const spot = `${Math.round(p.x / 5)} ${Math.round(p.y / 5)}`
      spots.set(spot, (spots.get(spot) ?? new Set()).add(i))
    }))
    const shared = {}
    for (const [i, j] of [...spots.values()].flatMap((at) => [...at].flatMap((i, k) => [...at].slice(k + 1).map((j) => [i, j])))) {
      if (paths[i].from !== paths[j].from && paths[i].to !== paths[j].to) shared[`${i} ${j}`] = (shared[`${i} ${j}`] ?? 0) + 1
    }
    // A crossing is shorter than four spots.
    return Object.keys(shared).filter((pair) => shared[pair] > 4).map((pair) => pair.split(' ').map((i) => paths[i].name))
  }

  test('never run behind a node', () => {
    for (const body of samples) expect({ body, hidden: hidden(draw(body)) }).toEqual({ body, hidden: [] })
  })

  test('go down from the bottom of a node to the top of the next', () => {
    const { paths } = draw('if (a) { b() } c()')
    for (const { from, to, points } of paths) {
      expect(points[0]).toEqual({ x: from.left + 110, y: from.bottom })
      expect(points.at(-1).x).toBeCloseTo(to.left + 110)
      expect(points.at(-1).y).toBeCloseTo(to.top)
    }
  })

  test('go back into a loop from its left side, so a return never looks like a way down', () => {
    for (const body of samples) {
      for (const { to, points } of draw(body).paths.filter((p) => p.to.top < p.from.top)) {
        expect(points.at(-1).x).toBeCloseTo(to.left)
        expect(points.at(-1).y).toBeCloseTo((to.top + to.bottom) / 2)
      }
    }
  })

  test('only share a stretch when they leave from or lead to the same node', () => {
    for (const body of samples) expect({ body, together: together(draw(body)) }).toEqual({ body, together: [] })
  })

  test('keep to that in randomly written functions', () => {
    const random = seeded(1)
    for (let i = 0; i < 300; i++) {
      const code = writeFunction(random).lines.join('\n')
      const drawing = drawCode(code)
      expect({ code, hidden: hidden(drawing), together: together(drawing) }).toEqual({ code, hidden: [], together: [] })
    }
  })

  test('do not cross in nested branches and loops', () => {
    const nested = samples.filter((body) => !/break|try/.test(body))
    const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
    const crosses = ([a, b], [c, d]) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
    const parts = ({ points }) => points.slice(1).map((p, i) => [points[i], p])
    for (const body of nested) {
      const { paths } = draw(body)
      const crossing = paths.flatMap((a, i) => paths.slice(i + 1)
        .filter((b) => a.from !== b.from && a.to !== b.to && parts(a).some((p) => parts(b).some((q) => crosses(p, q))))
        .map((b) => [a.name, b.name]))
      expect({ body, crossing }).toEqual({ body, crossing: [] })
    }
  })

  test('carry their label close to where they start or to their loop, clear of nodes and of other labels', () => {
    for (const body of samples) {
      const { boxes, paths } = draw(body)
      const labels = paths.filter((p) => p.label)
      for (const p of labels) {
        const gap = p.shared ? p.label.top - p.to.top : p.label.top - p.from.bottom
        expect({ name: p.name, near: gap >= 0 && gap < 80 }).toEqual({ name: p.name, near: true })
        expect({ name: p.name, on: boxes.filter((b) => overlap(p.label, b)).length }).toEqual({ name: p.name, on: 0 })
        expect({ name: p.name, on: labels.filter((o) => o !== p && overlap(p.label, o.label)).map((o) => o.name) }).toEqual({ name: p.name, on: [] })
      }
    }
  })

  test('follow a node that is dragged', () => {
    const lane = [{ x: 0, y: 64 }, { x: 0, y: 94 }, { x: 268, y: 94 }, { x: 268, y: 144 }]
    const points = pointsOn(routeEdge({ x: 50, y: 80 }, { x: 300, y: 200 }, lane).path)
    expect(points[0]).toEqual({ x: 50, y: 80 })
    expect(points.at(-1)).toEqual({ x: 300, y: 200 })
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
