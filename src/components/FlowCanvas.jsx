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
import dagre from 'dagre'
import './flow/flow.css'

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

const NODE_WIDTH = 220
const NODE_HEIGHT = 64
const MAX_ZOOM = 2
const READABLE_ZOOM = 0.6 // any smaller and node titles drop below 8px
const START_ZOOM = 0.8 // for graphs that do not fit
const NARROW = 520 // canvas width below which the minimap makes way for the graph
const SIDE = 20 // how far a path going back up stays from the side of a node
const STEP = 0.6 // seconds a pulse takes to cross one edge (= 15% of cycle)

// ── Layout ───────────────────────────────────────────────────
/** Where every node goes, and for every path its lane: the spot dagre keeps free for it in each row it passes. */
export function layoutNodes(flowNodes) {
  const g = new dagre.graphlib.Graph()
  g.setDefaultEdgeLabel(() => ({}))
  // Keep dagre's default acyclicer: 'greedy' reverses the edge into a loop body and draws the body above its loop.
  g.setGraph({ rankdir: 'TB', marginx: 40, marginy: 40, ranksep: 64, nodesep: 48, ranker: 'network-simplex' })
  flowNodes.forEach((n) => g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT }))
  flowNodes.forEach((n) => n.connections.forEach((c) => g.setEdge(n.id, c.target)))
  dagre.layout(g)
  const pos = {}
  flowNodes.forEach((n) => {
    const p = g.node(n.id)
    pos[n.id] = p ? { x: p.x - NODE_WIDTH / 2, y: p.y - NODE_HEIGHT / 2 } : { x: 0, y: 0 }
  })
  const rows = new Set(g.nodes().map((id) => g.node(id).y))
  const lanes = {}
  g.edges().forEach((e) => {
    lanes[`${e.v} ${e.w}`] = g.edge(e).points.slice(1, -1).filter((p) => rows.has(p.y))
  })
  return { pos, lanes }
}

/** Leaves `a` and arrives at `b` vertically. */
function bend(a, b) {
  const middle = (a.y + b.y) / 2
  return `C${a.x},${middle} ${b.x},${middle} ${b.x},${b.y}`
}

/**
 * The line from the bottom of one node to the top of another, through its lane, so it never runs behind a node.
 * A path back up to a loop uses the sides of both nodes, which sets it apart from the paths going down.
 */
export function routeEdge(from, to, lane = []) {
  const up = to.y < from.y
  const ahead = up ? -NODE_HEIGHT / 2 : NODE_HEIGHT / 2
  const rows = lane.filter((p) => (p.y > from.y) !== (p.y > to.y)) // dragging a node can take it past a row
  let start = `M${from.x},${from.y}`
  let end = ''
  if (up) {
    const leave = rows[0]?.x > from.x ? 1 : -1
    const enter = rows.at(-1)?.x > to.x ? 1 : -1
    const a = { x: from.x + leave * (NODE_WIDTH / 2 + SIDE), y: from.y + ahead }
    const b = { x: to.x + enter * (NODE_WIDTH / 2 + SIDE), y: to.y - ahead }
    start = `M${from.x + leave * NODE_WIDTH / 2},${a.y} C${a.x},${a.y} ${a.x},${a.y} ${a.x},${a.y + ahead}`
    end = `C${b.x},${b.y} ${b.x},${b.y} ${to.x + enter * NODE_WIDTH / 2},${b.y}`
    from = { x: a.x, y: a.y + ahead }
    to = { x: b.x, y: b.y - ahead }
  }
  const stops = [from, ...rows.flatMap((p) => [{ x: p.x, y: p.y - ahead }, { x: p.x, y: p.y + ahead }]), to]
  const [a, b] = stops
  return {
    path: [start, ...stops.slice(1).map((stop, i) => bend(stops[i], stop)), end].join(' ').trim(),
    // On the first bend, where paths from the same node have parted but the next row has not begun.
    labelX: a.x + (b.x - a.x) * 0.78,
    labelY: a.y + (b.y - a.y) * 0.66,
  }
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
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <div className="cf-node__head">
        <span className="cf-node__dot" style={{ color: NODE_COLORS[n.type] || '#D1D5DB' }} />
        <span className="cf-node__type">{n.type}</span>
        {meta && <span className="cf-node__meta">{meta}</span>}
      </div>
      <div className="cf-node__title">{n.label}</div>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  )
}

// ── Custom edge: glow + core + travelling pulse ──────────────
function PulseEdge({ sourceX, sourceY, targetX, targetY, data, label, markerEnd }) {
  const { path, labelX, labelY } = routeEdge({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, data.lane)
  const vars = { '--cf-cycle': `${data.cycle}s`, '--cf-delay': `${data.delay}s` }
  const tailVars = { ...vars, '--cf-delay': `${data.delay + 0.05}s` }
  return (
    <g className={`cf-edge cf-edge--${data.edgeType || 'happy'}`}>
      <path d={path} className="cf-edge__glow" />
      <path d={path} className="cf-edge__core" markerEnd={markerEnd} />
      <path d={path} pathLength={1} className="cf-edge__tail" style={tailVars} />
      <path d={path} pathLength={1} className="cf-edge__pulse" style={vars} />
      {label && (
        <EdgeLabelRenderer>
          <div className="cf-edge__label" style={{ transform: `translate(-50%,-50%) translate(${labelX}px,${labelY}px)` }}>
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  )
}

const nodeTypes = { code: CodeNode }
const edgeTypes = { pulse: PulseEdge }
const BACK_ARROW = { type: MarkerType.ArrowClosed, color: '#c9d6ff', width: 20, height: 20 }

const graphs = new WeakMap() // the wave mounts every graph twice, first behind it and then in front

function toReactFlow(flowNodes) {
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

  const rfNodes = flowNodes.map((n) => ({
    id: n.id,
    type: 'code',
    position: pos[n.id],
    data: { _flowNode: n, cycle, delay: d(n.id) * step, selected: false },
  }))

  const rfEdges = []
  flowNodes.forEach((n) => {
    n.connections.forEach((c, i) => {
      rfEdges.push({
        id: `e_${n.id}_${c.target}_${i}`,
        source: n.id,
        target: c.target,
        type: 'pulse',
        label: c.label || undefined,
        markerEnd: pos[c.target].y < pos[n.id].y ? BACK_ARROW : undefined,
        data: { edgeType: c.edgeType, lane: lanes[`${n.id} ${c.target}`], cycle, delay: d(n.id) * step },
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
    <div className="cf-canvas" ref={wrapRef} onKeyDown={onKeyDown} onFocus={onFocus} onScrollCapture={onScroll}>
      {view && (
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        onInit={onInit}
        defaultViewport={view}
        panOnDrag
        zoomOnPinch
        minZoom={0.2}
        maxZoom={MAX_ZOOM}
        attributionPosition="bottom-left"
        nodesDraggable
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
