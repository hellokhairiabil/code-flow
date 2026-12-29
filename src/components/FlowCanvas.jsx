import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ReactFlow, {
  getNodesBounds,
  getViewportForBounds,
  Background,
  MiniMap,
  Handle,
  MarkerType,
  Position,
  EdgeLabelRenderer,
  useNodesState,
  useEdgesState,
} from 'reactflow'
import 'reactflow/dist/style.css'
import { LABEL, NODE_HEIGHT, NODE_WIDTH, layoutNodes } from './flow/layoutFlow'
import './flow/flow.css'

export { layoutNodes }

// ── Node type → accent colour (exported for Sidebar) ─────────
export const NODE_COLORS = {
  entry: '#3B82F6',
  condition: '#EAB308',
  switch: '#EAB308',
  loop: '#8B5CF6',
  break: '#8B5CF6',
  continue: '#8B5CF6',
  call: '#6B7280',
  return: '#22C55E',
  throw: '#EF4444',
  try: '#F97316',
  catch: '#F97316',
  finally: '#F97316',
  group: '#D1D5DB',
}

const MAX_ZOOM = 2
const READABLE_ZOOM = 0.6 // any smaller and node titles drop below 8px
const START_ZOOM = 0.8 // for graphs that do not fit
const NARROW = 520 // canvas width below which the minimap makes way for the graph
const CORNER = 10 // radius of a bend
const STEP = 0.6 // seconds a pulse takes to cross one edge (= 15% of cycle)

// ── Lines ────────────────────────────────────────────────────
/**
 * The line between two nodes, through the corners the layout chose, with round bends.
 * `from` is the bottom of the first node and `to` the top of the second. Dragging a node moves them, and the ends follow.
 */
export function routeEdge(from, to, lane = []) {
  const points = lane.map((p) => ({ ...p }))
  if (points.length < 2) points.splice(0, points.length, from, to)
  const second = points[1]
  const last = points.at(-1)
  const beside = lane.length > 1 && lane[0].y === lane[1].y // leaves from the side of its node
  const back = last.y === points.at(-2).y && last.x > points.at(-2).x // arrives at the side
  const top = to.y + NODE_HEIGHT / 2
  points[0] = beside ? { x: from.x - NODE_WIDTH / 2, y: from.y - NODE_HEIGHT / 2 } : { ...from }
  points[points.length - 1] = back ? { x: to.x - NODE_WIDTH / 2, y: top } : { ...to }
  if (points.length === 2 && from.x !== to.x) {
    const middle = (from.y + to.y) / 2
    points.splice(1, 0, { x: from.x, y: middle }, { x: to.x, y: middle })
  } else if (points.length > 2) {
    if (beside) second.y = points[0].y
    else second.x = from.x
    if (back) points.at(-2).y = top
    else points.at(-2).x = to.x
  }
  return { path: rounded(points), ...labelSpots(points, back) }
}

function rounded(points) {
  let path = `M${points[0].x},${points[0].y}`
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
    const before = Math.hypot(b.x - a.x, b.y - a.y)
    const after = Math.hypot(c.x - b.x, c.y - b.y)
    const r = Math.min(CORNER, before / 2, after / 2)
    if (!r) continue
    path += ` L${b.x + (a.x - b.x) * r / before},${b.y + (a.y - b.y) * r / before}`
    path += ` Q${b.x},${b.y} ${b.x + (c.x - b.x) * r / after},${b.y + (c.y - b.y) * r / after}`
  }
  return `${path} L${points.at(-1).x},${points.at(-1).y}`
}

/** Below the split, where every path has a column of its own. Paths back to a loop can also share one label, near the loop. */
function labelSpots(points, back) {
  const y = points[0].y + LABEL
  const split = points.length > 2 && points[1].y < y ? points[2].x : points[0].x
  return { labelX: split, labelY: y, shared: back && { x: points.at(-2).x, y: points.at(-1).y + LABEL } }
}

