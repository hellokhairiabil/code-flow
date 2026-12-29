import { useState, useRef } from 'react'
import './panels.css'
import { parseFunction } from '../utils/astParser'
import { defaultFunction, findFunctions } from '../utils/findFunctions'
import { generateNodes } from '../utils/nodeGenerator'
import { generateLabels } from '../utils/aiLabeler'

const PLACEHOLDER = `async function fetchUserById(id) {
  try {
    const user = await User.findById(id)
    if (!user) {
      throw new Error('User not found')
    }
    return user
  } catch (err) {
    console.error('DB error:', err)
    throw err
  }
}`

export default function CodePanel({
  onVisualize,
  onLoadingChange,
  visualizeButtonRef,
}) {
  const [code, setCode] = useState(PLACEHOLDER)
  const [error, setError] = useState(null)
  // What the last run found. The picker hides once the code changes, because the list may no longer match.
  const [drawn, setDrawn] = useState({ code: '', functions: [], picked: 0 })

  const visualizeRunRef = useRef(0)

  async function handleVisualize(choice) {
    const runId = ++visualizeRunRef.current
    setError(null)

    const {
      ast,
      error: parseError,
    } = parseFunction(code)

    if (parseError) {
      setError(`Parse error: ${parseError}`)
      return
    }

    try {
      const functions = findFunctions(ast)

      if (functions.length === 0) {
        setError(
          'No function found. Paste a whole function, method or class.'
        )
        return
      }

      // Without a new choice, stay on the same function while it is still there.
      const index = choice ?? (code === drawn.code ? drawn.picked : -1)
      const lastName = drawn.functions[drawn.picked]?.name
      const fn = functions[index] ?? functions.find((f) => f.name === lastName) ?? defaultFunction(functions)
      setDrawn({ code, functions, picked: functions.indexOf(fn) })

      const rawNodes = generateNodes(ast, code, fn)

      // Immediate deterministic render
      onVisualize(rawNodes, code)

      // AI enhancement phase
      onLoadingChange?.(true)

      const enrichedNodes = await generateLabels(
        rawNodes,
        code
      )

      // Replace labels after AI completes
      if (runId !== visualizeRunRef.current) {
        return
      }

      // Same array back means no new labels: skip a second render and wave.
      if (enrichedNodes !== rawNodes) onVisualize(enrichedNodes, code)

    } catch (e) {
      setError(`Generation error: ${e.message}`)
    } finally {
      onLoadingChange?.(false)
    }
  }

  const lineCount = code.split('\n').length

  return (
    <div className="cf-code-panel">
      {/* Header */}
      <div className="cf-cp-header">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
          <rect x="1.5" y="1.5" width="5" height="5" rx="1.5" stroke="var(--text)" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="1.5" stroke="var(--text)" />
          <path d="M6.5 4h3a2 2 0 0 1 2 2v3.5" stroke="var(--glow)" />
        </svg>
        <span style={{ color: 'var(--text)', fontWeight: 600, fontSize: 14, letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          FlowCode
        </span>
      </div>

      {/* Editor */}
      <div className="cf-cp-editor">
        <div className="cf-cp-meta">
          <label htmlFor="cf-source" className="cf-label">Source</label>
          <span className="cf-label">{lineCount} ln</span>
        </div>
        <textarea
          id="cf-source"
          className="cf-input cf-code-textarea"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          wrap="off"
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>

      {/* Function picker */}
      {drawn.code === code && drawn.functions.length > 1 && (
        <div className="cf-cp-pick">
          <div className="cf-cp-meta">
            <label htmlFor="cf-function" className="cf-label">Function</label>
            <span className="cf-label">{drawn.functions.length} found</span>
          </div>
          <select
            id="cf-function"
            className="cf-input cf-cp-select"
            value={drawn.picked}
            onChange={(e) => handleVisualize(Number(e.target.value))}
          >
            {drawn.functions.map((f, i) => (
              <option key={i} value={i}>{`${f.name} (line ${f.line})`}</option>
            ))}
          </select>
        </div>
      )}

      {/* Error */}
      {error && (
        <div role="alert" className="cf-cp-error">
          {error}
        </div>
      )}

      {/* Actions */}
      <div className="cf-cp-actions">
        <button
          ref={visualizeButtonRef}
          onClick={() => handleVisualize()}
          className="cf-btn cf-btn-primary cf-cp-visualize"
        >
          <span>Visualize flow</span>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 2l6 4-6 4z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
  )
}
