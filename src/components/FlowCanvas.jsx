import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactFlow, {
  Background,
  MiniMap,
  Handle,
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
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
const STEP = 0.6 // seconds a pulse takes to cross one edge (= 15% of cycle)

// ── Layout ───────────────────────────────────────────────────
export function layoutNodes(flowNodes) {
  const g = new dagre.graphlib.Graph()
  g.setDefaultEdgeLabel(() => ({}))
  // Keep dagre's default acyclicer: 'greedy' reverses the edge into a loop body and draws the body above its loop.
  g.setGraph({ rankdir: 'TB', marginx: 40, marginy: 40, ranksep: 110, nodesep: 90, ranker: 'network-simplex' })
  flowNodes.forEach((n) => g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT }))
  flowNodes.forEach((n) => n.connections.forEach((c) => g.setEdge(n.id, c.target)))
  dagre.layout(g)
  const pos = {}
  flowNodes.forEach((n) => {
    const p = g.node(n.id)
    pos[n.id] = p ? { x: p.x - NODE_WIDTH / 2, y: p.y - NODE_HEIGHT / 2 } : { x: 0, y: 0 }
  })
  return pos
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
function PulseEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, label }) {
  const [path, lx, ly] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  const vars = { '--cf-cycle': `${data.cycle}s`, '--cf-delay': `${data.delay}s` }
  const tailVars = { ...vars, '--cf-delay': `${data.delay + 0.05}s` }
  return (
    <g className={`cf-edge cf-edge--${data.edgeType || 'happy'}`}>
      <path d={path} className="cf-edge__glow" />
      <BaseEdge path={path} className="cf-edge__core" />
      <path d={path} pathLength={1} className="cf-edge__tail" style={tailVars} />
      <path d={path} pathLength={1} className="cf-edge__pulse" style={vars} />
      {label && (
        <EdgeLabelRenderer>
          <div className="cf-edge__label" style={{ transform: `translate(-50%,-50%) translate(${lx}px,${ly}px)` }}>
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  )
}

const nodeTypes = { code: CodeNode }
const edgeTypes = { pulse: PulseEdge }

function toReactFlow(flowNodes) {
  if (!flowNodes?.length) return { rfNodes: [], rfEdges: [] }
  const pos = layoutNodes(flowNodes)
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
        data: { edgeType: c.edgeType, cycle, delay: d(n.id) * step },
      })
    })
  })
  return { rfNodes, rfEdges }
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

  // Re-fit on container resize (panels are user-resizable); narrow mode hides minimap
  const wrapRef = useRef(null)
  const rfRef = useRef(null)
  const [narrow, setNarrow] = useState(false)
  const padding = narrow ? 0.15 : 0.25
  const onInit = useCallback((inst) => { rfRef.current = inst }, [])

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let t
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width
      const isNarrow = w < 520
      setNarrow(isNarrow)
      clearTimeout(t)
      t = setTimeout(() => rfRef.current?.fitView({ padding: isNarrow ? 0.15 : 0.25 }), 120)
    })
    ro.observe(el)
    return () => { clearTimeout(t); ro.disconnect() }
  }, [])

  // Re-fit when a new graph arrives
  useEffect(() => {
    if (!graph.rfNodes.length) return
    const id = requestAnimationFrame(() => rfRef.current?.fitView({ padding }))
    return () => cancelAnimationFrame(id)
  }, [graph]) // eslint-disable-line react-hooks/exhaustive-deps

  const hasNodes = flowNodes?.length > 0

  return (
    <div className="cf-canvas" ref={wrapRef}>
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
        fitView
        fitViewOptions={{ padding }}
        panOnDrag
        zoomOnPinch
        minZoom={0.2}
        maxZoom={2}
        attributionPosition="bottom-left"
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant="dots" color="rgba(255,255,255,0.05)" gap={20} size={1} />
        {hasNodes && !narrow && (
        <MiniMap
          nodeColor={(n) => NODE_COLORS[n.data?._flowNode?.type] || '#D1D5DB'}
          nodeStrokeWidth={0}
          nodeBorderRadius={4}
          maskColor="rgba(8,8,10,0.78)"
          style={{ bottom: 16, right: 16 }}
        />
        )}
      </ReactFlow>
      {!hasNodes && <div className="cf-empty"><p className="cf-empty__text">Paste a function to see its flow</p></div>}
    </div>
  )
}