/** The whole graph while its text stays readable, otherwise the start of the function at a normal size. */
export function firstView({ rfNodes, lanes }, { width, height }) {
  if (!rfNodes.length) return { x: 0, y: 0, zoom: 1 }
  const bounds = getNodesBounds([
    ...rfNodes.map((n) => ({ ...n, width: NODE_WIDTH, height: NODE_HEIGHT })),
    ...Object.values(lanes).flat().map((position) => ({ position })), // paths can run outside the nodes
  ])
  const whole = getViewportForBounds(bounds, width, height, 0, MAX_ZOOM, width < NARROW ? 0.15 : 0.25)
  if (whole.zoom >= READABLE_ZOOM) return whole

  const entry = rfNodes[0].position
  return {
    x: width / 2 - (entry.x + NODE_WIDTH / 2) * START_ZOOM,
    y: 40 - entry.y * START_ZOOM,
    zoom: START_ZOOM,
  }
}

/** A view that shows the node at `position`: the current one while it is in sight, otherwise centred on the node. */
export function viewWith({ x, y }, view, { width, height }) {
  const { zoom } = view
  const left = x * zoom + view.x
  const top = y * zoom + view.y
  if (left >= 0 && top >= 0 && left + NODE_WIDTH * zoom <= width && top + NODE_HEIGHT * zoom <= height) return view
  return { x: width / 2 - (x + NODE_WIDTH / 2) * zoom, y: height / 2 - (y + NODE_HEIGHT / 2) * zoom, zoom }
}

// BFS depth from entry node(s) — drives pulse/arrival timing
function computeDepths(flowNodes) {
  const depth = {}
  const ids = new Set(flowNodes.map((n) => n.id))
  const targeted = new Set(flowNodes.flatMap((n) => n.connections.map((c) => c.target)))
  let queue = flowNodes.filter((n) => n.type === 'entry').map((n) => n.id)
  if (!queue.length) queue = flowNodes.filter((n) => !targeted.has(n.id)).map((n) => n.id)
  if (!queue.length && flowNodes.length) queue = [flowNodes[0].id]
  queue.forEach((id) => { depth[id] = 0 })
  const byId = Object.fromEntries(flowNodes.map((n) => [n.id, n]))
  while (queue.length) {
    const id = queue.shift()
    byId[id]?.connections.forEach((c) => {
      if (ids.has(c.target) && depth[c.target] === undefined) {
        depth[c.target] = depth[id] + 1
        queue.push(c.target)
      }
    })
  }
  return depth
}

// ── Custom node ──────────────────────────────────────────────
function CodeNode({ data }) {
  const n = data._flowNode
  const meta = n.lineStart ? (n.lineEnd && n.lineEnd !== n.lineStart ? `L${n.lineStart}–${n.lineEnd}` : `L${n.lineStart}`) : ''
  return (
    <div
      className={`cf-node${data.selected ? ' is-selected' : ''}`}
      style={{ '--cf-cycle': `${data.cycle}s`, '--cf-delay': `${data.delay}s` }}
    >
      {data.entered && <Handle type="target" position={Position.Top} isConnectable={false} />}
      <div className="cf-node__head">
        <span className="cf-node__dot" style={{ color: NODE_COLORS[n.type] || '#D1D5DB' }} />
        <span className="cf-node__type">{n.type}</span>
        {meta && <span className="cf-node__meta">{meta}</span>}
      </div>
      <div className="cf-node__title">{n.label}</div>
      {n.connections.length > 0 && <Handle type="source" position={Position.Bottom} isConnectable={false} />}
    </div>
  )
}

