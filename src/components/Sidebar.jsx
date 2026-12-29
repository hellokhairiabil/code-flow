import React, { useEffect, useRef } from 'react'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import 'highlight.js/styles/atom-one-dark.css'
import './panels.css'

hljs.registerLanguage('javascript', javascript)

// ── Constants ─────────────────────────────────────────────────
// Muted type hues: colour only identifies, never decorates.
const NODE_COLORS = {
  entry:     'var(--glow)',
  condition: 'var(--warn)',
  switch:    'var(--warn)',
  loop:      '#b9a3ff',
  break:     '#b9a3ff',
  continue:  '#b9a3ff',
  call:      'var(--text-dim)',
  return:    'var(--ok)',
  throw:     'var(--danger)',
  try:       '#f0a070',
  catch:     '#f0a070',
  finally:   '#f0a070',
  group:    'var(--text-faint)',
}


// ── Syntax-highlighted code block ────────────────────────────
function CodeBlock({ code }) {
  const ref = useRef(null)

  useEffect(() => {
    if (ref.current) {
      ref.current.textContent = code
      hljs.highlightElement(ref.current)
    }
  }, [code])

  return (
    <pre className="cf-sb-code">
      <code
        ref={ref}
        className="language-javascript"
        style={{ fontFamily: 'var(--mono)' }}
      />
    </pre>
  )
}

// ── Connections ───────────────────────────────────────────────
// Colour by what the path means, not by an internal edge type.
const PATH_COLORS = {
  __proto__: null,
  true:   'var(--ok)',
  false:  'var(--warn)',
  error:  'var(--danger)',
  each:   '#b9a3ff',
  repeat: '#b9a3ff',
  done:   'var(--text-dim)',
}
const PATH_TEXT = {
  __proto__: null,
  '':     'next',
  each:   'each item',
  repeat: 'loop back',
  done:   'after loop',
}

function lines(n) {
  return n.lineStart === n.lineEnd ? `L${n.lineStart}` : `L${n.lineStart}–${n.lineEnd}`
}

function ConnRow({ label, node, onSelect }) {
  const c = PATH_COLORS[label] || 'var(--text-dim)'
  const tc = NODE_COLORS[node.type] || 'var(--text-dim)'
  const isCase = !(label in PATH_COLORS || label in PATH_TEXT) // code of a `case`, so its capitals matter
  return (
    <button type="button" className="cf-sb-conn cf-sb-conn-btn" onClick={() => onSelect?.(node)} title={node.label}>
      <span className={`cf-sb-path${isCase ? ' is-case' : ''}`} style={{ color: c, borderColor: c }}>{PATH_TEXT[label] ?? label}</span>
      <span style={{ width: 6, height: 6, borderRadius: 2, background: tc, flexShrink: 0 }} />
      <span className="cf-sb-conn-label">{node.label}</span>
      <span className="cf-sb-conn-target">{lines(node)}</span>
    </button>
  )
}

// ── Warnings ──────────────────────────────────────────────────
const SEVERITY_COLOR = {
  warning: 'var(--warn)',
  error:   'var(--danger)',
}

function WarningItem({ warning }) {
  const c = SEVERITY_COLOR[warning.severity] || SEVERITY_COLOR.warning
  return (
    <div className="cf-sb-warning" style={{
      padding:      '8px 10px 8px 12px',
      borderLeft:   `2px solid ${c}`,
      background:   'var(--surface)',
      borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
      marginBottom: 6,
    }}>
      <div style={{ color: c, fontFamily: 'var(--mono)', fontSize: 11, fontWeight: 500 }}>
        {warning.code}
      </div>
      <div style={{ color: 'var(--text-dim)', fontSize: 12, marginTop: 2, lineHeight: 1.5 }}>
        {warning.message}
      </div>
    </div>
  )
}

// ── Section wrapper ───────────────────────────────────────────
function Section({ label, children }) {
  return (
    <div className="cf-sb-section">
      <div className="cf-label" style={{ marginBottom: 10 }}>
        {label}
      </div>
      {children}
    </div>
  )
}

