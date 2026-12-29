/**
 * Places a flow graph the way its code is nested. Every node owns a block that holds everything only it leads to:
 * its branches side by side, then whatever those branches come back together in, straight below.
 * Lines get their own columns between and beside the blocks, so none has to run through a node.
 */
export const NODE_WIDTH = 220
export const NODE_HEIGHT = 64

const HALF = NODE_WIDTH / 2
const COLUMN = 48 // between two blocks
const LANE = 32 // between a block and a line that passes it
const TRACK = 12 // between two lines that run across in the same gap
const DROP = 48 // from a node to the only one after it
const FAN = 80 // the same when paths split or carry a label
const BUS = 30 // from a node to where its paths split
export const LABEL = 42 // from a node down to the labels of its paths
const APART = 8 // between a label and anything beside it

/** Who dominates whom, what leads to each node, and the nodes inside each loop. */
function analyse(nodes) {
  const out = new Map(nodes.map((n) => [n.id, [...new Set(n.connections.map((c) => c.target))]]))
  // Code that can never run hangs below the code before it, without a line.
  const next = (id) => [...out.get(id), ...nodes.filter((n) => n.after === id).map((n) => n.id)]

  const order = []
  const state = new Map([[nodes[0].id, 'open']])
  const back = new Set()
  const stack = [[nodes[0].id, next(nodes[0].id)]]
  while (stack.length) {
    const [id, targets] = stack.at(-1)
    const target = targets.shift()
    if (target === undefined) {
      state.set(id, 'done')
      order.push(id)
      stack.pop()
    } else if (!state.has(target)) {
      state.set(target, 'open')
      stack.push([target, next(target)])
    } else if (state.get(target) === 'open') back.add(`${id} ${target}`)
  }

  const rank = new Map(order.reverse().map((id, i) => [id, i]))
  const into = new Map(nodes.map((n) => [n.id, []]))
  const loops = new Map()
  for (const id of order) {
    for (const target of next(id)) {
      if (back.has(`${id} ${target}`)) loops.set(target, [...(loops.get(target) ?? []), id])
      else into.get(target).push(id)
    }
  }

  const parent = new Map()
  const kids = new Map(nodes.map((n) => [n.id, []]))
  for (const id of rank.keys()) {
    const [first, ...rest] = into.get(id)
    if (first === undefined) continue
    parent.set(id, rest.reduce((a, b) => {
      while (a !== b) {
        if (rank.get(a) > rank.get(b)) a = parent.get(a)
        else b = parent.get(b)
      }
      return a
    }, first))
    kids.get(parent.get(id)).push(id)
  }

  const inside = new Map([...loops].map(([head, ends]) => {
    const body = new Set([head])
    const queue = [...ends]
    while (queue.length) {
      const id = queue.pop()
      if (body.has(id)) continue
      body.add(id)
      queue.push(...into.get(id))
    }
    return [head, body]
  }))
  return { out, into, kids, inside }
}

const leftOf = (boxes) => Math.min(...boxes.map((b) => b.left))
const rightOf = (boxes) => Math.max(...boxes.map((b) => b.right))

const halfLabel = (text) => (text ? text.length * 3 + 6 : 0)

const gapBetween = (a, b) => {
  if (a.label || b.label) return APART
  return a.line || b.line ? LANE : COLUMN
}

/** How far right `boxes` must move to stay clear of `others`. */
function clearance(others, boxes) {
  let dx = -Infinity
  for (const a of others) {
    for (const b of boxes) {
      if (a.top < b.bottom && b.top < a.bottom) dx = Math.max(dx, a.right - b.left + gapBetween(a, b))
    }
  }
  return dx
}

function move(block, dx, dy) {
  for (const b of block.boxes) { b.left += dx; b.right += dx; b.top += dy; b.bottom += dy }
  for (const line of block.lines) for (const p of line.points) { p.x += dx; p.y += dy }
  block.x += dx
  block.bottom += dy
}

