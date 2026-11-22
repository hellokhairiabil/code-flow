import { useEffect, useRef, useState } from 'react'
import { DistortionWave } from 'distortion-waves'

import CodePanel from './components/CodePanel'
import FlowCanvas from './components/FlowCanvas'
import Sidebar from './components/Sidebar'

// Cool blue-white / magenta, to match the node editor.
const WAVE_PALETTE = {
  colors: [
    [157, 184, 255],
    [255, 95, 200],
    [120, 220, 255],
    [190, 140, 255],
  ],
  ahead: [230, 238, 255],
  behind: [255, 95, 200],
}

const DEFAULT_W = 300
const MIN_W = 240
const MAX_W = 520
const MIN_CANVAS = 320
const DEFAULT_H = 260
const MIN_H = 160
const STORE_KEY = 'code-flow:layout'
const TABLET = '(max-width: 1099px)'
const PHONE = '(max-width: 719px)'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

function loadLayout() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY))
    if (v && typeof v === 'object') return v
  } catch {}
  return {}
}

function useMedia(query) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

function useWindowSize() {
  const [size, setSize] = useState(() => [window.innerWidth, window.innerHeight])
  useEffect(() => {
    const on = () => setSize([window.innerWidth, window.innerHeight])
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

// Drag/keyboard handle. `axis` "x" resizes width, "y" height.
// `sign` is +1 when dragging toward +axis grows the panel.
function ResizeHandle({ axis, sign, value, min, max, onChange, onReset, label, className }) {
  const start = useRef(null)
  const [dragging, setDragging] = useState(false)
  const pos = (e) => (axis === 'x' ? e.clientX : e.clientY)
  const bodyClass = axis === 'x' ? 'app-resizing' : 'app-resizing-row'

  const end = (e) => {
    if (!start.current) return
    start.current = null
    setDragging(false)
    document.body.classList.remove(bodyClass)
    e.currentTarget.releasePointerCapture?.(e.pointerId)
  }

  return (
    <div
      className={`app-handle ${axis === 'x' ? 'app-handle-v' : 'app-handle-h'} ${className || ''}`}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { p: pos(e), v: value }
        setDragging(true)
        document.body.classList.add(bodyClass)
      }}
      onPointerMove={(e) => {
        if (!start.current) return
        onChange(start.current.v + sign * (pos(e) - start.current.p))
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const keys = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
        const i = keys.indexOf(e.key)
        if (i < 0) return
        e.preventDefault()
        onChange(value + (i ? 16 : -16) * sign)
      }}
    />
  )
}

const LAYER = { height: '100%', background: 'var(--bg, #08080a)' }

export default function App() {
  // `shown` is the graph in front of the wave; `incoming` is revealed behind it.
  const [shown, setShown] = useState([])
  const [incoming, setIncoming] = useState(null)
  const [selectedNode, setSelectedNode] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [runId, setRunId] = useState(0)
  const [settled, setSettled] = useState(0)
  const waveRef = useRef(null)
  const visualizeButtonRef = useRef(null)

  // Once `incoming` is mounted as the revealed view, send the wave across.
  useEffect(() => {
    if (runId) waveRef.current?.play({ source: visualizeButtonRef })
  }, [runId])

  // After the wave lands, the front view now holds the new graph,
  // so jump back to it without a wave and drop the revealed copy.
  useEffect(() => {
    if (!settled) return
    waveRef.current?.reset()
    setIncoming(null)
  }, [settled])

  // ── Layout: resizable panels + phone tabs ──
  const isTablet = useMedia(TABLET)
  const isPhone = useMedia(PHONE)
  const [winW, winH] = useWindowSize()
  const [layout, setLayout] = useState(() => {
    const v = loadLayout()
    return {
      code: Number(v.code) || DEFAULT_W,
      insp: Number(v.insp) || DEFAULT_W,
      inspH: Number(v.inspH) || DEFAULT_H,
    }
  })
  const [tab, setTab] = useState('flow')

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(layout)) } catch {}
  }, [layout])

  // Effective sizes, re-clamped against the current window.
  const inspSide = isTablet ? 0 : layout.insp
  const codeMaxNow = Math.max(MIN_W, Math.min(MAX_W, winW - MIN_CANVAS - (isTablet ? 0 : Math.max(MIN_W, inspSide))))
  const codeW = clamp(layout.code, MIN_W, codeMaxNow)
  const inspMax = Math.max(MIN_W, Math.min(MAX_W, winW - MIN_CANVAS - codeW))
  const inspW = clamp(layout.insp, MIN_W, inspMax)
  const inspHMax = Math.max(MIN_H, winH * 0.6)
  const inspH = clamp(layout.inspH, MIN_H, inspHMax)

  const setSize = (key, v, lo, hi) =>
    setLayout((l) => ({ ...l, [key]: Math.round(clamp(v, lo, hi)) }))

  const select = (n) => setSelectedNode(n)
  const deselect = () => setSelectedNode(null)

  return (
    <div
      className="app"
      data-tab={isPhone ? tab : undefined}
      style={{ '--code-w': `${codeW}px`, '--insp-w': `${inspW}px`, '--insp-h': `${inspH}px` }}
    >
      {isPhone && (
        <div className="app-tabs" role="tablist" aria-label="Panels">
          {[['code', 'Code'], ['flow', 'Flow'], ['inspect', 'Inspect']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="app-tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
              {id === 'inspect' && selectedNode && tab !== 'inspect' && (
                <span className="app-tab-dot" aria-label="(node selected)" />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="app-code">
        <CodePanel
          visualizeButtonRef={visualizeButtonRef}
          onVisualize={(n) => {
            setIncoming(n)
            setSelectedNode(null)
            setRunId((r) => r + 1)
            setTab('flow')
          }}
          onLoadingChange={setIsLoading}
        />
        {!isPhone && (
          <ResizeHandle
            axis="x"
            sign={1}
            label="Resize code panel"
            value={codeW}
            min={MIN_W}
            max={codeMaxNow}
            onChange={(v) => setSize('code', v, MIN_W, codeMaxNow)}
            onReset={() => setSize('code', DEFAULT_W, MIN_W, codeMaxNow)}
          />
        )}
      </div>

      <DistortionWave
        ref={waveRef}
        className="app-canvas"
        type="horizontal"
        palette={WAVE_PALETTE}
        reducedMotion="system"
        onFinish={(revealed) => {
          if (!revealed || !incoming) return
          setShown(incoming)
          setSettled((s) => s + 1)
        }}
        revealedContent={
          incoming && (
            <div style={LAYER}>
              <FlowCanvas
                key={`in-${runId}`}
                nodes={incoming}
                selectedNodeId={selectedNode?.id}
                onNodeSelect={select}
                onDeselect={deselect}
              />
            </div>
          )
        }
        style={{ height: '100%', minWidth: 0, background: 'var(--bg, #08080a)' }}
      >
        <div style={LAYER}>
          <FlowCanvas
            key={`shown-${settled}`}
            nodes={shown}
            selectedNodeId={selectedNode?.id}
            onNodeSelect={select}
            onDeselect={deselect}
          />
        </div>
      </DistortionWave>

      <div className="app-inspector">
        <Sidebar selectedNode={selectedNode} nodes={shown} onSelect={select} />
        {!isPhone && !isTablet && (
          <ResizeHandle
            axis="x"
            sign={-1}
            label="Resize inspector"
            value={inspW}
            min={MIN_W}
            max={inspMax}
            onChange={(v) => setSize('insp', v, MIN_W, inspMax)}
            onReset={() => setSize('insp', DEFAULT_W, MIN_W, inspMax)}
          />
        )}
        {!isPhone && isTablet && (
          <ResizeHandle
            axis="y"
            sign={-1}
            label="Resize inspector height"
            value={inspH}
            min={MIN_H}
            max={inspHMax}
            onChange={(v) => setSize('inspH', v, MIN_H, inspHMax)}
            onReset={() => setSize('inspH', DEFAULT_H, MIN_H, inspHMax)}
          />
        )}
      </div>
    </div>
  )
}