// ── Custom edge: glow + core + travelling pulse ──────────────
function PulseEdge({ sourceX, sourceY, targetX, targetY, data, label, markerEnd }) {
  const { path, labelX, labelY, shared } = routeEdge({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, data.lane)
  const spot = data.sharesLabel ? shared : { x: labelX, y: labelY }
  const vars = { '--cf-cycle': `${data.cycle}s`, '--cf-delay': `${data.delay}s` }
  const tailVars = { ...vars, '--cf-delay': `${data.delay + 0.05}s` }
  return (
    <g className={`cf-edge cf-edge--${data.edgeType || 'happy'}${data.back ? ' cf-edge--back' : ''}`}>
      <path d={path} className="cf-edge__glow" />
      <path d={path} className="cf-edge__core" markerEnd={markerEnd} />
      <path d={path} pathLength={1} className="cf-edge__tail" style={tailVars} />
      <path d={path} pathLength={1} className="cf-edge__pulse" style={vars} />
      {label && (
        <EdgeLabelRenderer>
          <div className={`cf-edge__label${data.lit ? ' is-lit' : ''}`} style={{ transform: `translate(-50%,-50%) translate(${spot.x}px,${spot.y}px)` }}>
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  )
}

const nodeTypes = { code: CodeNode }
const edgeTypes = { pulse: PulseEdge }
const BACK_ARROW = { type: MarkerType.ArrowClosed, color: '#a78bfa', width: 16, height: 16 }

const graphs = new WeakMap() // the wave mounts every graph twice, first behind it and then in front

/** The nodes and edges to draw. */
export function toReactFlow(flowNodes) {
  if (!flowNodes?.length) return { rfNodes: [], rfEdges: [], lanes: {} }
  if (!graphs.has(flowNodes)) graphs.set(flowNodes, buildGraph(flowNodes))
  return graphs.get(flowNodes)
}

function buildGraph(flowNodes) {
  const { pos, lanes } = layoutNodes(flowNodes)
  const depth = computeDepths(flowNodes)
  const maxDepth = Math.max(0, ...Object.values(depth))
  // cycle long enough for the wave to finish, pulse travel stays 15% of cycle
  const cycle = Math.max(4, (maxDepth + 1) * STEP + 1.5)
  const step = cycle * 0.15
  const d = (id) => depth[id] ?? maxDepth + 1

  const entered = new Set(flowNodes.flatMap((n) => n.connections.map((c) => c.target)))
  const rfNodes = flowNodes.map((n) => ({
    id: n.id,
    type: 'code',
    position: pos[n.id],
    data: { _flowNode: n, cycle, delay: d(n.id) * step, selected: false, entered: entered.has(n.id) },
  }))

  const rfEdges = []
  const labelled = new Set() // loops whose way back has its label
  flowNodes.forEach((n) => {
    n.connections.forEach((c, i) => {
      const lane = lanes[`${n.id} ${c.target}`]
      const back = pos[c.target].y < pos[n.id].y
      // Where paths split, each one needs its label. All others to the same loop end in one line, so one label does.
      const sharesLabel = back && (n.connections.length === 1 || lane?.[0].y === lane?.[1].y)
      const label = sharesLabel && labelled.has(c.target) ? undefined : c.label || undefined
      if (sharesLabel) labelled.add(c.target)
      rfEdges.push({
        id: `e_${n.id}_${c.target}_${i}`,
        source: n.id,
        target: c.target,
        type: 'pulse',
        label,
        markerEnd: back ? BACK_ARROW : undefined,
        data: { edgeType: c.edgeType, lane, back, sharesLabel, cycle, delay: d(n.id) * step },
      })
    })
  })
  return { rfNodes, rfEdges, lanes }
}

export default function FlowCanvas({ nodes: flowNodes, selectedNodeId, onNodeSelect, onDeselect }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])
  const graph = useMemo(() => toReactFlow(flowNodes), [flowNodes])

  useEffect(() => {
    setNodes(graph.rfNodes)
    setEdges(graph.rfEdges)
  }, [graph, setNodes, setEdges])

  useEffect(() => {
    setNodes((nds) => nds.map((n) => {
      const selected = n.id === selectedNodeId
      return n.data.selected === selected ? n : { ...n, zIndex: selected ? 10 : 1, data: { ...n.data, selected } }
    }))
  }, [selectedNodeId, graph, setNodes])

  const onNodeClick = useCallback((e, node) => {
    e.stopPropagation()
    if (onNodeSelect && node.data._flowNode) onNodeSelect(node.data._flowNode)
  }, [onNodeSelect])

  // The node under the mouse, or else the open one, lights up with its paths and neighbours. The rest steps back.
  const [hovered, setHovered] = useState(null)
  const focus = nodes.some((n) => n.id === hovered) ? hovered : selectedNodeId
  const lit = useMemo(() => {
    const near = graph.rfEdges.filter((e) => e.source === focus || e.target === focus)
    return { edges: new Set(near.map((e) => e.id)), nodes: new Set(near.flatMap((e) => [e.source, e.target]).concat(focus ?? [])) }
  }, [graph, focus])
  const shownNodes = useMemo(() => nodes.map((n) => (lit.nodes.has(n.id) ? { ...n, className: 'is-lit' } : n)), [nodes, lit])
  const shownEdges = useMemo(() => edges.map((e) => (
    lit.edges.has(e.id) ? { ...e, className: 'is-lit', data: { ...e.data, lit: true } } : e
  )), [edges, lit])
  // On a touch screen a tap must not count as hovering, and a swipe that starts on a node must move the canvas.
  const mouse = useMemo(() => matchMedia('(hover: hover) and (pointer: fine)').matches, [])

  const onPaneClick = useCallback(() => { onDeselect?.() }, [onDeselect])

  const wrapRef = useRef(null)
  const rfRef = useRef(null)
  const shownRef = useRef(null) // the last view set by code: any other position is the reader's own
  const onInit = useCallback((inst) => {
    rfRef.current = inst
    shownRef.current = inst.getViewport()
  }, [])
  const [box, setBox] = useState(null) // size of the canvas, null until it is on screen
  const view = useMemo(() => box && firstView(graph, box), [graph, box])

  useLayoutEffect(() => {
    const el = wrapRef.current
    const measure = () => {
      // Hidden behind another tab on phones: keep the last size.
      if (el.clientWidth) setBox({ width: el.clientWidth, height: el.clientHeight })
    }
    measure()
    let t
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(measure, 120) })
    ro.observe(el)
    return () => { clearTimeout(t); ro.disconnect() }
  }, [])

  // Follow the size of the canvas (panels are user-resizable) until the reader pans or zooms.
  useEffect(() => {
    const now = rfRef.current?.getViewport()
    if (!now || ['x', 'y', 'zoom'].some((k) => now[k] !== shownRef.current[k])) return
    rfRef.current.setViewport(view)
    shownRef.current = view
  }, [view])

  // The inspector and the Tab key can both land on a node that is out of sight.
  const reveal = (id) => {
    const node = rfRef.current?.getNode(id)
    if (!node) return
    const now = rfRef.current.getViewport()
    const next = viewWith(node.position, now, box)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (next !== now) rfRef.current.setViewport(next, { duration: calm ? 0 : 300 })
  }
  useEffect(() => { reveal(selectedNodeId) }, [selectedNodeId])
  const onFocus = (e) => {
    const el = e.target.closest('.react-flow__node')
    if (el?.matches(':focus-visible')) reveal(el.dataset.id)
  }
  // The browser scrolls to a focused node by itself, which would push the whole canvas out of its frame.
  const onScroll = (e) => e.target.scrollTo(0, 0)

  // React Flow lets nodes take the focus but does not open them, because they are not selectable there.
  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const id = e.target.closest('.react-flow__node')?.dataset.id
    const node = id && flowNodes.find((n) => n.id === id)
    if (!node) return
    e.preventDefault()
    onNodeSelect?.(node)
  }

  const hasNodes = flowNodes?.length > 0

  return (
    <div className={`cf-canvas${lit.nodes.size ? ' has-focus' : ''}`} ref={wrapRef} onKeyDown={onKeyDown} onFocus={onFocus} onScrollCapture={onScroll}>
      {view && (
      <ReactFlow
        nodes={shownNodes}
        edges={shownEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onNodeMouseEnter={mouse ? (e, node) => setHovered(node.id) : undefined}
        onNodeMouseLeave={mouse ? () => setHovered(null) : undefined}
        onPaneClick={onPaneClick}
        onInit={onInit}
        defaultViewport={view}
        panOnDrag
        zoomOnPinch
        minZoom={0.2}
        maxZoom={MAX_ZOOM}
        attributionPosition="bottom-left"
        nodesDraggable={mouse}
        nodesConnectable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant="dots" color="rgba(255,255,255,0.05)" gap={20} size={1} />
        {hasNodes && box.width >= NARROW && (
        <MiniMap
          pannable
          nodeColor={(n) => NODE_COLORS[n.data?._flowNode?.type] || '#D1D5DB'}
          nodeStrokeWidth={0}
          nodeBorderRadius={4}
          maskColor="rgba(8,8,10,0.78)"
          style={{ bottom: 16, right: 16 }}
        />
        )}
      </ReactFlow>
      )}
      {!hasNodes && <div className="cf-empty"><p className="cf-empty__text">Paste a function to see its flow</p></div>}
    </div>
  )
}