/** Continues a line, and keeps the space it takes. */
function draw(block, line, ...stops) {
  for (const [x, y] of stops) {
    const from = line.points.at(-1)
    if (from.x === x && from.y === y) continue
    block.boxes.push({ line: true, left: Math.min(from.x, x), right: Math.max(from.x, x), top: Math.min(from.y, y), bottom: Math.max(from.y, y) })
    const before = line.points.at(-2)
    if (before && before.x === from.x && from.x === x) from.y = y
    else line.points.push({ x, y })
  }
}

const xOf = (line) => line.points.at(-1).x

/** Where every node goes, and for every path the corners of its line. */
export function layoutNodes(nodes) {
  if (!nodes.length) return { pos: {}, lanes: {} }
  const { out, into, kids, inside } = analyse(nodes)
  const byId = new Map(nodes.map((n) => [n.id, n]))

  function place(id) {
    const node = byId.get(id)
    const loop = inside.get(id)
    const leaves = (target) => loop && !loop.has(target)
    const block = { x: 0, bottom: NODE_HEIGHT, boxes: [{ id, left: -HALF, right: HALF, top: 0, bottom: NODE_HEIGHT }], lines: [], open: [] }
    const branches = out.get(id).filter((t) => kids.get(id).includes(t) && into.get(t).length === 1 && !(isHead(node) && leaves(t)))
    const joins = kids.get(id).filter((t) => !branches.includes(t))
    const rest = out.get(id).filter((t) => !branches.includes(t))

    // ── Branches side by side ──
    const many = branches.length + rest.length > 1
    const top = NODE_HEIGHT + (many || node.connections.some((c) => c.label) ? FAN : DROP)
    // The way back of a do-while leaves to the left, so nothing may stand there.
    const row = branches.map((t) => ({ to: t, ...place(t) })).sort((a, b) => b.open.some((l) => l.held) - a.open.some((l) => l.held))
    row.forEach((b) => move(b, 0, top))
    const floor = Math.max(top, ...row.map((b) => b.bottom))
    if (out.get(id).length) block.bottom = floor
    row.forEach((b) => b.open.forEach((line) => line.held || draw(b, line, [xOf(line), floor])))

    const meet = row.filter((b) => b.open.some((l) => joins.includes(l.target))).length > 1
    const size = (b) => b.boxes.reduce((n, box) => n + (box.id ? 1 : 0), 0)
    const main = node.type === 'try' ? row.findIndex((b) => b.to === branches[0]) : row.reduce((best, b, i) => (size(b) > size(row[best]) ? i : best), 0)
    const placed = row.length ? [...row[main].boxes] : []
    for (let i = main + 1; i < row.length; i++) {
      move(row[i], clearance(placed, row[i].boxes), 0)
      placed.push(...row[i].boxes)
    }
    for (let i = main - 1; i >= 0; i--) {
      move(row[i], -clearance(row[i].boxes, placed), 0)
      placed.push(...row[i].boxes)
    }
    if (meet) {
      const middle = (row[0].x + row.at(-1).x) / 2
      row.forEach((b) => move(b, -middle, 0))
    }
    const line = (target, held) => {
      const l = { from: id, target, held, points: [held ? { x: -HALF, y: NODE_HEIGHT / 2 } : { x: 0, y: NODE_HEIGHT }] }
      block.lines.push(l)
      return l
    }
    row.forEach((b) => {
      block.boxes.push(...b.boxes)
      block.lines.push(...b.lines)
      block.open.push(...b.open)
      draw(block, line(b.to), [0, NODE_HEIGHT + BUS], [b.x, NODE_HEIGHT + BUS], [b.x, top])
    })

    // ── Paths that skip the branches ──
    let left = row.length ? leftOf(placed) : null
    let right = row.length ? rightOf(placed) : null
    for (const target of rest) {
      const goesBack = inside.get(target)?.has(id)
      // The test at the end of a do-while: what follows the loop hangs below it, so the way back leaves from its side.
      if (goesBack && branches.length && isTail(node)) {
        block.open.push(line(target, true))
        continue
      }
      const before = goesBack && !loop // a loop keeps its own left side free for its own way back
      const half = halfLabel(node.connections.find((c) => c.target === target).label)
      const room = Math.max(LANE, half + APART)
      const x = left === null ? 0 : before ? left - room : right + room
      left = Math.min(left ?? 0, x - half)
      right = Math.max(right ?? 0, x + half)
      const l = line(target)
      draw(block, l, [0, NODE_HEIGHT + BUS], [x, NODE_HEIGHT + BUS], [x, floor])
      if (half) block.boxes.push({ label: true, left: x - half, right: x + half, top: NODE_HEIGHT + LABEL - 9, bottom: NODE_HEIGHT + LABEL + 9 })
      block.open.push(l)
    }

    // ── What the branches come back together in ──
    const close = () => {
      const ends = block.open.filter((l) => l.target === id)
      if (!ends.length) return
      const bus = block.bottom + TRACK
      const x = leftOf(block.boxes) - LANE
      block.open = block.open.filter((l) => l.target !== id)
      for (const l of ends) {
        if (l.held) draw(block, l, [x, l.points[0].y])
        else draw(block, l, [xOf(l), bus], [x, bus])
        draw(block, l, [x, NODE_HEIGHT / 2], [-HALF, NODE_HEIGHT / 2])
      }
      if (ends.some((l) => !l.held)) block.bottom = bus
      block.open.forEach((l) => l.held || draw(block, l, [xOf(l), block.bottom]))
    }
    for (const join of joins.filter((t) => !leaves(t))) stack(join)
    close()
    for (const join of joins.filter(leaves)) stack(join)
    return block

    function stack(join) {
      const next = place(join)
      const [from, to] = [leftOf(next.boxes) - LANE, rightOf(next.boxes) + LANE]
      const passing = block.open.filter((l) => !l.held && l.target !== join)
      const taken = passing.map(xOf).filter((x) => x <= from || x >= to)
      const aside = new Map()
      for (const l of passing) {
        if (xOf(l) <= from || xOf(l) >= to) continue
        if (!aside.has(l.target)) {
          const way = inside.get(l.target)?.has(id) || xOf(l) < 0 ? -1 : 1
          let x = way < 0 ? from : to
          while (taken.some((t) => Math.abs(t - x) < LANE / 2)) x += way * LANE / 2
          taken.push(x)
          aside.set(l.target, { x, y: block.bottom + TRACK * (aside.size + 1) })
        }
        const lane = aside.get(l.target)
        draw(block, l, [xOf(l), lane.y], [lane.x, lane.y])
      }
      const bus = block.bottom + TRACK * (aside.size + 1)
      const y = bus + DROP - TRACK
      move(next, 0, y)
      for (const l of block.open.filter((o) => o.target === join)) draw(block, l, [xOf(l), bus], [0, bus], [0, y])
      block.open = [...block.open.filter((l) => l.target !== join), ...next.open]
      block.boxes.push(...next.boxes)
      block.lines.push(...next.lines)
      block.bottom = next.bottom
      block.open.forEach((l) => l.held || draw(block, l, [xOf(l), block.bottom]))
    }
  }

  const pos = {}
  const lanes = {}
  const whole = place(nodes[0].id)
  for (const b of whole.boxes) if (b.id) pos[b.id] = { x: b.left, y: b.top }
  for (const l of whole.lines) lanes[`${l.from} ${l.target}`] = l.points
  return { pos, lanes }
}

/** `for`, `while` and `for…of` test at the top, so what comes after them starts below their body. */
const isHead = (node) => node.type === 'loop'

/** The test at the end of a do-while. */
const isTail = (node) => node.type === 'loop' && !node.connections.some((c) => c.label === 'each')
