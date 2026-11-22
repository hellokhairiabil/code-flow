# code-flow

Paste a JavaScript function and see its control flow as an interactive graph: every branch, loop, `await`, `try/catch`, `return` and `throw`, wired the way the code actually runs.

## Features

- **Control-flow graph.** Branches carry their real paths (`true` / `false`, `error`, `each` / `repeat` / `done`). An `if` without `else` falls through on `false`; `return` and `throw` end their path.
- **Inspector.** Select a node to see its full code block, a plain-language summary, where it comes from and where it leads (click any row to jump), and warnings.
- **Static checks.** Empty `catch` blocks, `await` outside `try/catch`, paths that end without returning a value, and unreachable code.
- **Motion.** A distortion wave carries the old graph into the new one, and light pulses travel along the wires from the entry node outward. Both respect `prefers-reduced-motion`.
- **Responsive.** Resizable side panels on desktop (240–520px, double-click a handle to reset), the inspector moves under the canvas on tablets, and phones get Code / Flow / Inspect tabs.

## Stack

React 19 · Vite 6 · React Flow 11 · dagre (layout) · `@babel/parser` (AST) · highlight.js · [distortion-waves](https://libraries.dev/waves)

## Getting started

Requires [Bun](https://bun.sh).

```bash
bun install
bun run dev       # http://localhost:5173
bun run build     # production build in dist/
bun run preview   # serve the build
```

## Project structure

```
src/
  App.jsx                  layout, resizable panels, phone tabs, wave transition
  components/
    CodePanel.jsx          code editor + Visualize button
    FlowCanvas.jsx         React Flow canvas, custom nodes and glowing edges
    Sidebar.jsx            node inspector
    flow/flow.css          canvas, edge pulse and node styles
    panels.css             code panel and inspector styles (container queries)
  utils/
    astParser.js           Babel parse
    nodeGenerator.js       AST → control-flow nodes, summaries, warnings
    aiLabeler.js           optional Claude-generated labels (not wired up yet)
  index.css                design tokens, shared classes, app layout
```

## How it works

1. `astParser` parses the code with Babel, keeping line locations.
2. `nodeGenerator` walks the first function it finds. Each block returns its entry node and its open exits; exits are wired to whatever comes next, so fall-through and early exits are correct.
3. `FlowCanvas` lays the nodes out top to bottom with dagre and renders them with React Flow.

## Known limitations

- Only the first function in the pasted code is visualized.
- `break`, `continue` and `switch` are not modelled yet.
- A `return` inside `try` with a `finally` does not route through `finally`.