// ── Empty state ───────────────────────────────────────────────
function EmptySidebar() {
  return (
    <div className="cf-sidebar">
      <div className="cf-sb-header">
        <span className="cf-label">Inspector</span>
      </div>
      <div className="cf-sb-empty">
        <div className="cf-sb-empty-inner">
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <rect x="4.5" y="4.5" width="12" height="9" rx="2.5" stroke="var(--line-strong)" />
            <rect x="19.5" y="22.5" width="12" height="9" rx="2.5" stroke="var(--line-strong)" />
            <path d="M10.5 13.5v5a4 4 0 0 0 4 4h5" stroke="var(--text-faint)" strokeDasharray="2 3" />
          </svg>
          <span>Select a node on the canvas to see its code, connections and warnings.</span>
        </div>
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────
export default function Sidebar({ selectedNode, nodes = [], onSelect }) {
  if (!selectedNode) return <EmptySidebar />

  const color       = NODE_COLORS[selectedNode.type] || 'var(--text-dim)'
  const hasWarnings = selectedNode.warnings?.length > 0
  const byId        = new Map(nodes.map((n) => [n.id, n]))
  const outgoing    = (selectedNode.connections || [])
    .map((c) => ({ to: byId.get(c.target), label: c.label }))
    .filter((c) => c.to)
  const incoming    = nodes.flatMap((n) =>
    (n.connections || [])
      .filter((c) => c.target === selectedNode.id)
      .map((c) => ({ from: n, label: c.label })))

  return (
    <div className="cf-sidebar">

      {/* ── Header ── */}
      <div className="cf-sb-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 6, height: 6, borderRadius: 2, background: color, boxShadow: `0 0 8px ${color}`, flexShrink: 0 }} />
          <span className="cf-label" style={{ color, overflow: 'hidden', textOverflow: 'ellipsis' }}>{selectedNode.type}</span>
        </span>
        <span className="cf-label" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {lines(selectedNode)}
        </span>
      </div>

      {/* ── Scrollable body (two columns when wide) ── */}
      <div className="cf-sb-body">

        <div className="cf-sb-title">
          {selectedNode.label}
          {selectedNode.summary && <p className="cf-sb-summary">{selectedNode.summary}</p>}
        </div>

        <div className="cf-sb-col cf-sb-col-main">
          <Section label="Code">
            <CodeBlock code={selectedNode.code} />
          </Section>
        </div>

        <div className="cf-sb-col cf-sb-col-side">
          {incoming.length > 0 && (
            <Section label="Comes from">
              {incoming.map(({ from, label }) => (
                <ConnRow key={from.id} label={label} node={from} onSelect={onSelect} />
              ))}
            </Section>
          )}

          <Section label="Leads to">
            {outgoing.length > 0 ? (
              outgoing.map(({ to, label }) => (
                <ConnRow key={to.id} label={label} node={to} onSelect={onSelect} />
              ))
            ) : (
              <div style={{ color: 'var(--text-faint)', fontSize: 12 }}>
                {selectedNode.type === 'return' || selectedNode.type === 'throw'
                  ? 'Nothing. This path ends here.'
                  : 'Nothing. The function ends after this.'}
              </div>
            )}
          </Section>

          <Section label={`Warnings${hasWarnings ? ` ${selectedNode.warnings.length}` : ''}`}>
            {hasWarnings ? (
              selectedNode.warnings.map((w, i) => <WarningItem key={i} warning={w} />)
            ) : (
              <div style={{ color: 'var(--text-faint)', fontSize: 12 }}>
                None found for this node.
              </div>
            )}
          </Section>
        </div>
      </div>

      {/* ── Edit button (Phase 3 placeholder) ── */}
      <div className="cf-sb-footer">
        <button
          disabled
          title="AI-powered node editing — coming in Phase 3"
          className="cf-btn cf-btn-ghost"
          style={{ width: '100%', minHeight: 44 }}
        >
          Edit node <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, marginLeft: 6 }}>soon</span>
        </button>
      </div>
    </div>
  )
}
